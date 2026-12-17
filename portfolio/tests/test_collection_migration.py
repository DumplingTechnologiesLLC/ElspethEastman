from unittest import skipUnless

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase


@skipUnless(connection.vendor == "postgresql", "Exercise PostgreSQL's deferred foreign keys.")
class CollectionMigrationTests(TransactionTestCase):
    def migrate(self, name):
        executor = MigrationExecutor(connection)
        targets = [("portfolio", name)]
        executor.migrate(targets)
        return executor.loader.project_state(targets).apps

    def test_populated_collections_upgrade_and_roll_back_with_their_public_ids(self):
        before = "0010_collection_public_identifiers"
        after = "0011_generic_entry_collections"
        latest = MigrationExecutor(connection).loader.graph.leaf_nodes()
        try:
            apps = self.migrate(before)
            Page = apps.get_model("portfolio", "Page")
            stream, _ = Page.objects.get_or_create(kind="streaming", defaults={"slug": "streaming", "title": "Streaming"})
            bio, _ = Page.objects.get_or_create(kind="bio", defaults={"slug": "bio", "title": "Bio"})
            clip = apps.get_model("portfolio", "StreamClip").objects.create(
                page=stream, title="Clip", eyebrow="Game", category="Highlights", sort_order=2,
                action_label="Play", action_url="https://example.invalid/clip",
            )
            card = apps.get_model("portfolio", "CurrentItem").objects.create(
                page=bio, title="Cello", eyebrow="Music", description="Practice", sort_order=4,
                link_label="Listen", link_url="https://example.invalid/listen",
            )

            entries = self.migrate(after).get_model("portfolio", "ContentEntry").objects
            self.assertTrue(entries.filter(public_id=clip.public_id, page_id=stream.pk, collection="stream_clips",
                                           action_url=clip.action_url, sort_order=2).exists())
            self.assertTrue(entries.filter(public_id=card.public_id, page_id=bio.pk, collection="current_items",
                                           action_url=card.link_url, sort_order=4).exists())

            restored = self.migrate(before)
            for name, original in (("StreamClip", clip), ("CurrentItem", card)):
                values = {field.attname: getattr(original, field.attname) for field in original._meta.fields if not field.primary_key}
                self.assertTrue(restored.get_model("portfolio", name).objects.filter(**values).exists())
        finally:
            MigrationExecutor(connection).migrate(latest)
