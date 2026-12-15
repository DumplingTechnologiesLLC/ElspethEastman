from django.shortcuts import get_object_or_404
from rest_framework.response import Response

from portfolio.api import ContentCreateAPIView
from portfolio.api import ContentAPIView
from portfolio.models import MusicFeature, MusicRelease
from portfolio.serializers.input import parse_page_scope
from portfolio.serializers.music import MusicFeatureSerializer, MusicReleaseSerializer
from portfolio.serializers.music_input import MusicFeatureInputSerializer, MusicReleaseCreateSerializer, MusicReleasePatchSerializer
from portfolio.services.music import require_music_page, save_music_feature, save_music_release
from portfolio.services.ownership import locked_page
from portfolio.services.preconditions import require_delete_revision


class MusicFeatureAPIView(ContentAPIView):
    def patch(self, request):
        with locked_page(parse_page_scope(request.data)) as page:
            require_music_page(page)
            feature = get_object_or_404(MusicFeature, page=page)
            serializer = MusicFeatureInputSerializer(feature, data=request.data)
            serializer.is_valid(raise_exception=True)
            return Response(MusicFeatureSerializer(save_music_feature(feature, serializer.validated_data)).data)


class MusicReleaseAPIView(ContentCreateAPIView):
    read_serializer = MusicReleaseSerializer

    def create(self, request):
        serializer = MusicReleaseCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with locked_page(data["page_id"]) as page:
            return Response(MusicReleaseSerializer(save_music_release(page, None, data)).data, status=201)


class MusicReleaseDetailAPIView(ContentAPIView):
    def patch(self, request, item_id):
        page_id = get_object_or_404(MusicRelease, public_id=item_id).page_id
        with locked_page(page_id) as page:
            row = get_object_or_404(MusicRelease, public_id=item_id, page=page)
            serializer = MusicReleasePatchSerializer(row, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            return Response(MusicReleaseSerializer(save_music_release(page, row, serializer.validated_data)).data)

    def delete(self, request, item_id):
        page_id = get_object_or_404(MusicRelease, public_id=item_id).page_id
        with locked_page(page_id):
            row = get_object_or_404(MusicRelease, page_id=page_id, public_id=item_id)
            require_delete_revision(request, MusicReleaseSerializer, row)
            row.delete()
        return Response(status=204)
