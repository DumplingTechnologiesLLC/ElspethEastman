import hashlib
import json

from rest_framework import serializers, status
from rest_framework.exceptions import APIException

from portfolio.serializers.input import StrictInputSerializer


class CollectionRecordSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id", read_only=True)
    page_id = serializers.UUIDField(source="page.public_id", read_only=True)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Include the row, owner and editable fields. Ordering changes independently.
        snapshot = {key: value for key, value in data.items() if key != "sort_order"}
        encoded = json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()
        data["revision"] = hashlib.sha256(encoded).hexdigest()
        return data


class CollectionConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = (
        "This item changed since you opened it. Your changes were not saved. "
        "Copy your edits, then refresh the page to see the latest version."
    )
    default_code = "collection_conflict"


def require_update_revision(serializer, row, revision):
    if revision is None:
        raise serializers.ValidationError({"revision": "Supply the revision you edited."})
    if revision != serializer(row).data["revision"]:
        raise CollectionConflict()


class CollectionUpdateSerializer(StrictInputSerializer):
    revision = serializers.CharField(max_length=64)

    def validate(self, data):
        # The view reloads the row under the page lock. A partial update
        # skips DRF's required-field validation, even for the revision.
        require_update_revision(self.snapshot_serializer, self.instance, data.pop("revision", None))
        return super().validate(data)
