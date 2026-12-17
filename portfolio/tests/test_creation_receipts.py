from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier, Event
from unittest import skipUnless
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import OperationalError, close_old_connections, connection
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from portfolio.models import Appearance, CreationReceipt, MediaAsset, Page, PageKind
from portfolio.tests.base import EmptyPortfolioTestCase
from portfolio.serializers.media_upload import MediaUploadSerializer
from portfolio.services.media_upload import store_upload
from portfolio.services.responsive_images import RESPONSIVE_WIDTHS
from portfolio.tests.test_media import encode_upload, image_file


APPEARANCES = "/api/v2/press/appearances/"
UPLOADS = "/api/v2/media/assets/"


def editor_headers(name):
    editor = get_user_model().objects.create_user(name)
    return {"HTTP_AUTHORIZATION": f"Token {Token.objects.create(user=editor).key}"}


def appearance(page):
    return {"page_id": str(page.public_id), "title": "Convention", "year": "2026", "format": "Panel", "url": None}


class CreationReceiptTests(EmptyPortfolioTestCase):
    def setUp(self):
        self.key = str(uuid4())
        self.headers = {**editor_headers("editor"), "HTTP_IDEMPOTENCY_KEY": self.key}
        self.data = appearance(Page.objects.get(kind=PageKind.PRESS))

    def post(self, data, path=APPEARANCES):
        return self.client.post(path, data, content_type="application/json", **self.headers)

    def test_retry_returns_one_canonical_item_and_never_recreates_a_deleted_item(self):
        first = self.post(self.data)
        self.assertEqual(first.status_code, 201)
        retry = self.post(dict(reversed(list(self.data.items()))))
        self.assertEqual(retry.status_code, 201)
        self.assertEqual(first.json(), retry.json())
        self.assertEqual(Appearance.objects.count(), 1)
        Appearance.objects.update(title="Edited after creation")
        self.assertEqual(self.post(self.data).json()["title"], "Edited after creation")
        Appearance.objects.all().delete()
        self.assertEqual(self.post(self.data).status_code, 409)
        self.assertFalse(Appearance.objects.exists())

    def test_key_is_bound_to_editor_endpoint_and_input(self):
        self.assertEqual(self.post(self.data).status_code, 201)
        self.assertEqual(self.post({**self.data, "year": "2027"}).status_code, 409)
        self.assertEqual(self.post(self.data, "/api/v2/pages/copy/").status_code, 409)
        self.headers.update(editor_headers("second"))
        self.assertEqual(self.post(self.data).status_code, 201)
        self.headers["HTTP_IDEMPOTENCY_KEY"] = str(uuid4())
        self.assertEqual(self.post(self.data).status_code, 201)
        self.assertEqual(Appearance.objects.count(), 3)

    def test_failures_do_not_consume_keys_and_expired_receipts_are_pruned(self):
        self.headers["HTTP_IDEMPOTENCY_KEY"] = "invalid"
        self.assertEqual(self.post(self.data).status_code, 400)
        self.headers["HTTP_IDEMPOTENCY_KEY"] = self.key
        self.assertEqual(self.post({}).status_code, 400)
        self.assertFalse(CreationReceipt.objects.exists())
        self.assertEqual(self.post(self.data).status_code, 201)
        CreationReceipt.objects.update(created_at=timezone.now() - timedelta(days=2))
        self.headers["HTTP_IDEMPOTENCY_KEY"] = str(uuid4())
        self.assertEqual(self.post(self.data).status_code, 201)
        self.assertEqual(CreationReceipt.objects.count(), 1)
        self.assertEqual(Appearance.objects.count(), 2)

    def test_cleanup_bounds_the_batch_but_always_expires_the_requested_key(self):
        self.assertEqual(self.post(self.data).status_code, 201)
        user = Token.objects.get().user
        CreationReceipt.objects.bulk_create([
            CreationReceipt(editor=user, key=uuid4(), fingerprint="old")
            for _ in range(105)
        ])
        CreationReceipt.objects.update(created_at=timezone.now() - timedelta(days=3))
        CreationReceipt.objects.filter(key=self.key).update(created_at=timezone.now() - timedelta(days=2))
        self.assertEqual(self.post({**self.data, "title": "New event"}).status_code, 201)
        self.assertEqual(CreationReceipt.objects.count(), 6)
        self.assertEqual(Appearance.objects.count(), 2)

    def test_authentication_precedes_replay_and_revocation_fails_closed(self):
        self.assertEqual(self.post(self.data).status_code, 201)
        with patch("portfolio.services.creation.retrieve_request_db_token", return_value=None):
            self.assertEqual(self.post(self.data).status_code, 403)
        del self.headers["HTTP_AUTHORIZATION"]
        self.assertEqual(self.post(self.data).status_code, 403)

    @override_settings(MEDIA_UPLOAD_MAX_BYTES=1)
    def test_upload_serializer_also_guards_direct_callers(self):
        serializer = MediaUploadSerializer(data={"file": image_file()})
        self.assertFalse(serializer.is_valid())
        self.assertIn("file", serializer.errors)

    @override_settings(MEDIA_UPLOADS_ENABLED=True)
    def test_over_limit_uploads_are_rejected_before_hashing_or_storing(self):
        limit = image_file().size
        for budget, files in ((limit - 1, [image_file()]), (limit, [image_file(), image_file()])):
            with self.subTest(budget=budget), override_settings(MEDIA_UPLOAD_MAX_BYTES=budget):
                with patch("portfolio.services.creation.request_fingerprint") as fingerprint:
                    response = self.client.post(UPLOADS, {"file": files}, **self.headers)
                    self.assertEqual(response.status_code, 400)
                    self.assertIn("file", response.json()["fields"])
                    fingerprint.assert_not_called()
        self.assertFalse(MediaAsset.objects.exists())

    @override_settings(MEDIA_UPLOADS_ENABLED=True)
    def test_failed_receipt_removes_stored_files_and_allows_a_clean_retry(self):
        save = CreationReceipt.save
        file_count = 1 + len(RESPONSIVE_WIDTHS)

        def fail_completion(receipt, **kwargs):
            if receipt.record_id is not None:
                self.assertTrue(MediaAsset.objects.exists())
                self.assertEqual(len(list(Path(root).glob("uploads/*"))), file_count)
                raise OperationalError("Receipt write failed")
            return save(receipt, **kwargs)

        def upload():
            with Image.new("RGB", (2100, 1200), color="blue") as image:
                payload = {"file": encode_upload(image, "JPEG"), "responsive": "true"}
                return self.client.post(UPLOADS, payload, **self.headers)

        with TemporaryDirectory() as root, override_settings(MEDIA_ROOT=root):
            with patch.object(CreationReceipt, "save", fail_completion):
                with self.assertRaisesMessage(OperationalError, "Receipt write failed"):
                    upload()
            self.assertFalse(CreationReceipt.objects.exists())
            self.assertFalse(MediaAsset.objects.exists())
            self.assertEqual(list(Path(root).glob("uploads/*")), [])
            response = upload()
            self.assertEqual(response.status_code, 201)
            self.assertEqual(upload().json(), response.json())
            self.assertEqual(len(list(Path(root).glob("uploads/*"))), file_count)

    @override_settings(MEDIA_UPLOADS_ENABLED=True)
    def test_upload_retries_do_not_write_a_second_file_or_reuse_a_key_for_different_bytes(self):
        def upload(file, credit="Photographer"):
            return self.client.post(UPLOADS, {"file": file, "credit": credit}, **self.headers)

        with TemporaryDirectory() as root, override_settings(MEDIA_ROOT=root):
            original = upload(image_file())
            self.assertEqual(original.status_code, 201, original.content)
            with patch("portfolio.views.media.store_upload") as store:
                self.assertEqual(upload(image_file(name="renamed.png")).json(), original.json())
                self.assertEqual(upload(image_file(), credit="Changed").status_code, 409)
                changed = image_file()
                changed.seek(0)
                changed.write(b"changed")
                changed.seek(0)
                self.assertEqual(upload(changed).status_code, 409)
                store.assert_not_called()
            self.assertEqual(MediaAsset.objects.count(), 1)
            self.assertEqual(len(list(Path(root).glob("uploads/*"))), 1)


