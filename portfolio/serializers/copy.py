from portfolio.models import PageCopy
from portfolio.serializers.collection_revision import CollectionRecordSerializer


class CopyBlockSerializer(CollectionRecordSerializer):
    class Meta:
        model = PageCopy
        fields = ("id", "page_id", "key", "section", "kind", "value", "sort_order")
