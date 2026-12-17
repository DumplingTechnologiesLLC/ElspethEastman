from portfolio.models import TriviaItem
from portfolio.serializers.collection_revision import CollectionRecordSerializer


class TriviaSerializer(CollectionRecordSerializer):
    class Meta:
        model = TriviaItem
        fields = ("id", "page_id", "label", "value", "sort_order")
