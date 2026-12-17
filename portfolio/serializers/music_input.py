from rest_framework import serializers, status
from rest_framework.exceptions import APIException

from portfolio.serializers.image_input import ImageUseInputSerializer
from portfolio.serializers.input import CompleteInputSerializer, LinkInputSerializer, PageScopeSerializer, StrictInputSerializer
from portfolio.serializers.music import MusicFeatureSerializer, MusicReleaseSerializer


class PracticeFactInputSerializer(CompleteInputSerializer):
    label = serializers.CharField(max_length=200)
    value = serializers.CharField(max_length=500)


class MusicConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = (
        "This item changed since you opened it. Your changes were not saved. "
        "Copy your edits, then refresh the page to see the latest version."
    )
    default_code = "music_conflict"


class MusicUpdateSerializer(StrictInputSerializer):
    revision = serializers.CharField(max_length=64)

    def validate(self, data):
        # Views reload the record under the page lock. Partial PATCH skips DRF's
        # required-field check, so enforce the revision for sparse edits too.
        revision = data.pop("revision", None)
        if revision is None:
            raise serializers.ValidationError({"revision": "Supply the revision you edited."})
        if revision != self.snapshot_serializer(self.instance).data["revision"]:
            raise MusicConflict()
        return data


class MusicFeatureInputSerializer(MusicUpdateSerializer, PageScopeSerializer):
    snapshot_serializer = MusicFeatureSerializer
    eyebrow = serializers.CharField(max_length=300)
    title = serializers.CharField(max_length=300)
    description = serializers.CharField()
    image = ImageUseInputSerializer()
    facts = PracticeFactInputSerializer(many=True, max_length=2)
    action = LinkInputSerializer()


class MusicReleaseInputSerializer(StrictInputSerializer):
    year = serializers.CharField(max_length=20, allow_blank=True)
    format = serializers.CharField(max_length=200)
    title = serializers.CharField(max_length=300)
    description = serializers.CharField()
    artwork = ImageUseInputSerializer()
    artwork_title = serializers.CharField(max_length=300, allow_blank=True)
    action = LinkInputSerializer()


class MusicReleasePatchSerializer(MusicUpdateSerializer, MusicReleaseInputSerializer):
    snapshot_serializer = MusicReleaseSerializer


class MusicReleaseCreateSerializer(MusicReleaseInputSerializer, PageScopeSerializer):
    pass
