import hashlib
import json

from rest_framework import serializers
from portfolio.models import PageImage
from .media_asset import MediaAssetSerializer


class ImageUseSerializer(serializers.Serializer):
    asset = MediaAssetSerializer()
    alt_text = serializers.CharField()
    caption = serializers.CharField()


def page_image_revision(slot):
    # Compare the editable slot, independent of the asset's delivery URL.
    snapshot = [str(slot.page.public_id), slot.key, str(slot.asset.public_id), slot.alt_text, slot.caption]
    return hashlib.sha256(json.dumps(snapshot, separators=(",", ":")).encode()).hexdigest()


class PageImageSerializer(serializers.ModelSerializer):
    page_id = serializers.UUIDField(source="page.public_id", read_only=True)
    image = ImageUseSerializer(source="*")
    revision = serializers.SerializerMethodField()

    def get_revision(self, slot):
        return page_image_revision(slot)

    class Meta:
        model = PageImage
        fields = ("page_id", "key", "image", "revision")
