import hashlib
import json

from rest_framework import serializers

from portfolio.serializers.input import StrictInputSerializer
from portfolio.services.preconditions import require_update_revision


def snapshot_revision(snapshot):
    """Hash the editable representation selected by the resource's read serializer."""
    encoded = json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


class CollectionRecordSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id", read_only=True)
    page_id = serializers.UUIDField(source="page.public_id", read_only=True)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Include the row, owner and editable fields. Ordering changes independently.
        snapshot = {key: value for key, value in data.items() if key != "sort_order"}
        data["revision"] = snapshot_revision(snapshot)
        return data


class RevisionedUpdateSerializer(StrictInputSerializer):
    revision = serializers.CharField(max_length=64)

    def validate(self, data):
        require_update_revision(self.snapshot_serializer, self.instance, data.pop("revision", None))
        return super().validate(data)
