from rest_framework import serializers

from portfolio.serializers.identity import PublicUUIDField

from portfolio.serializers.input import PageScopeSerializer


class FeatureInputSerializer(PageScopeSerializer):
    item_id = PublicUUIDField(allow_null=True)
    expected_item_id = PublicUUIDField(allow_null=True)
    target_revision = serializers.CharField(max_length=64, allow_null=True, default=None)
