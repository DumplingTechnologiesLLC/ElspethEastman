"""Precomputed sizes for the Home portrait and portfolio entries. Public reads never invoke an encoder."""

from contextlib import ExitStack
from io import BytesIO

from PIL import Image


RESPONSIVE_WIDTHS = (480, 800, 1200, 1600, 2048)
MAX_VARIANT_BYTES = 3 * 1024 * 1024


def image_variants(source):
    """Resize the oriented, sanitized image without upscaling or copying metadata."""
    variants = {}
    remaining = MAX_VARIANT_BYTES
    with ExitStack() as stack:
        image = stack.enter_context(Image.open(source))
        # Resolve PNG color keys before interpolation mixes neighboring pixels.
        mode = "RGBA" if image.has_transparency_data else "RGB"
        if image.mode != mode:
            image = stack.enter_context(image.convert(mode))
        image.info.clear()
        for width in RESPONSIVE_WIDTHS:
            if width >= image.width:
                break
            height = max(1, round(image.height * width / image.width))
            with image.resize((width, height), Image.Resampling.LANCZOS) as scaled, BytesIO() as output:
                scaled.save(output, format="WEBP", quality=86, method=4)
                if output.tell() > remaining:
                    break
                remaining -= output.tell()
                variants[str(width)] = output.getvalue()
    return variants
