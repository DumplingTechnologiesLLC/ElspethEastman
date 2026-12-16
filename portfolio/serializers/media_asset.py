from django.conf import settings
from rest_framework import serializers
from portfolio.models import MediaAsset
from portfolio.services.responsive_images import RESPONSIVE_WIDTHS


class MediaAssetSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id", read_only=True)
    url = serializers.SerializerMethodField()

    class Meta:
        model = MediaAsset
        fields = ("id", "url", "width", "height", "mime_type", "credit", "source_url", "created_at")

    def get_url(self, asset):
        # Seeded artwork ships with the application; uploads use configured storage.
        if asset.file.name.startswith("seed/"):
            return f"{settings.STATIC_URL}portfolio/{asset.file.name.removeprefix('seed/')}"
        return asset.file.url

    def to_representation(self, asset):
        data = super().to_representation(asset)
        if asset.file.name == "seed/v1/home.jpg":
            data["sources"] = [
                {"width": width, "url": f"{settings.STATIC_URL}portfolio/v1/home-{width}.webp"}
                for width in RESPONSIVE_WIDTHS
            ]
        elif asset.variants:
            sources = [
                {"width": int(width), "url": asset.file.storage.url(name)}
                for width, name in sorted(asset.variants.items(), key=lambda item: int(item[0]))
            ]
            if asset.width <= RESPONSIVE_WIDTHS[-1]:
                sources.append({"width": asset.width, "url": data["url"]})
            data["sources"] = sources
        return data
