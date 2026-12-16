from rest_framework import serializers

from portfolio.serializers.input import HTTPURLField, StrictInputSerializer
from portfolio.services.media_upload import prepare_upload


class MediaUploadSerializer(StrictInputSerializer):
    file = serializers.FileField()
    responsive = serializers.BooleanField(required=False, default=False)
    credit = serializers.CharField(max_length=500, allow_blank=True, required=False, default="")
    source_url = HTTPURLField(max_length=2000, allow_blank=True, required=False, default="")

    def validate(self, data):
        data["image"] = prepare_upload(data.pop("file"), responsive=data.pop("responsive"))
        return data
