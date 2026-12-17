import hashlib
import json

from rest_framework import serializers

from portfolio.models import MusicFeature, MusicRelease, PracticeFact
from portfolio.serializers.page_image import ImageUseSerializer


class MusicActionSerializer(serializers.Serializer):
    label = serializers.CharField(source="action_label")
    href = serializers.CharField(source="action_url")
    is_external = serializers.BooleanField(default=True)


class PracticeFactSerializer(serializers.ModelSerializer):
    class Meta:
        model = PracticeFact
        fields = ("label", "value")


class MusicRecordSerializer(serializers.ModelSerializer):
    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Hash the exact draft source, including ordered facts. Reordering releases
        # and changing asset delivery URLs are independent of these edits.
        snapshot = dict(data)
        snapshot.pop("sort_order", None)
        image = data[self.image_field]
        snapshot[self.image_field] = {**image, "asset": image["asset"]["id"]}
        encoded = json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()
        data["revision"] = hashlib.sha256(encoded).hexdigest()
        return data


class MusicFeatureSerializer(MusicRecordSerializer):
    image_field = "image"
    page_id = serializers.UUIDField(source="page.public_id", read_only=True)
    image = ImageUseSerializer(source="*")
    action = MusicActionSerializer(source="*")
    facts = PracticeFactSerializer(many=True)

    class Meta:
        model = MusicFeature
        fields = ("page_id", "eyebrow", "title", "description", "image", "facts", "action")


class MusicReleaseSerializer(MusicRecordSerializer):
    image_field = "artwork"
    page_id = serializers.UUIDField(source="page.public_id", read_only=True)
    id = serializers.UUIDField(source="public_id", read_only=True)
    artwork = ImageUseSerializer(source="*")
    action = MusicActionSerializer(source="*")

    class Meta:
        model = MusicRelease
        fields = ("id", "page_id", "year", "format", "title", "description", "artwork", "artwork_title", "action", "sort_order")
