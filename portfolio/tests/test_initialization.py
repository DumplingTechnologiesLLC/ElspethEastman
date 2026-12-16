from importlib import import_module
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from django.apps import apps
from django.contrib.staticfiles import finders
from django.db import connection
from django.test import TestCase
from PIL import Image

from core.models import Experience, Project, Skills
from portfolio.models import ContentEntry, Eyebrow, MediaAsset, MusicFeature, MusicRelease, Page, PageCopy, PageImage, PageKind
from portfolio.tests.base import EmptyPortfolioTestCase


seed = import_module("portfolio.migrations.0006_seed_renderer_defaults")
repair = import_module("portfolio.migrations.0014_reconcile_seed_copy")


class StartupContentTests(TestCase):
    def assert_bundled_images(self, asset, widths):
        self.assertEqual([item["width"] for item in asset["sources"]], widths)
        original = asset["url"].split("portfolio/")[-1]
        for item in asset["sources"]:
            native = item["width"] == asset["width"]
            file = original if native else f"{original.removesuffix('.jpg')}-{item['width']}.webp"
            name = f"portfolio/{file}"
            self.assertTrue(item["url"].endswith(name))
            with Image.open(finders.find(name)) as image:
                self.assertEqual(image.format, "JPEG" if native else "WEBP")
                self.assertEqual(image.width, item["width"])
                self.assertEqual(image.height, round(image.width * asset["height"] / asset["width"]))

    def test_home_and_music_sources_match_the_bundled_files(self):
        home = Page.objects.get(kind=PageKind.HOME)
        content = self.client.get(f"/api/v2/pages/{home.public_id}/").json()
        hero = next(slot for slot in content["images"] if slot["key"] == "hero")
        self.assert_bundled_images(hero["image"]["asset"], [480, 800, 1200, 1600, 2048])
        music = Page.objects.get(kind=PageKind.MUSIC)
        content = self.client.get(f"/api/v2/pages/{music.public_id}/").json()
        self.assert_bundled_images(content["feature"]["image"]["asset"], [480, 800, 1200, 1600, 2048])
        self.assertEqual(len(content["releases"]), 3)
        for release in content["releases"]:
            self.assert_bundled_images(release["artwork"]["asset"], [480, 700])

    def test_migrations_initialize_every_public_aggregate_without_upload_storage(self):
        for kind in seed.LEGACY_SKILLS:
            paragraph = PageCopy.objects.get(page__kind=kind, key="intro-body")
            self.assertEqual(paragraph.value, seed.INTRO[kind][2])
        self.assertEqual(Page.objects.count(), 6)
        for page in Page.objects.all():
            with self.subTest(kind=page.kind):
                response = self.client.get(f"/api/v2/pages/{page.public_id}/")
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response.json()["copy"])
        feature = MusicFeature.objects.get()
        self.assertEqual(feature.action_url, seed.YOUTUBE)
        self.assertEqual(feature.facts.count(), 0)
        self.assertFalse(Page.objects.exclude(primary_action_url=None).exists())


