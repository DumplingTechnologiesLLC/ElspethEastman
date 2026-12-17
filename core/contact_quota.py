"""Reserve capacity for public contact submissions before sending email."""

from datetime import timedelta
from ipaddress import IPv6Address, IPv6Network, ip_address
from math import ceil
import re

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac

from rest_framework.exceptions import APIException, ValidationError

from core.models import ContactQuotaLock, ContactSubmission


def contact_client_key(request):
    if settings.HEROKU:
        # The Heroku router appends the address it sees to the end of this list.
        peer = request.META.get("HTTP_X_FORWARDED_FOR", "").rsplit(",", 1)[-1]
    else:
        peer = request.META.get("REMOTE_ADDR", "")
    try:
        address = ip_address(peer.strip())
    except ValueError:
        return salted_hmac("public-contact", "unknown", algorithm="sha256").hexdigest()
    if isinstance(address, IPv6Address):
        address = address.ipv4_mapped or IPv6Network((address, 64), strict=False).network_address
    return salted_hmac("public-contact", str(address), algorithm="sha256").hexdigest()


class QuotaExceeded(Exception):
    def __init__(self, retry_after):
        self.retry_after = retry_after


class SubmissionConflict(APIException):
    status_code = 409
    default_detail = "This submission ID is already in use."


@transaction.atomic
def reserve_contact_submission(client_key, key, serializer):
    """Store a validated contact and its quota receipt together, returning (contact, created)."""
    if key is not None and not re.fullmatch(
        r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", key, re.IGNORECASE
    ):
        raise ValidationError({"detail": "Expected a UUIDv4 Idempotency-Key."})

    # Write first to acquire the shared lock on both PostgreSQL and SQLite.
    ContactQuotaLock.objects.bulk_create(
        [ContactQuotaLock(id=1, last_attempt_at=timezone.now())],
        update_conflicts=True,
        update_fields=["last_attempt_at"],
        unique_fields=["id"],
    )
    now = timezone.now()
    longest_window = timedelta(days=30)
    submissions = ContactSubmission.objects.order_by("-accepted_at")
    submissions.filter(accepted_at__lte=now - longest_window).delete()
    # Check receipts before limits so a lost confirmation can be recovered
    # even if this send used the last slot or the visitor changed networks.
    if key is not None:
        receipt = submissions.select_related("contact").filter(idempotency_key=key).first()
        if receipt is not None:
            contact = receipt.contact
            if contact is None or any(
                getattr(contact, field) != value for field, value in serializer.validated_data.items()
            ):
                raise SubmissionConflict()
            return contact, False

    retry_at = now
    for scope, window, limit in (
        (submissions.filter(client_key=client_key), timedelta(hours=1), settings.CONTACT_SUBMISSIONS_PER_CLIENT_HOUR),
        (submissions, timedelta(days=1), settings.CONTACT_SUBMISSIONS_PER_DAY),
        (submissions, longest_window, settings.CONTACT_SUBMISSIONS_PER_30_DAYS),
    ):
        recent = scope.filter(accepted_at__gt=now - window).values_list("accepted_at", flat=True)
        oldest_at_limit = recent[limit - 1:limit].first()
        if oldest_at_limit is not None:
            retry_at = max(retry_at, oldest_at_limit + window)
    if retry_at > now:
        raise QuotaExceeded(ceil((retry_at - now).total_seconds()))
    contact = serializer.save()
    ContactSubmission.objects.create(
        client_key=client_key, accepted_at=now, idempotency_key=key, contact=contact,
    )
    return contact, True