@skipUnless(connection.vendor == "postgresql", "Concurrent writes use PostgreSQL row locks.")
class ConcurrentCreationTests(TransactionTestCase):
    @override_settings(MEDIA_UPLOADS_ENABLED=True)
    def test_database_commit_failure_rolls_back_storage_with_or_without_a_receipt(self):
        editor = editor_headers("commit")
        with TemporaryDirectory() as root, override_settings(MEDIA_ROOT=root):
            for headers in [editor, {**editor, "HTTP_IDEMPOTENCY_KEY": str(uuid4())}]:
                real_commit = connection.commit

                def reject_upload():
                    if list(Path(root).glob("uploads/*")):
                        raise OperationalError("Commit failed")
                    real_commit()

                with patch.object(connection, "commit", reject_upload):
                    with self.assertRaisesMessage(OperationalError, "Commit failed"):
                        APIClient().post(UPLOADS, {"file": image_file()}, format="multipart", **headers)
                self.assertEqual(list(Path(root).glob("uploads/*")), [])
                self.assertFalse(MediaAsset.objects.filter(file__startswith="uploads/").exists())
                self.assertFalse(CreationReceipt.objects.exists())

    @override_settings(MEDIA_UPLOADS_ENABLED=True)
    def test_slow_upload_does_not_block_another_editor_on_expired_receipts(self):
        page, _ = Page.objects.get_or_create(kind=PageKind.PRESS, defaults={"title": "Press", "slug": "press"})
        writer = {**editor_headers("writer"), "HTTP_IDEMPOTENCY_KEY": str(uuid4())}
        uploader = {**editor_headers("uploader"), "HTTP_IDEMPOTENCY_KEY": str(uuid4())}
        self.assertEqual(APIClient().post(APPEARANCES, appearance(page), format="json", **writer).status_code, 201)
        CreationReceipt.objects.update(created_at=timezone.now() - timedelta(days=2))
        started, resume = Event(), Event()

        def slow_store(*args, **kwargs):
            started.set()
            self.assertTrue(resume.wait(15))
            return store_upload(*args, **kwargs)

        def post(path, data, fmt, headers):
            try:
                return APIClient().post(path, data, format=fmt, **headers).status_code
            finally:
                close_old_connections()

        with TemporaryDirectory() as root, override_settings(MEDIA_ROOT=root), patch(
            "portfolio.views.media.store_upload", slow_store
        ), ThreadPoolExecutor(max_workers=2) as pool:
            upload = pool.submit(post, UPLOADS, {"file": image_file()}, "multipart", uploader)
            try:
                self.assertTrue(started.wait(5))
                other = pool.submit(post, APPEARANCES, appearance(page), "json", writer)
                self.assertEqual(other.result(timeout=5), 201)
            finally:
                resume.set()
            self.assertEqual(upload.result(timeout=5), 201)

    def test_two_workers_commit_exactly_one_record(self):
        page, _ = Page.objects.get_or_create(kind=PageKind.PRESS, defaults={"title": "Press", "slug": "press"})
        headers = {**editor_headers("concurrent"), "HTTP_IDEMPOTENCY_KEY": str(uuid4())}
        start = Barrier(2)

        def submit():
            close_old_connections()
            try:
                client = APIClient()
                start.wait(timeout=10)
                response = client.post(APPEARANCES, appearance(page), format="json", **headers)
                return response.status_code, response.json()["id"]
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = [pool.submit(submit) for _ in range(2)]
            first, second = [result.result(timeout=15) for result in results]
        self.assertEqual(first[0], 201)
        self.assertEqual(first, second)
        self.assertEqual(Appearance.objects.filter(page=page, title="Convention").count(), 1)
