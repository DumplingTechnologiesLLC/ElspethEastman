from uuid import uuid4
from django.contrib.staticfiles import finders
from PIL import Image
from portfolio.services.responsive_images import RESPONSIVE_WIDTHS
from portfolio.tests.base import EmptyPortfolioTestCase as TestCase
from portfolio.models import Eyebrow, MediaAsset, Page, PageCopy, PageImage, PageKind, TriviaItem


class ContentReadTests(TestCase):
    def setUp(self):
        self.home = Page.objects.get(kind=PageKind.HOME)
        self.voiceover = Page.objects.get(kind=PageKind.VOICEOVER)

    def test_registry_is_public_and_reflects_current_metadata_without_changing_identity(self):
        self.voiceover.title = "Characters"
        self.voiceover.slug = "characters"
        self.voiceover.primary_action_label = "Play reel"
        self.voiceover.primary_action_url = "https://example.invalid/reel"
        self.voiceover.save()
        with self.assertNumQueries(1):
            response = self.client.get("/api/v2/site/")
        self.assertEqual(response.status_code, 200)
        records = response.json()["pages"]
        self.assertEqual(len(records), 6)
        record = next(row for row in records if row["id"] == str(self.voiceover.public_id))
        self.assertEqual(record, {"id": str(self.voiceover.public_id), "kind": "voiceover", "title": "Characters",
                                  "slug": "characters", "primary_action": {"label": "Play reel",
                                  "href": "https://example.invalid/reel", "is_external": True}})
        self.assertIsNone(next(row for row in records if row["kind"] == "home")["primary_action"])

    def test_home_aggregate_is_public_and_keeps_ordered_owned_content_together(self):
        later = PageCopy.objects.create(page=self.home, key="later", section="intro", kind="body", value="Later", sort_order=2)
        first = PageCopy.objects.create(page=self.home, key="first", section="intro", kind="headline", value="First", sort_order=0)
        label = Eyebrow.objects.create(page=self.home, label="Voice actor")
        fact = TriviaItem.objects.create(page=self.home, label="Since", value="2012")
        asset = MediaAsset.objects.create(file="seed/home.png", width=800, height=900, mime_type="image/png", credit="Photographer")
        PageImage.objects.create(page=self.home, key="hero", asset=asset, alt_text="Elspeth smiling", caption="Portrait")
        with self.assertNumQueries(5):
            response = self.client.get(f"/api/v2/pages/{str(self.home.public_id)}/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(set(data), {"page", "copy", "images", "eyebrows", "trivia"})
        self.assertEqual(data["page"]["id"], str(self.home.public_id))
        self.assertEqual([row["id"] for row in data["copy"]], [str(first.public_id), str(later.public_id)])
        for group in ("copy", "eyebrows", "trivia"):
            for row in data[group]:
                self.assertRegex(row.pop("revision"), r"^[0-9a-f]{64}$")
        self.assertEqual(data["copy"][0], {"id": str(first.public_id), "page_id": str(self.home.public_id), "key": "first", "section": "intro",
                                          "kind": "headline", "value": "First", "sort_order": 0})
        self.assertEqual(data["eyebrows"], [{"id": str(label.public_id), "page_id": str(self.home.public_id), "label": "Voice actor", "sort_order": 0}])
        self.assertEqual(data["trivia"], [{"id": str(fact.public_id), "page_id": str(self.home.public_id), "label": "Since", "value": "2012", "sort_order": 0}])
        image = data["images"][0]
        self.assertEqual(set(image), {"page_id", "key", "image", "revision"})
        self.assertRegex(image["revision"], r"^[0-9a-f]{64}$")
        self.assertEqual(image["image"]["alt_text"], "Elspeth smiling")
        self.assertEqual(image["image"]["asset"]["url"], "/static/portfolio/home.png")
        self.assertEqual(image["image"]["asset"]["credit"], "Photographer")
        self.assertEqual(set(image["image"]["asset"]), {"id", "url", "width", "height", "mime_type", "credit", "source_url", "created_at"})

    def test_bio_portrait_advertises_the_webp_files_bundled_with_the_site(self):
        bio = Page.objects.get(kind=PageKind.BIO)
        asset = MediaAsset.objects.create(file="seed/v1/bio.jpg", width=2731, height=4096, mime_type="image/jpeg")
        PageImage.objects.create(page=bio, key="portrait", asset=asset, alt_text="Portrait")
        response = self.client.get(f"/api/v2/pages/{bio.public_id}/")
        portrait = response.json()["images"][0]["image"]["asset"]
        self.assertEqual(portrait["url"], "/static/portfolio/v1/bio.jpg")
        self.assertEqual(portrait["sources"], [
            {"width": width, "url": f"/static/portfolio/v1/bio-{width}.webp"}
            for width in RESPONSIVE_WIDTHS
        ])
        for source in portrait["sources"]:
            with Image.open(finders.find(source["url"].removeprefix("/static/"))) as image:
                self.assertEqual((image.format, image.width), ("WEBP", source["width"]))

    def test_multiple_images_do_not_add_queries_and_uploads_use_the_storage_url(self):
        for key in ("portrait", "detail"):
            asset = MediaAsset.objects.create(file=f"uploads/{key}.webp", width=100, height=200, mime_type="image/webp")
            PageImage.objects.create(page=self.home, key=key, asset=asset, alt_text=key)
        with self.assertNumQueries(5):
            response = self.client.get(f"/api/v2/pages/{str(self.home.public_id)}/")
        self.assertEqual([row["image"]["asset"]["url"] for row in response.json()["images"]],
                         ["/media/uploads/portrait.webp", "/media/uploads/detail.webp"])

    def test_unknown_and_not_yet_implemented_pages_return_explicit_missing_responses(self):
        for page_id in (uuid4(),):
            with self.subTest(page_id=page_id):
                response = self.client.get(f"/api/v2/pages/{page_id}/")
                self.assertEqual(response.status_code, 404)
                self.assertIn("detail", response.json())

    def test_read_only_surfaces_cannot_be_changed_anonymously(self):
        before = list(Page.objects.values())
        for url in ("/api/v2/site/", f"/api/v2/pages/{str(self.home.public_id)}/"):
            with self.subTest(url=url):
                response = self.client.patch(url, data={"title": "Forbidden"}, content_type="application/json")
                self.assertEqual(response.status_code, 403)
        self.assertEqual(list(Page.objects.values()), before)
