from rest_framework import serializers

from portfolio.serializers.revisions import RevisionedUpdateSerializer
from portfolio.serializers.eyebrow import EyebrowSerializer
from portfolio.serializers.input import PageScopeSerializer
from portfolio.serializers.trivia import TriviaSerializer


class EyebrowPatchSerializer(RevisionedUpdateSerializer):
    snapshot_serializer = EyebrowSerializer
    label = serializers.CharField(max_length=200, required=False)


class EyebrowCreateSerializer(PageScopeSerializer):
    label = serializers.CharField(max_length=200)


class TriviaPatchSerializer(EyebrowPatchSerializer):
    snapshot_serializer = TriviaSerializer
    value = serializers.CharField(max_length=500, required=False)


class TriviaCreateSerializer(EyebrowCreateSerializer):
    value = serializers.CharField(max_length=500)
