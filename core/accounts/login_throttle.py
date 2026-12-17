"""Reserve password checks across processes before running authentication."""

from datetime import timedelta
from ipaddress import IPv6Address, IPv6Network, ip_address
from math import ceil
from unicodedata import normalize

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac

from core.accounts.models import LoginAttempt, LoginThrottleLock


LOGIN_WINDOW = timedelta(minutes=15)


def login_client_key(request):
    if settings.HEROKU:
        # The Heroku router appends the peer it observed to this list.
        peer = request.META.get("HTTP_X_FORWARDED_FOR", "").rsplit(",", 1)[-1]
    else:
        peer = request.META.get("REMOTE_ADDR", "")
    try:
        address = ip_address(peer.strip())
    except ValueError:
        return salted_hmac("login-client", "unknown", algorithm="sha256").hexdigest()
    if isinstance(address, IPv6Address):
        address = address.ipv4_mapped or IPv6Network((address, 64), strict=False).network_address
    return salted_hmac("login-client", str(address), algorithm="sha256").hexdigest()


@transaction.atomic
def reserve_login_attempt(request, username):
    client = login_client_key(request)
    account = salted_hmac("login-account", normalize("NFKC", username).casefold(), algorithm="sha256").hexdigest()

    # A request only locks the rows for its two scopes. Acquire them in ID order
    # and write before reading so the same protocol also works on local SQLite.
    lock_ids = sorted({int(client[:2], 16), int(account[:2], 16)})
    touched_at = timezone.now()
    LoginThrottleLock.objects.bulk_create(
        [LoginThrottleLock(id=lock_id, last_attempt_at=touched_at) for lock_id in lock_ids],
        update_conflicts=True,
        update_fields=["last_attempt_at"],
        unique_fields=["id"],
    )

    now = timezone.now()
    cutoff = now - LOGIN_WINDOW
    LoginAttempt.objects.filter(attempted_at__lte=cutoff).delete()
    attempts = LoginAttempt.objects.filter(attempted_at__gt=cutoff).order_by("-attempted_at")
    retry_at = now
    for scope, limit in (
        (attempts.filter(client_key=client), settings.LOGIN_ATTEMPTS_PER_CLIENT),
        (attempts.filter(account_key=account), settings.LOGIN_ATTEMPTS_PER_ACCOUNT),
    ):
        oldest_at_limit = scope.values_list("attempted_at", flat=True)[limit - 1:limit].first()
        if oldest_at_limit is not None:
            retry_at = max(retry_at, oldest_at_limit + LOGIN_WINDOW)
    if retry_at > now:
        return None, ceil((retry_at - now).total_seconds())
    return LoginAttempt.objects.create(client_key=client, account_key=account, attempted_at=now), None
