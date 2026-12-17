from io import BytesIO
import os
from pathlib import Path
from random import Random
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from portfolio.tests.base import EmptyPortfolioTestCase as TestCase
import environ
from PIL import ExifTags, Image, ImageCms, PngImagePlugin
from rest_framework.authtoken.models import Token

from config.media import media_settings
from portfolio.models import MediaAsset


def encode_upload(image, image_format, *, content_type=None, name="portrait", trailer=b"", **options):
    with BytesIO() as data:
        image.save(data, format=image_format, **options)
        return SimpleUploadedFile(name, data.getvalue() + trailer, content_type=content_type or Image.MIME[image_format])


def image_file(image_format="PNG", content_type="image/png", name="portrait.png"):
    with Image.new("RGB", (8, 6), color="red") as image:
        return encode_upload(image, image_format, content_type=content_type, name=name)


def private_exif(orientation):
    exif = Image.Exif()
    exif[ExifTags.Base.Orientation] = orientation
    exif[ExifTags.Base.Artist] = "private artist"
    exif[ExifTags.IFD.GPSInfo] = {1: "N", 2: (12.0, 34.0, 56.0), 3: "W", 4: (98.0, 7.0, 6.0)}
    return exif


def srgb_profile():
    return ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()


class MediaUploadTests(TestCase):
    def setUp(self):
        directory = TemporaryDirectory(prefix="elspeth-media-test-")
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        settings = override_settings(MEDIA_ROOT=directory.name, MEDIA_UPLOADS_ENABLED=True)
        settings.enable()
        self.addCleanup(settings.disable)
        token = Token.objects.create(user=get_user_model().objects.create_user("image-editor"))
        self.headers = {"HTTP_AUTHORIZATION": f"Token {token.key}"}

    def upload(self, file, **fields):
        return self.client.post("/api/v2/media/assets/", {"file": file, **fields}, **self.headers)

    def assert_file_error(self, response, message=None):
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("file", response.json()["fields"])
        if message is not None:
            self.assertIn(message, response.json()["fields"]["file"][0])
        self.assertEqual(MediaAsset.objects.count(), 0)
        self.assertEqual(list(self.root.rglob("*")), [])

    def publicly_retrieve(self, upload, **fields):
        response = self.upload(upload, **fields)
        self.assertEqual(response.status_code, 201, response.content)
        record = response.json()
        retrieved = self.client.get(record["url"])
        self.assertEqual(retrieved.status_code, 200)
        self.assertEqual(retrieved["Content-Type"], record["mime_type"])
        return record, b"".join(retrieved.streaming_content)

    def test_supported_images_are_verified_stored_and_publicly_readable(self):
        for image_format, mime, suffix in (("PNG", "image/png", "png"), ("JPEG", "image/jpeg", "jpg"), ("WEBP", "image/webp", "webp")):
            with self.subTest(image_format=image_format):
                response = self.upload(image_file(image_format, mime, "untrusted-name.svg"), credit="Photographer", source_url="https://example.invalid/source")
                self.assertEqual(response.status_code, 201, response.content)
                record = response.json()
                self.assertEqual((record["width"], record["height"], record["mime_type"]), (8, 6, mime))
                self.assertEqual(record["credit"], "Photographer")
                self.assertEqual(record["source_url"], "https://example.invalid/source")
                self.assertRegex(record["url"], rf"^/media/uploads/[a-f0-9]{{32}}\.{suffix}$")
                asset = MediaAsset.objects.get(public_id=record["id"])
                self.assertTrue(self.root.joinpath(asset.file.name).is_file())
                retrieved = self.client.get(record["url"])
                self.assertEqual(retrieved.status_code, 200)
                with Image.open(BytesIO(b"".join(retrieved.streaming_content))) as stored:
                    self.assertEqual(stored.size, (8, 6))
        self.assertEqual(MediaAsset.objects.count(), 3)

    def test_responsive_portrait_uses_oriented_pixels_and_keeps_native_size(self):
        with Image.new("RGB", (900, 600), color="red") as image:
            record, _ = self.publicly_retrieve(
                encode_upload(image, "JPEG", exif=private_exif(6)), responsive="true",
            )
        small, native = record["sources"]
        self.assertEqual(native, {"width": 600, "url": record["url"]})
        self.assertEqual(small["width"], 480)
        self.assertRegex(small["url"], r"^/media/uploads/[a-f0-9]{32}\.webp$")
        response = self.client.get(small["url"])
        with Image.open(BytesIO(b"".join(response.streaming_content))) as stored:
            self.assertEqual(stored.size, (480, 720))
            self.assertEqual(stored.format, "WEBP")
            self.assertFalse(stored.getexif())

    def test_large_portrait_limits_source_widths_and_preserves_transparency(self):
        with Image.new("RGB", (2100, 1050), color="red") as image:
            image.paste("blue", (1050, 0, 2100, 1050))
            record, _ = self.publicly_retrieve(
                encode_upload(image, "PNG", transparency=(255, 0, 0)), responsive=True,
            )
        self.assertEqual([item["width"] for item in record["sources"]], [480, 800, 1200, 1600, 2048])
        for item in record["sources"]:
            response = self.client.get(item["url"])
            with Image.open(BytesIO(b"".join(response.streaming_content))) as stored:
                self.assertEqual(stored.size, (item["width"], item["width"] // 2))
                self.assertEqual(stored.getpixel((0, 0))[3], 0)
                self.assertEqual(stored.getpixel((stored.width - 1, 0))[3], 255)

    def test_small_ordinary_and_over_budget_images_skip_derivatives(self):
        self.assertNotIn("sources", self.upload(image_file(), responsive=True).json())
        with Image.new("RGB", (800, 800)) as image:
            self.assertNotIn("sources", self.upload(encode_upload(image, "PNG")).json())
            with patch("portfolio.services.responsive_images.MAX_VARIANT_BYTES", 1):
                record, _ = self.publicly_retrieve(encode_upload(image, "PNG"), responsive=True)
                self.assertNotIn("sources", record)
        self.assertEqual(len(list(self.root.rglob("*.*"))), 3)

    def test_failed_save_removes_all_generated_portrait_files(self):
        with Image.new("RGB", (900, 600)) as image:
            with patch.object(MediaAsset, "save", side_effect=RuntimeError("Database unavailable")):
                with self.assertRaisesMessage(RuntimeError, "Database unavailable"):
                    self.upload(encode_upload(image, "JPEG"), responsive=True)
        self.assertEqual(list(self.root.rglob("*.*")), [])
        self.assertFalse(MediaAsset.objects.exists())

    def test_optional_attribution_defaults_and_generated_names_do_not_overwrite(self):
        first, second = self.upload(image_file()).json(), self.upload(image_file()).json()
        self.assertEqual(first["credit"], "")
        self.assertEqual(first["source_url"], "")
        self.assertNotEqual(first["url"], second["url"])
        self.assertEqual(len(list(self.root.joinpath("uploads").iterdir())), 2)

    def test_uploads_reject_missing_empty_oversized_and_unsupported_files(self):
        self.assert_file_error(self.client.post("/api/v2/media/assets/", {}, **self.headers))
        self.assert_file_error(self.upload(SimpleUploadedFile("empty.png", b"", content_type="image/png")))
        with override_settings(MEDIA_UPLOAD_MAX_BYTES=10):
            self.assert_file_error(self.upload(image_file()))
        self.assert_file_error(self.upload(image_file("GIF", "image/gif")))
        self.assert_file_error(self.upload(SimpleUploadedFile("image.svg", b'<svg xmlns="http://www.w3.org/2000/svg"/>', content_type="image/svg+xml")))

    def test_forged_mime_and_truncated_images_are_rejected_before_storage(self):
        self.assert_file_error(self.upload(image_file(content_type="image/jpeg")))
        damaged = image_file("JPEG", "image/jpeg")
        self.assert_file_error(self.upload(SimpleUploadedFile("broken.jpg", damaged.read()[:-30], content_type="image/jpeg")))

    def test_jpeg_public_copy_applies_every_orientation_and_drops_private_metadata(self):
        red, green, blue, yellow = (255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0)
        expected_corners = (
            (red, green, blue, yellow),
            (green, red, yellow, blue),
            (yellow, blue, green, red),
            (blue, yellow, red, green),
            (red, blue, green, yellow),
            (blue, red, yellow, green),
            (yellow, green, blue, red),
            (green, yellow, red, blue),
        )
        with Image.new("RGB", (32, 20)) as image:
            for color, box in zip((red, green, blue, yellow), (
                (0, 0, 16, 10), (16, 0, 32, 10), (0, 10, 16, 20), (16, 10, 32, 20),
            )):
                image.paste(color, box)
            for orientation, corners in enumerate(expected_corners, start=1):
                with self.subTest(orientation=orientation):
                    upload = encode_upload(
                        image, "JPEG", quality=95, subsampling=0, icc_profile=srgb_profile(),
                        exif=private_exif(orientation), comment=b"private comment",
                        xmp=b"<xmp>private annotation</xmp>", trailer=b"private trailer",
                    )
                    record, public_bytes = self.publicly_retrieve(
                        upload, credit="Public credit", source_url="https://example.invalid/public-source",
                    )
                    expected_size = (32, 20) if orientation < 5 else (20, 32)
                    self.assertEqual((record["width"], record["height"]), expected_size)
                    self.assertEqual(record["credit"], "Public credit")
                    self.assertEqual(record["source_url"], "https://example.invalid/public-source")
                    self.assertNotIn(b"private", public_bytes)
                    with Image.open(BytesIO(public_bytes)) as stored:
                        self.assertEqual(stored.format, "JPEG")
                        self.assertEqual(stored.size, expected_size)
                        self.assertFalse(stored.getexif())
                        self.assertTrue({"icc_profile", "comment", "xmp"}.isdisjoint(stored.info))
                        w, h = stored.size
                        for point, expected in zip(((2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3)), corners):
                            for actual, channel in zip(stored.getpixel(point), expected):
                                self.assertAlmostEqual(actual, channel, delta=4)

    def test_palette_png_preserves_transparency_and_reflection_without_text_or_profile_metadata(self):
        metadata = PngImagePlugin.PngInfo()
        metadata.add_text("Owner", "private PNG text")
        metadata.add_itxt("XML:com.adobe.xmp", "<xmp>private PNG annotation</xmp>")
        with Image.new("P", (2, 1)) as image:
            image.putpalette([230, 50, 60, 50, 210, 70])
            image.putdata([0, 1])
            for profile in (None, srgb_profile()):
                with self.subTest(has_profile=bool(profile)):
                    png = encode_upload(
                        image, "PNG", transparency=b"\0\x7f", pnginfo=metadata,
                        exif=private_exif(2), icc_profile=profile,
                    )
                    record, public_bytes = self.publicly_retrieve(png)
                    self.assertEqual((record["width"], record["height"]), (2, 1))
                    self.assertNotIn(b"private", public_bytes)
                    with Image.open(BytesIO(public_bytes)) as stored:
                        self.assertEqual(stored.format, "PNG")
                        self.assertFalse(stored.getexif())
                        self.assertEqual(stored.text, {})
                        self.assertNotIn("icc_profile", stored.info)
                        self.assertEqual(stored.getpixel((0, 0)), (50, 210, 70, 127))
                        self.assertEqual(stored.getpixel((1, 0)), (230, 50, 60, 0))
            for profile in (None, srgb_profile()):
                _, public_bytes = self.publicly_retrieve(encode_upload(image, "PNG", icc_profile=profile))
                with Image.open(BytesIO(public_bytes)) as stored:
                    self.assertEqual(stored.getpixel((0, 0)), (230, 50, 60))

    def test_png_preserves_native_sixteen_bit_samples_and_pixel_transparency_key(self):
        with Image.new("I;16", (2, 1)) as image:
            image.putpixel((0, 0), 1_337)
            image.putpixel((1, 0), 65_535)
            record, public_bytes = self.publicly_retrieve(encode_upload(image, "PNG", transparency=1_337))
        self.assertEqual((record["width"], record["height"]), (2, 1))
        with Image.open(BytesIO(public_bytes)) as stored:
            self.assertEqual(stored.getpixel((0, 0)), 1_337)
            self.assertEqual(stored.getpixel((1, 0)), 65_535)
            self.assertEqual(stored.info["transparency"], 1_337)

    def test_png_color_profile_conversion_preserves_rgb_color_key_as_alpha(self):
        with Image.new("RGB", (2, 1), color="red") as image:
            image.putpixel((1, 0), (0, 0, 255))
            _, public_bytes = self.publicly_retrieve(
                encode_upload(image, "PNG", transparency=(255, 0, 0), icc_profile=srgb_profile()),
            )
        with Image.open(BytesIO(public_bytes)) as stored:
            self.assertNotIn("icc_profile", stored.info)
            self.assertEqual(stored.getpixel((0, 0)), (255, 0, 0, 0))
            self.assertEqual(stored.getpixel((1, 0)), (0, 0, 255, 255))

    def test_webp_public_copy_preserves_colors_alpha_and_orientation_without_metadata(self):
        with Image.new("RGBA", (30, 20), (20, 100, 150, 120)) as image:
            image.paste((100, 50, 80, 80), (0, 0, 15, 10))
            upload = encode_upload(
                image, "WEBP", lossless=True, exif=private_exif(6), icc_profile=srgb_profile(),
                xmp=b"<xmp>private WebP annotation</xmp>",
            )
            record, public_bytes = self.publicly_retrieve(upload)
        self.assertEqual((record["width"], record["height"]), (20, 30))
        self.assertNotIn(b"private", public_bytes)
        with Image.open(BytesIO(public_bytes)) as stored:
            self.assertEqual(stored.format, "WEBP")
            for position, expected in (((16, 4), (100, 50, 80, 80)), ((4, 4), (20, 100, 150, 120))):
                *color, alpha = stored.getpixel(position)
                self.assertEqual(alpha, expected[3])
                for actual, channel in zip(color, expected[:3]):
                    self.assertAlmostEqual(actual, channel, delta=6)
            self.assertFalse(stored.getexif())
            self.assertTrue({"icc_profile", "xmp"}.isdisjoint(stored.info))

    def test_invalid_profile_recommends_exporting_as_srgb(self):
        with Image.new("RGB", (4, 3), "red") as image:
            upload = encode_upload(image, "PNG", icc_profile=b"invalid color profile")
        self.assert_file_error(self.upload(upload), "Export it in sRGB")

    def test_animation_requires_exporting_a_still_image(self):
        for image_format in ("PNG", "WEBP"):
            with self.subTest(image_format=image_format), Image.new("RGB", (4, 3), "red") as first:
                with Image.new("RGB", (4, 3), "blue") as second:
                    upload = encode_upload(first, image_format, save_all=True, append_images=[second], duration=100)
                self.assert_file_error(self.upload(upload), "Export a still image")

    def test_exact_pixel_and_side_limits_are_accepted_without_resizing(self):
        for size in ((4000, 4000), (6000, 1), (1, 6000)):
            with self.subTest(size=size), Image.new("1", size) as image:
                record, public_bytes = self.publicly_retrieve(encode_upload(image, "PNG"))
                self.assertEqual((record["width"], record["height"]), size)
                with Image.open(BytesIO(public_bytes)) as stored:
                    self.assertEqual(stored.size, size)

    def test_png_dimension_limits_are_checked_before_pixel_decode(self):
        for size in ((4001, 4000), (6001, 1), (1, 6001)):
            with self.subTest(size=size), Image.new("1", size) as image:
                upload = encode_upload(image, "PNG")
                with patch.object(PngImagePlugin.PngImageFile, "load", side_effect=AssertionError("Pixel decode started")):
                    self.assert_file_error(self.upload(upload), "6,000 pixels per side and 16 megapixels")

    def test_webp_dimension_limits_are_checked_before_pillow_allocates_the_canvas(self):
        cases = (
            (b"VP8 ", {"lossless": False}),
            (b"VP8L", {"lossless": True}),
            (b"VP8X", {"xmp": b"<xmp>test</xmp>"}),
        )
        for chunk, options in cases:
            with self.subTest(chunk=chunk), Image.new("RGB", (6001, 2), "red") as image:
                upload = encode_upload(image, "WEBP", **options)
                self.assertEqual(upload.read(16)[12:], chunk)
                upload.seek(0)
                with patch.object(Image, "open", side_effect=AssertionError("Decoder started")):
                    self.assert_file_error(self.upload(upload), "6,000 pixels per side")

    def test_truncated_or_unrecognized_webp_canvas_headers_are_rejected(self):
        with Image.new("RGB", (4, 3), "red") as image:
            payload = encode_upload(image, "WEBP").read()
        for malformed in (payload[:20], payload[:12] + b"JUNK" + payload[16:]):
            with self.subTest(header=malformed[:16]), patch.object(Image, "open", side_effect=AssertionError("Decoder started")):
                upload = SimpleUploadedFile("broken.webp", malformed, content_type="image/webp")
                self.assert_file_error(self.upload(upload), "Choose a valid JPEG, PNG, or WebP")

    def test_processed_image_must_fit_byte_limit_even_when_the_original_fits(self):
        with Image.frombytes("L", (128, 128), Random(42).randbytes(128 * 128)) as image:
            upload = encode_upload(image, "JPEG", quality=5)
        with override_settings(MEDIA_UPLOAD_MAX_BYTES=upload.size):
            self.assert_file_error(self.upload(upload), "processed image exceeds the storage size limit")

    def test_decompression_warning_and_bomb_error_are_rejected(self):
        for limit in (25, 10):
            with self.subTest(limit=limit), patch.object(Image, "MAX_IMAGE_PIXELS", limit):
                self.assert_file_error(self.upload(image_file()))

    def test_attribution_validates_urls_and_unknown_fields_are_rejected(self):
        response = self.upload(image_file(), source_url="javascript:alert(1)")
        self.assertEqual(response.status_code, 400)
        self.assertIn("source_url", response.json()["fields"])
        response = self.upload(image_file(), width=1000)
        self.assertEqual(response.status_code, 400)
        self.assertIn("width", response.json()["fields"])

    def test_failed_database_save_removes_the_unattached_file(self):
        with patch.object(MediaAsset, "save", side_effect=RuntimeError("Database unavailable")):
            with self.assertRaisesMessage(RuntimeError, "Database unavailable"):
                self.upload(image_file())
        self.assertEqual(list(self.root.rglob("*.*")), [])
        self.assertEqual(MediaAsset.objects.count(), 0)

    def test_upload_requires_authentication_and_enabled_environment(self):
        with patch("portfolio.serializers.media_upload.prepare_upload") as prepare:
            self.assertEqual(self.client.post("/api/v2/media/assets/", {"file": image_file()}).status_code, 403)
            with override_settings(MEDIA_UPLOADS_ENABLED=False):
                response = self.upload(image_file())
                self.assertEqual(response.status_code, 503)
                self.assertIn("detail", response.json())
            prepare.assert_not_called()
        self.assertEqual(self.client.get("/api/v2/media/assets/").status_code, 405)

    def test_persistent_deployments_never_serve_local_files(self):
        response = self.upload(image_file())
        for environment in ("staging", "production"):
            with self.subTest(environment=environment), override_settings(DEPLOYMENT_ENV=environment):
                self.assertEqual(self.client.get(response.json()["url"]).status_code, 404)
        self.assertEqual(self.client.get("/media/missing.png").status_code, 404)
        self.assertEqual(self.client.get("/media/../manage.py").status_code, 400)


class MediaConfigurationTests(SimpleTestCase):
    def configuration(self, environment, **values):
        defaults = {"MEDIA_STORAGE_BUCKET": "", "MEDIA_UPLOADS_ENABLED": "", "MEDIA_UPLOAD_MAX_BYTES": "10485760"}
        defaults.update(values)
        if defaults["MEDIA_UPLOADS_ENABLED"] == "":
            del defaults["MEDIA_UPLOADS_ENABLED"]
        with patch.dict(os.environ, defaults):
            return media_settings(environ.Env(), "/app", environment)

    def test_disposable_environments_use_local_storage_and_ten_megabyte_limit(self):
        for environment in ("development", "ci", "review"):
            settings = self.configuration(environment)
            self.assertTrue(settings["MEDIA_UPLOADS_ENABLED"])
            self.assertEqual(settings["storage"]["BACKEND"], "django.core.files.storage.FileSystemStorage")
            self.assertEqual(settings["MEDIA_UPLOAD_MAX_BYTES"], 10 * 1024 * 1024)
            self.assertEqual(settings["MEDIA_ROOT"], "/app/.media")

    def test_staging_and_production_require_persistent_storage_before_enabling_uploads(self):
        for environment in ("staging", "production"):
            self.assertFalse(self.configuration(environment)["MEDIA_UPLOADS_ENABLED"])
            with self.assertRaisesRegex(ValueError, "require MEDIA_STORAGE_BUCKET"):
                self.configuration(environment, MEDIA_UPLOADS_ENABLED="True")

    def test_s3_compatible_storage_keeps_static_assets_independent(self):
        result = self.configuration("staging", MEDIA_STORAGE_BUCKET="staging-images", MEDIA_STORAGE_REGION="eu-west-1",
                                    MEDIA_STORAGE_ENDPOINT="https://storage.example.invalid", MEDIA_PUBLIC_HOST="images.example.invalid")
        self.assertTrue(result["MEDIA_UPLOADS_ENABLED"])
        self.assertEqual(result["storage"]["BACKEND"], "storages.backends.s3.S3Storage")
        options = result["storage"]["OPTIONS"]
        self.assertEqual(options["bucket_name"], "staging-images")
        self.assertEqual(options["region_name"], "eu-west-1")
        self.assertEqual(options["endpoint_url"], "https://storage.example.invalid")
        self.assertEqual(options["custom_domain"], "images.example.invalid")
        self.assertEqual(options["location"], "portfolio")
        self.assertFalse(options["querystring_auth"])
        self.assertFalse(options["file_overwrite"])

    def test_upload_limit_must_be_positive(self):
        with self.assertRaisesRegex(ValueError, "must be positive"):
            self.configuration("ci", MEDIA_UPLOAD_MAX_BYTES="0")


class MediaLimitTests(TestCase):
    @override_settings(MEDIA_UPLOAD_MAX_BYTES=1234567)
    def test_editor_receives_the_configured_byte_limit(self):
        self.assertContains(self.client.get("/cms"), '<meta name="media-upload-max-bytes" content="1234567">', html=True)
