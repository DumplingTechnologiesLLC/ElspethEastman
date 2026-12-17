from datetime import timezone as datetime_timezone

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers, status
from rest_framework.exceptions import APIException

from portfolio.serializers.content_entry import ContentEntrySerializer
from portfolio.serializers.image_input import ImageUseInputSerializer
from portfolio.serializers.input import CompleteInputSerializer, LinkInputSerializer, PageScopeSerializer, StrictInputSerializer
from portfolio.services.content_entries import save_entry, validate_entry


class PublicationDateTimeField(serializers.DateTimeField):
    def to_internal_value(self, value):
        if not isinstance(value, str):
            self.fail("invalid", format="ISO 8601 with an explicit timezone")
        try:
            parsed = parse_datetime(value)
        except ValueError:
            parsed = None
        if parsed is None or timezone.is_naive(parsed):
            self.fail("invalid", format="ISO 8601 with an explicit timezone")
        return super().to_internal_value(value)


class MetadataInputSerializer(CompleteInputSerializer):
    key = serializers.SlugField(max_length=100)
    label = serializers.CharField(max_length=200)
    value = serializers.CharField()


class ContentEntryInputSerializer(StrictInputSerializer):
    title = serializers.CharField(max_length=300)
    eyebrow = serializers.CharField(max_length=300)
    description = serializers.CharField()
    image = ImageUseInputSerializer(allow_null=True)
    action = LinkInputSerializer(allow_null=True)
    category = serializers.CharField(max_length=200, allow_null=True)
    published_at = PublicationDateTimeField(allow_null=True, default_timezone=datetime_timezone.utc)
    metadata = MetadataInputSerializer(many=True)

    def validate_metadata(self, rows):
        keys = [row["key"] for row in rows]
        if len(keys) != len(set(keys)):
            raise serializers.ValidationError("Fact keys must be unique within an entry.")
        return rows

    def validate(self, data):
        validate_entry(self.context["page"], self.instance, data)
        return data


class EntryConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = (
        "This entry changed since you opened it. Your changes were not saved. "
        "Copy your edits, then refresh the page to see the latest version."
    )
    default_code = "entry_conflict"


class ContentEntryPatchSerializer(ContentEntryInputSerializer):
    revision = serializers.CharField(max_length=64)

    def validate(self, data):
        # The detail view reloads the entry under the page lock before validation.
        # DRF skips required fields for partial updates, including the revision.
        revision = data.pop("revision", None)
        if revision is None:
            raise serializers.ValidationError({"revision": "Supply the revision you edited."})
        if revision != ContentEntrySerializer(self.instance).data["revision"]:
            raise EntryConflict()
        return super().validate(data)

    def update(self, instance, validated_data):
        return save_entry(self.context["page"], instance, validated_data)


class ContentEntryCreateSerializer(ContentEntryInputSerializer, PageScopeSerializer):
    def create(self, validated_data):
        validated_data.pop("page_id")
        return save_entry(self.context["page"], None, validated_data)
