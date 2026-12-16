from datetime import timedelta
import hashlib
import json

from django.core.files.uploadedfile import UploadedFile
from django.db import transaction
from django.db.models import Q
from django.http import QueryDict
from django.utils import timezone
from rest_framework.exceptions import APIException, PermissionDenied
from rest_framework.response import Response

from core.mixins import retrieve_request_db_token
from portfolio.models import CreationReceipt
from portfolio.serializers.identity import PublicUUIDField


class CreationConflict(APIException):
    status_code = 409
    default_detail = "This request already created different content. Refresh and review it before trying again."


def multipart_value(value):
    if not isinstance(value, UploadedFile):
        return value
    digest = hashlib.sha256()
    for chunk in value.chunks():
        digest.update(chunk)
    value.seek(0)
    return {"type": value.content_type, "sha256": digest.hexdigest()}


def request_fingerprint(request):
    # Ignore multipart boundaries and JSON object ordering. Include the uploaded
    # bytes and attribution, and distinguish operations on different endpoints.
    data = request.data
    if isinstance(data, QueryDict):
        data = {name: [multipart_value(v) for v in values] for name, values in data.lists()}
    encoded = json.dumps([request.path, data], sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def prune_receipts(editor_id, key):
    # Finish this short DELETE before any upload or page lock. Even with a
    # backlog, the requested key must be reusable as soon as its day expires.
    expired = CreationReceipt.objects.filter(created_at__lt=timezone.now() - timedelta(days=1))
    oldest = expired.order_by("created_at", "pk").values("pk")[:100]
    expired.filter(Q(pk__in=oldest) | Q(editor_id=editor_id, key=key)).delete()


def create_once(request, serializer, create):
    """Return only after the outer commit so callers can release storage rollback hooks."""
    key = request.headers.get("Idempotency-Key")
    if key is None:
        with transaction.atomic(durable=True):
            return create(request)
    key = PublicUUIDField().run_validation(key)
    token = retrieve_request_db_token(request)
    if token is None:
        raise PermissionDenied()
    fingerprint = request_fingerprint(request)
    prune_receipts(token.user_id, key)
    # The unique row and the creation commit together. A competing worker waits
    # for the first transaction and validation failures leave the key reusable.
    with transaction.atomic(durable=True):
        receipt, first = CreationReceipt.objects.select_for_update().get_or_create(
            editor_id=token.user_id, key=key, defaults={"fingerprint": fingerprint},
        )
        if first:
            response = create(request)
            receipt.record_id = response.data["id"]
            receipt.save(update_fields=["record_id"])
            return response
        if receipt.fingerprint != fingerprint:
            raise CreationConflict()
        # Return the current record so a replay cannot restore stale edits.
        row = serializer.Meta.model.objects.filter(public_id=receipt.record_id).first()
        if row is None:
            raise CreationConflict("This item was already created and has since been deleted. Refresh the page.")
        return Response(serializer(row).data, status=201)
