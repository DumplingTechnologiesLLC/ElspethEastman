from rest_framework import serializers

from portfolio.models import BioChapter
from portfolio.serializers.collection_revision import CollectionRecordSerializer, CollectionUpdateSerializer
from portfolio.serializers.input import PageScopeSerializer, StrictInputSerializer


class BioChapterSerializer(CollectionRecordSerializer):
    class Meta:
        model = BioChapter
        fields = ("id", "page_id", "eyebrow", "heading", "body", "sort_order")


class BioChapterInputSerializer(StrictInputSerializer):
    eyebrow = serializers.CharField(max_length=300)
    heading = serializers.CharField(max_length=300)
    body = serializers.CharField()


class BioChapterPatchSerializer(CollectionUpdateSerializer, BioChapterInputSerializer):
    snapshot_serializer = BioChapterSerializer


class BioChapterCreateSerializer(BioChapterInputSerializer, PageScopeSerializer):
    pass
