from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from portfolio.tests.base import EmptyPortfolioTestCase as TestCase
from rest_framework.authtoken.models import Token

from portfolio.models import ContentEntry, MediaAsset, Page, PageKind
from portfolio.serializers.content_entry import ContentEntrySerializer


class PromotionTests(TestCase):
    def setUp(self):
        self.voice = Page.objects.get(kind=PageKind.VOICEOVER)
        self.stream = Page.objects.get(kind=PageKind.STREAMING)
        self.home = Page.objects.get(kind=PageKind.HOME)
        self.asset = MediaAsset.objects.create(file="seed/role.png", width=800, height=600, mime_type="image/png")
        self.first = ContentEntry.objects.create(page=self.voice, title="Tristana", eyebrow="League", description="Summary",
                                                  asset=self.asset, alt_text="Tristana", sort_order=3)
        self.second = ContentEntry.objects.create(page=self.voice, title="Cadence", eyebrow="NecroDancer", description="Summary",
                                                   asset=self.asset, alt_text="Cadence", sort_order=4)
        self.imageless = ContentEntry.objects.create(page=self.stream, title="Stream", eyebrow="Game", description="Summary",
                                                      action_label="Watch", action_url="https://example.invalid/watch")
        token = Token.objects.create(user=get_user_model().objects.create_user("feature-editor"))
        self.headers = {"HTTP_AUTHORIZATION": f"Token {token.key}"}

    def send(self, method, url, data=None):
        return getattr(self.client, method)(url, data=data, content_type="application/json", **self.headers)

    def promote(self, item_id, page=None, *, expected=None):
        target = next((entry for entry in (self.first, self.second, self.imageless)
                       if str(entry.public_id) == item_id), None)
        return self.send("patch", "/api/v2/content/features/", {
            "target_revision": ContentEntrySerializer(target).data["revision"] if target else None,
            "page_id": str((page or self.voice).public_id), "item_id": item_id, "expected_item_id": expected,
        })

    def test_promote_switch_and_demote_reuse_records_without_changing_manual_order(self):
        original = list(self.voice.entries.values_list("id", "sort_order"))
        previous = None
        for selection in (str(self.first.public_id), str(self.first.public_id), str(self.second.public_id), None):
            response = self.promote(selection, expected=previous)
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.json(), {"page_id": str(self.voice.public_id), "item_id": selection})
            previous = response.json()["item_id"]
            self.assertEqual([str(value) for value in self.voice.entries.filter(is_featured=True).values_list("public_id", flat=True)], [] if selection is None else [selection])
            self.assertEqual(list(self.voice.entries.values_list("id", "sort_order")), original)
        self.assertEqual(self.voice.entries.count(), 2)

    def test_stale_tab_cannot_clear_or_replace_a_newer_selection(self):
        first, second = str(self.first.public_id), str(self.second.public_id)
        self.assertEqual(self.promote(first).status_code, 200)
        self.assertEqual(self.promote(second, expected=first).status_code, 200)
        for target, expected in ((None, first), (first, first), (first, None), (None, str(self.imageless.public_id))):
            with self.subTest(target=target, expected=expected):
                conflict = self.promote(target, expected=expected)
                self.assertEqual(conflict.status_code, 409)
                self.assertIn("Refresh", conflict.json()["detail"])
        self.assertEqual(self.voice.entries.get(is_featured=True), self.second)
        self.assertEqual(self.promote(None, expected=second).status_code, 200)
        self.assertEqual(self.promote(first, expected=second).status_code, 409)
        self.assertFalse(self.voice.entries.filter(is_featured=True).exists())

    def test_promoting_an_edited_target_requires_reviewing_its_new_revision(self):
        first = str(self.first.public_id)
        self.assertEqual(self.promote(first).status_code, 200)
        ContentEntry.objects.filter(pk=self.second.pk).update(title="New title")
        conflict = self.promote(str(self.second.public_id), expected=first)
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(self.voice.entries.get(is_featured=True), self.first)
        self.second.refresh_from_db()
        self.assertEqual(self.promote(str(self.second.public_id), expected=first).status_code, 200)

    def test_missing_or_invalid_precondition_cannot_overwrite_a_feature(self):
        endpoint = "/api/v2/content/features/"
        data = {"page_id": str(self.voice.public_id), "item_id": str(self.first.public_id)}
        self.assertEqual(self.send("patch", endpoint, data).status_code, 400)
        data["expected_item_id"] = None
        self.assertEqual(self.send("patch", endpoint, data).status_code, 400)
        data["target_revision"] = ContentEntrySerializer(self.first).data["revision"]
        self.assertEqual(self.send("patch", endpoint, data).status_code, 200)
        self.assertEqual(self.send("patch", endpoint, {**data, "item_id": None}).status_code, 409)
        self.assertEqual(self.send("patch", endpoint, {**data, "item_id": str(self.second.public_id)}).status_code, 409)
        invalid = self.promote(None, expected="invalid")
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("expected_item_id", invalid.json()["fields"])
        self.assertEqual(self.voice.entries.get(is_featured=True), self.first)

    def test_missing_foreign_imageless_and_unsupported_selections_leave_previous_hero_unchanged(self):
        self.assertEqual(self.promote(str(self.first.public_id)).status_code, 200)
        for item_id, page, expected in (("00000000-0000-4000-8000-0000000f423f", self.voice, 404), (str(self.imageless.public_id), self.voice, 404),
                                         (str(self.imageless.public_id), self.stream, 400), (None, self.home, 400)):
            with self.subTest(item_id=item_id, page=page.kind):
                response = self.promote(item_id, page, expected=str(self.first.public_id) if page == self.voice else None)
                self.assertEqual(response.status_code, expected)
                self.assertIn("detail", response.json())
                self.assertEqual(list(self.voice.entries.filter(is_featured=True).values_list("pk", flat=True)), [self.first.pk])
        self.assertEqual(self.send("patch", "/api/v2/content/features/", {"page_id": str(self.voice.public_id)}).status_code, 400)
        self.assertEqual(self.send("patch", "/api/v2/content/features/", {"page_id": str(self.voice.public_id), "item_id": 0}).status_code, 400)

    def test_reordering_requires_the_featured_member_and_keeps_its_selection(self):
        self.promote(str(self.first.public_id))
        payload = {"page_id": str(self.voice.public_id), "collection": "content_entries", "section": None, "expected_ids": [str(self.first.public_id), str(self.second.public_id)], "ordered_ids": [str(self.second.public_id)]}
        self.assertEqual(self.send("patch", "/api/v2/collections/reorder/", payload).status_code, 400)
        self.assertEqual(self.send("patch", "/api/v2/collections/reorder/", {**payload, "ordered_ids": [str(self.second.public_id), str(self.first.public_id)]}).status_code, 200)
        self.first.refresh_from_db()
        self.assertTrue(self.first.is_featured)
        self.assertEqual(self.first.sort_order, 1)
        self.assertEqual(self.promote(None, expected=str(self.first.public_id)).status_code, 200)
        self.assertEqual(list(self.voice.entries.values_list("pk", flat=True)), [self.second.pk, self.first.pk])

    def test_delete_checks_both_the_content_revision_and_the_reviewed_feature_state(self):
        target = str(self.first.public_id)
        endpoint = f"/api/v2/content/entries/{target}/"
        self.headers["HTTP_IF_MATCH"] = '"{}"'.format(ContentEntrySerializer(self.first).data["revision"])
        self.assertEqual(self.send("delete", endpoint).status_code, 428)
        self.assertEqual(self.promote(target).status_code, 200)
        self.assertEqual(self.send("delete", endpoint + "?expected_featured=false").status_code, 412)
        self.assertEqual(self.voice.entries.get(is_featured=True), self.first)
        self.assertEqual(self.promote(None, expected=target).status_code, 200)
        self.assertEqual(self.send("delete", endpoint + "?expected_featured=true").status_code, 412)
        self.assertTrue(self.voice.entries.filter(pk=self.first.pk).exists())

    def test_editing_a_featured_record_changes_its_canonical_content_and_deleting_it_clears_selection(self):
        revision = ContentEntrySerializer(self.first).data["revision"]
        self.promote(str(self.first.public_id))
        endpoint = f"/api/v2/content/entries/{self.first.public_id}/"
        edited = self.send("patch", endpoint, {"revision": revision, "title": "Updated hero"})
        self.assertTrue(edited.json()["is_featured"])
        aggregate = self.client.get(f"/api/v2/pages/{self.voice.public_id}/").json()
        self.assertEqual(next(row for row in aggregate["roles"] if row["id"] == aggregate["feature"]["item_id"])["title"], "Updated hero")
        self.headers["HTTP_IF_MATCH"] = '"{}"'.format(edited.json()["revision"])
        self.assertEqual(self.send("delete", endpoint + "?expected_featured=true").status_code, 204)
        aggregate = self.client.get(f"/api/v2/pages/{self.voice.public_id}/").json()
        self.assertIsNone(aggregate["feature"]["item_id"])
        self.assertEqual([row["id"] for row in aggregate["roles"]], [str(self.second.public_id)])

    def test_featured_stream_cannot_lose_its_image_until_demoted(self):
        ContentEntry.objects.filter(pk=self.imageless.pk).update(asset=self.asset, alt_text="Stream artwork")
        self.imageless.refresh_from_db()
        removal = {"revision": ContentEntrySerializer(self.imageless).data["revision"], "image": None}
        self.assertEqual(self.promote(str(self.imageless.public_id), self.stream).status_code, 200)
        endpoint = f"/api/v2/content/entries/{self.imageless.public_id}/"
        response = self.send("patch", endpoint, removal)
        self.assertEqual(response.status_code, 400)
        self.assertIn("image", response.json()["fields"])
        self.assertEqual(self.promote(None, self.stream, expected=str(self.imageless.public_id)).status_code, 200)
        self.assertEqual(self.send("patch", endpoint, removal).status_code, 200)

    def test_failed_promotion_rolls_back_its_prior_demotion(self):
        self.promote(str(self.first.public_id))
        with patch.object(ContentEntry, "save", side_effect=RuntimeError("Promotion interrupted")):
            with self.assertRaisesMessage(RuntimeError, "Promotion interrupted"):
                self.promote(str(self.second.public_id), expected=str(self.first.public_id))
        self.assertEqual(list(self.voice.entries.filter(is_featured=True).values_list("pk", flat=True)), [self.first.pk])

    def test_database_constraint_prevents_uncoordinated_imageless_promotion(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            ContentEntry.objects.filter(pk=self.imageless.pk).update(is_featured=True)

    def test_promotion_requires_authentication(self):
        response = self.client.patch("/api/v2/content/features/", {"page_id": str(self.voice.public_id), "item_id": str(self.first.public_id)}, content_type="application/json")
        self.assertEqual(response.status_code, 403)
