from portfolio.models import Eyebrow
from portfolio.serializers.collection_revision import CollectionRecordSerializer


class EyebrowSerializer(CollectionRecordSerializer):
    class Meta:
        model = Eyebrow
        fields = ("id", "page_id", "label", "sort_order")
