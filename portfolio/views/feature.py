from rest_framework.response import Response

from portfolio.api import ContentAPIView
from portfolio.serializers.feature import FeatureInputSerializer
from portfolio.services.promotion import select_feature


class FeaturedItemAPIView(ContentAPIView):
    def patch(self, request):
        serializer = FeatureInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(select_feature(**serializer.validated_data))