class SeedPreservationTests(EmptyPortfolioTestCase):
    def initialize(self):
        seed.seed_defaults(apps, SimpleNamespace(connection=connection))

    def add_copy(self, kind, section, treatment="body"):
        return PageCopy.objects.create(
            page=Page.objects.get(kind=kind), key=f"copy-{uuid4()}", section=section,
            kind=treatment, value="Client copy", sort_order=7,
        )

    def test_seed_only_populates_empty_sections_including_sections_with_custom_keys(self):
        existing = [
            self.add_copy("bio", "intro", "headline"),
            self.add_copy("bio", "intro"),
            self.add_copy("bio", "short_bio"),
            self.add_copy("press", "coverage", "section_label"),
        ]
        self.initialize()
        self.initialize()
        for row in existing:
            self.assertCountEqual(PageCopy.objects.filter(page=row.page, section=row.section),
                                  [item for item in existing if item.page == row.page and item.section == row.section])
        self.assertTrue(PageCopy.objects.filter(page__kind="press", section="appearances").exists())
        self.assertTrue(PageImage.objects.filter(page__kind="bio", key="portrait").exists())

    def test_legacy_fields_are_classified_independently_and_preserve_authored_whitespace(self):
        legacy = Skills.objects.get()
        legacy.voice_acting = "Updated voice paragraph.\nSecond line."
        legacy.streaming = " ".join(legacy.streaming.split())
        legacy.save()
        self.initialize()
        for kind in ("music", "streaming"):
            self.assertEqual(PageCopy.objects.get(page__kind=kind, key="intro-body").value, seed.INTRO[kind][2])
        self.assertEqual(PageCopy.objects.get(page__kind="voiceover", key="intro-body").value, legacy.voice_acting)

    def test_repair_only_removes_unmodified_defaults_appended_after_older_cms_content(self):
        sections = {("bio", "intro"), ("bio", "short_bio"), ("press", "coverage"), ("music", "intro")}
        originals = [self.add_copy(kind, section) for kind, section in sections]
        for kind, section, defaults in seed.copy_sections():
            if (kind, section) in sections:
                for key, treatment, value, order in defaults:
                    PageCopy.objects.create(page=Page.objects.get(kind=kind), section=section, key=key,
                                            kind=treatment, value=value, sort_order=order)
        PageCopy.objects.filter(page__kind="music", key="intro-body").update(value="Edited after migration")
        self.initialize()
        later = self.add_copy("home", "intro")
        old = PageCopy.objects.get(page__kind="streaming", key="intro-body")
        old.value = seed.LEGACY_SKILLS["streaming"][1]
        old.save()
        for _ in range(2):
            repair.reconcile_copy(apps, SimpleNamespace(connection=connection))
        for row in originals:
            if row.page.kind != "music":
                self.assertEqual(PageCopy.objects.get(page=row.page, section=row.section), row)
        self.assertEqual(PageCopy.objects.get(page__kind="music", key="intro-body").value, "Edited after migration")
        self.assertEqual(PageCopy.objects.filter(page__kind="music", section="intro").count(), 4)
        self.assertTrue(PageCopy.objects.filter(pk=later.pk).exists())
        self.assertTrue(PageCopy.objects.filter(page=later.page, key="intro-headline").exists())
        old.refresh_from_db()
        self.assertEqual(old.value, seed.INTRO["streaming"][2])

    def test_bundled_assets_exist_with_the_frozen_dimensions_and_approved_album_sources(self):
        Skills.objects.all().delete()
        self.initialize()
        for asset in MediaAsset.objects.all():
            with self.subTest(asset=asset.file.name):
                static_name = "portfolio/" + asset.file.name.removeprefix("seed/")
                file = Path(finders.find(static_name))
                self.assertGreater(file.stat().st_size, 0)
                with Image.open(file) as image:
                    self.assertEqual(image.size, (asset.width, asset.height))
                    self.assertEqual(Image.MIME[image.format], asset.mime_type)
        self.assertEqual(ContentEntry.objects.count(), 2)
        self.assertEqual(MusicRelease.objects.count(), 3)
        self.assertTrue(all(url.startswith("https://elspetheastman.bandcamp.com/album/")
                            for url in MusicRelease.objects.values_list("action_url", flat=True)))
        self.assertFalse(MusicRelease.objects.exclude(artwork_title="").exists())

    def test_repeated_initialization_preserves_edits_ids_order_and_collection_membership(self):
        self.initialize()
        home, music, voice = (Page.objects.get(kind=kind) for kind in (PageKind.HOME, PageKind.MUSIC, PageKind.VOICEOVER))
        PageCopy.objects.filter(page=home, key="intro-headline").update(value="Client headline")
        PageImage.objects.filter(page=home, key="hero").update(alt_text="Client alt text")
        MusicFeature.objects.filter(page=music).update(title="Client practice")
        Eyebrow.objects.filter(page=home).update(label="Client identity")
        ContentEntry.objects.filter(page=voice).delete()
        entry = ContentEntry.objects.create(page=voice, title="Client role", eyebrow="Studio", description="Client summary")
        release = MusicRelease.objects.first()
        MusicRelease.objects.exclude(pk=release.pk).delete()
        release.action_url = "https://example.invalid/client-album"
        release.sort_order = 7
        release.save()
        before = {name: list(apps.get_model("portfolio", name).objects.values()) for name in
                  ("Page", "PageCopy", "PageImage", "MusicFeature", "Eyebrow", "ContentEntry", "MusicRelease", "MediaAsset")}
        self.initialize()
        self.initialize()
        after = {name: list(apps.get_model("portfolio", name).objects.values()) for name in before}
        self.assertEqual(before, after)
        self.assertEqual(ContentEntry.objects.get().pk, entry.pk)

    def test_existing_authored_skill_copy_is_reused_without_deleting_legacy_data(self):
        Skills.objects.all().delete()
        legacy = Skills.objects.create(voice_acting="Client voice copy", game_development="", streaming="Client stream copy")
        credit = Experience.objects.create(category=Experience.VOICE_CREDITS, credit="Ambiguous historical credit", year=2014)
        project = Project.objects.create(title="Historical video", src="source-id")
        self.initialize()
        for kind, text in ((PageKind.VOICEOVER, legacy.voice_acting), (PageKind.STREAMING, legacy.streaming),
                           (PageKind.MUSIC, seed.INTRO["music"][2])):
            self.assertEqual(PageCopy.objects.get(page__kind=kind, key="intro-body").value, text)
        self.assertEqual(Experience.objects.get(pk=credit.pk).credit, credit.credit)
        self.assertEqual(Project.objects.get(pk=project.pk).src, project.src)
        self.assertEqual(Skills.objects.get(pk=legacy.pk).voice_acting, legacy.voice_acting)
