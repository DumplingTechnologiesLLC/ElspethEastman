from contextlib import ExitStack
from functools import partial

from django.conf import settings
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from portfolio.api import ContentAPIView
from portfolio.serializers.media_asset import MediaAssetSerializer
from portfolio.serializers.media_upload import MediaUploadSerializer
from portfolio.services.creation import create_once
from portfolio.services.media_upload import store_upload


class MediaUnavailable(APIException):
    status_code = 503
    default_detail = "Image uploads are not configured for this environment."


class MediaAssetAPIView(ContentAPIView):
    parser_classes = (MultiPartParser, FormParser)

    def post(self, request):
        if not settings.MEDIA_UPLOADS_ENABLED:
            raise MediaUnavailable()
        # Bound work before the creation receipt hashes any uploaded bytes.
        size = sum(file.size for _, files in request.FILES.lists() for file in files)
        if size > settings.MEDIA_UPLOAD_MAX_BYTES:
            raise ValidationError({"file": "This image exceeds the upload size limit."})
        # Keep every storage write reversible through serialization, receipt
        # finalization and the commit of the outer database transaction.
        with ExitStack() as rollback:
            response = create_once(request, MediaAssetSerializer, partial(self.create, rollback=rollback))
            rollback.pop_all()
            return response

    def create(self, request, *, rollback):
        serializer = MediaUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        asset = store_upload(data["file"], data["decoded"], data["credit"], data["source_url"], rollback=rollback)
        return Response(MediaAssetSerializer(asset).data, status=201)
