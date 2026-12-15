from rest_framework import serializers

from portfolio.serializers.image_input import ImageUseInputSerializer
from portfolio.serializers.revisions import RevisionedUpdateSerializer
from portfolio.serializers.input import CompleteInputSerializer, LinkInputSerializer, PageScopeSerializer, StrictInputSerializer
from portfolio.serializers.music import MusicFeatureSerializer, MusicReleaseSerializer


class PracticeFactInputSerializer(CompleteInputSerializer):
    label = serializers.CharField(max_length=200)
    value = serializers.CharField(max_length=500)


class MusicFeatureInputSerializer(RevisionedUpdateSerializer, PageScopeSerializer):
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


class MusicReleasePatchSerializer(RevisionedUpdateSerializer, MusicReleaseInputSerializer):
    snapshot_serializer = MusicReleaseSerializer


class MusicReleaseCreateSerializer(MusicReleaseInputSerializer, PageScopeSerializer):
    pass
