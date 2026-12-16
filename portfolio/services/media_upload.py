from contextlib import ExitStack
from dataclasses import dataclass
from io import BytesIO
from struct import error as StructError
from uuid import uuid4
import warnings

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from PIL import Image, ImageCms, ImageOps
from rest_framework.exceptions import ValidationError

from portfolio.models import MediaAsset, MediaMime
from portfolio.services.responsive_images import portrait_variants


IMAGE_FORMATS = {
    "JPEG": (MediaMime.JPEG, "jpg", {"quality": 95, "subsampling": 0, "optimize": True}),
    "PNG": (MediaMime.PNG, "png", {}),
    "WEBP": (MediaMime.WEBP, "webp", {"quality": 90, "method": 4}),
}
MAX_IMAGE_PIXELS = 16_000_000
MAX_IMAGE_SIDE = 6_000
DIMENSION_ERROR = "Resize the image to at most 6,000 pixels per side and 16 megapixels total."
INVALID_IMAGE = "Choose a valid JPEG, PNG, or WebP image."


@dataclass(frozen=True)
class PreparedImage:
    content: bytes
    width: int
    height: int
    mime_type: str
    extension: str
    variants: dict[str, bytes]


def check_dimensions(width, height):
    if max(width, height) > MAX_IMAGE_SIDE or width * height > MAX_IMAGE_PIXELS:
        raise ValidationError({"file": DIMENSION_ERROR})


def check_webp_canvas(upload):
    # Pillow opens WebP by allocating its canvas before returning the image.
    # Check the canvas size from the RIFF header before invoking that decoder.
    header = upload.read(30)
    upload.seek(0)
    if header[:4] != b"RIFF" or header[8:12] != b"WEBP":
        return
    chunk = header[12:16]
    if chunk == b"VP8X" and len(header) >= 30:
        width = int.from_bytes(header[24:27], "little") + 1
        height = int.from_bytes(header[27:30], "little") + 1
    elif chunk == b"VP8L" and len(header) >= 25 and header[20] == 0x2F:
        size = int.from_bytes(header[21:25], "little")
        width = (size & 0x3FFF) + 1
        height = ((size >> 14) & 0x3FFF) + 1
    elif chunk == b"VP8 " and len(header) >= 30 and header[23:26] == b"\x9d\x01\x2a":
        width = int.from_bytes(header[26:28], "little") & 0x3FFF
        height = int.from_bytes(header[28:30], "little") & 0x3FFF
    else:
        raise ValidationError({"file": INVALID_IMAGE})
    check_dimensions(width, height)


def convert_profile(image, profile):
    # Convert only the color channels. Restore the original alpha separately
    # for modes that represent it through a palette or color key.
    transparent = image.has_transparency_data
    srgb = ImageCms.createProfile("sRGB")
    if image.mode == "RGBA" or (image.mode == "RGB" and not transparent):
        ImageCms.profileToProfile(
            image, BytesIO(profile), srgb, inPlace=True, flags=ImageCms.Flags.COPY_ALPHA,
        )
        return image

    profile_mode = {"1": "L", "LA": "L", "P": "RGB"}.get(image.mode, image.mode)
    with ExitStack() as stack:
        alpha_source = image
        if transparent and "A" not in image.getbands():
            alpha_source = stack.enter_context(image.convert("RGBA"))
        colors = alpha_source if image.mode == "P" else image
        if profile_mode != colors.mode:
            colors = stack.enter_context(colors.convert(profile_mode))
        converted = ImageCms.profileToProfile(colors, BytesIO(profile), srgb, outputMode="RGB")
        if transparent:
            alpha = stack.enter_context(alpha_source.getchannel("A"))
            converted.putalpha(alpha)
        return converted


def encode_image(image, image_format, encoding_options, output):
    with ExitStack() as stack:
        pixels = image
        if profile := image.info.get("icc_profile"):
            pixels = convert_profile(image, profile)
            if pixels is not image:
                stack.callback(pixels.close)
        elif image_format == "PNG" and image.mode != "P":
            # A PNG color key changes rendered alpha. Preserve the decoded key
            # separately while dropping all of the source's ancillary metadata.
            encoding_options = {**encoding_options, "transparency": image.info.get("transparency")}
        elif image.mode not in ("RGB", "RGBA"):
            pixels = stack.enter_context(image.convert("RGBA" if image.has_transparency_data else "RGB"))
        pixels.info.clear()
        pixels.save(output, format=image_format, **encoding_options)


def verify_upload(upload):
    with Image.open(upload, formats=tuple(IMAGE_FORMATS)) as image:
        check_dimensions(*image.size)
        if getattr(image, "n_frames", 1) > 1:
            raise ValidationError({"file": "Animated images are not supported. Export a still image and try again."})
        image_format = image.format
        if upload.content_type != IMAGE_FORMATS[image_format][0]:
            raise ValidationError({"file": "The declared file type does not match the decoded image."})
        image.verify()
        return image_format


def decode_webp(upload):
    # Keep the oriented pixels but release the WebP decoder's canvas before
    # the color conversion and encoder allocate their own buffers.
    with Image.open(upload, formats=["WEBP"]) as source:
        return ImageOps.exif_transpose(source)


def prepare_upload(upload, *, responsive=False):
    if upload.size > settings.MEDIA_UPLOAD_MAX_BYTES:
        raise ValidationError({"file": "This image exceeds the upload size limit. Export a smaller image and try again."})
    try:
        with warnings.catch_warnings(), BytesIO() as output:
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            check_webp_canvas(upload)
            image_format = verify_upload(upload)
            mime_type, extension, encoding_options = IMAGE_FORMATS[image_format]
            upload.seek(0)
            with ExitStack() as stack:
                if image_format == "WEBP":
                    image = stack.enter_context(decode_webp(upload))
                else:
                    image = stack.enter_context(Image.open(upload, formats=[image_format]))
                    ImageOps.exif_transpose(image, in_place=True)
                width, height = image.size
                encode_image(image, image_format, encoding_options, output)
            if output.tell() > settings.MEDIA_UPLOAD_MAX_BYTES:
                raise ValidationError({"file": "The processed image exceeds the storage size limit. Resize it or export it in a smaller format and try again."})
            variants = portrait_variants(output) if responsive else {}
            return PreparedImage(output.getvalue(), width, height, mime_type, extension, variants)
    except (Image.DecompressionBombWarning, Image.DecompressionBombError) as error:
        raise ValidationError({"file": DIMENSION_ERROR}) from error
    except ImageCms.PyCMSError as error:
        raise ValidationError({"file": "The image color profile is invalid or unsupported. Export it in sRGB and try again."}) from error
    except (OSError, SyntaxError, ValueError, StructError) as error:
        raise ValidationError({"file": INVALID_IMAGE}) from error
    finally:
        upload.seek(0)


def store_upload(prepared, credit, source_url):
    asset = MediaAsset(width=prepared.width, height=prepared.height, mime_type=prepared.mime_type,
                       credit=credit, source_url=source_url)
    # Register each successful write for rollback until the whole set is persisted.
    with ExitStack() as cleanup:
        asset.file.save(f"{uuid4().hex}.{prepared.extension}", ContentFile(prepared.content), save=False)
        cleanup.callback(asset.file.delete, save=False)
        storage = asset.file.storage
        for width, content in prepared.variants.items():
            name = storage.save(f"uploads/{uuid4().hex}.webp", ContentFile(content))
            cleanup.callback(storage.delete, name)
            asset.variants[width] = name
        with transaction.atomic():
            asset.save()
        cleanup.pop_all()
    return asset
