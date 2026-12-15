from django.shortcuts import get_object_or_404
from rest_framework.response import Response

from portfolio.api import ContentAPIView, ContentCreateAPIView
from portfolio.models import ContentEntry
from portfolio.serializers.content_entry import ContentEntrySerializer
from portfolio.serializers.content_entry_input import ContentEntryCreateSerializer, ContentEntryPatchSerializer
from portfolio.serializers.input import parse_page_scope
from portfolio.services.ownership import locked_page
from portfolio.services.preconditions import require_delete_revision


class ContentEntryAPIView(ContentCreateAPIView):
    read_serializer = ContentEntrySerializer

    def create(self, request):
        with locked_page(parse_page_scope(request.data)) as page:
            serializer = ContentEntryCreateSerializer(data=request.data, context={"page": page})
            serializer.is_valid(raise_exception=True)
            return Response(ContentEntrySerializer(serializer.save()).data, status=201)


class ContentEntryDetailAPIView(ContentAPIView):
    def patch(self, request, item_id):
        page_id = get_object_or_404(ContentEntry, collection="entries", public_id=item_id).page_id
        with locked_page(page_id) as page:
            row = get_object_or_404(ContentEntry, collection="entries", public_id=item_id)
            serializer = ContentEntryPatchSerializer(row, data=request.data, partial=True, context={"page": page})
            serializer.is_valid(raise_exception=True)
            return Response(ContentEntrySerializer(serializer.save()).data)

    def delete(self, request, item_id):
        page_id = get_object_or_404(ContentEntry, collection="entries", public_id=item_id).page_id
        with locked_page(page_id):
            row = get_object_or_404(ContentEntry, page_id=page_id, collection="entries", public_id=item_id)
            require_delete_revision(request, ContentEntrySerializer, row)
            row.delete()
        return Response(status=204)
