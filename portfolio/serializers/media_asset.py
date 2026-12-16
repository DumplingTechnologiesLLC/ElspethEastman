from django.conf import settings
from rest_framework import serializers
from portfolio.models import MediaAsset
from portfolio.services.responsive_images import RESPONSIVE_WIDTHS


# Only advertise files shipped alongside the originals. The album covers are 700px wide.
BUNDLED_WIDTHS = {
    "seed/v1/home.jpg": RESPONSIVE_WIDTHS,
    "seed/v1/bio.jpg": RESPONSIVE_WIDTHS,
    "seed/v1/cello.jpg": RESPONSIVE_WIDTHS,
    "seed/v1/elspeth-the-musical.jpg": (480,),
    "seed/v1/return-of-the-elspeth.jpg": (480,),
    "seed/v1/i-saw-her-across-the-world-official-soundtrack.jpg": (480,),
}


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
        if widths := BUNDLED_WIDTHS.get(asset.file.name):
            base = data["url"].removesuffix(".jpg")
            sources = [
                {"width": width, "url": f"{base}-{width}.webp"}
                for width in widths
            ]
        elif asset.variants:
            sources = [
                {"width": int(width), "url": asset.file.storage.url(name)}
                for width, name in sorted(asset.variants.items(), key=lambda item: int(item[0]))
            ]
        else:
            return data
        if asset.width <= RESPONSIVE_WIDTHS[-1]:
            sources.append({"width": asset.width, "url": data["url"]})
        data["sources"] = sources
        return data
