"""Every CMS edit and deletion must reject missing and stale snapshots."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import resolve
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from portfolio.models import Appearance, BioChapter, ContentEntry, Page, TriviaItem
from portfolio.urls import urlpatterns


class WritePreconditionTests(TestCase):
    def setUp(self):
        token = Token.objects.create(user=get_user_model().objects.create_user("editor"))
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")
        self.pages = {page.kind: page for page in Page.objects.all()}
        bio = self.pages["bio"]
        TriviaItem.objects.create(page=bio, label="Instrument", value="Cello")
        BioChapter.objects.create(page=bio, heading="Start", eyebrow="Early life", body="Story")
        ContentEntry.objects.create(page=bio, collection="current_items", title="Work", eyebrow="Music", description="Notes")
        ContentEntry.objects.create(page=self.pages["streaming"], collection="stream_clips", title="Clip", eyebrow="Game",
                                    category="Highlights", action_label="Watch", action_url="https://example.invalid/watch")
        Appearance.objects.create(page=self.pages["press"], title="Panel", format="Live", year="2026")

    def read_pages(self):
        return {kind: self.client.get(f"/api/v2/pages/{page.public_id}/").json() for kind, page in self.pages.items()}

    def test_every_edit_and_delete_route_rejects_blind_and_stale_writes(self):
        before = self.read_pages()
        covered = set()

        def patch(path, body, field="revision", stale="0" * 64):
            url = f"/api/v2/{path}/"
            covered.add(("patch", resolve(url).url_name))
            with self.subTest(method="patch", path=path, field=field):
                missing = self.client.patch(url, body, format="json")
                self.assertEqual(missing.status_code, 400, missing.content)
                self.assertIn(field, missing.json()["fields"])
                response = self.client.patch(url, {**body, field: stale}, format="json")
                self.assertEqual(response.status_code, 409, response.content)

        def delete(path):
            url = f"/api/v2/{path}"
            covered.add(("delete", resolve(url.split("?")[0]).url_name))
            with self.subTest(method="delete", path=path):
                self.assertEqual(self.client.delete(url).status_code, 428)
                self.assertEqual(self.client.delete(url, HTTP_IF_MATCH='"stale"').status_code, 412)

        for route, kind, collection, field in (
            ("pages/eyebrows", "home", "eyebrows", "label"),
            ("pages/trivia", "bio", "trivia", "value"),
            ("content/entries", "voiceover", "roles", "title"),
            ("music/releases", "music", "releases", "title"),
            ("streaming/clips", "streaming", "clips", "title"),
            ("press/appearances", "press", "appearances", "title"),
            ("bio/chapters", "bio", "chapters", "heading"),
            ("bio/current", "bio", "current_items", "title"),
        ):
            row = before[kind][collection][0]
            path = f"{route}/{row['id']}"
            patch(path, {field: "New value"})
            delete(path + ("/?expected_featured=false" if "is_featured" in row else "/"))

        home = before["home"]
        home_id = home["page"]["id"]
        key = home["copy"][0]["key"]
        patch("pages/copy", {"page_id": home_id, "key": key, "value": "New text"})
        delete(f"pages/copy/?page_id={home_id}&key={key}")
        image = {"asset_id": home["images"][0]["image"]["asset"]["id"], "alt_text": "Portrait", "caption": ""}
        patch("pages/images", {"page_id": home_id, "key": "hero", "image": image})
        patch("music/features", {"page_id": before["music"]["page"]["id"], "title": "Music", "eyebrow": "New",
                                 "description": "Practice", "image": image, "facts": [],
                                 "action": {"label": "Play", "url": "https://example.invalid/play"}})

        voice = before["voiceover"]
        page_id = voice["page"]["id"]
        patch(f"pages/{page_id}", {"slug": "new-route"}, "expected_slug", "old-route")
        patch("content/features", {"page_id": page_id, "item_id": None}, "expected_item_id", voice["roles"][0]["id"])
        ids = [row["id"] for row in voice["roles"]]
        patch("collections/reorder", {"page_id": page_id, "collection": "content_entries",
                                      "section": None, "ordered_ids": ids}, "expected_ids", ids[::-1])

        self.assertEqual(self.read_pages(), before)
        self.assertEqual(covered, {
            (method, pattern.name) for pattern in urlpatterns for method in ("patch", "put", "delete")
            if hasattr(pattern.callback.cls, method)
        })
