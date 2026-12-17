"""Exercise writes that omit public_id, as the previous application does."""

from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch
from uuid import RFC_4122

from django.db import IntegrityError, connection, connections, migrations, models, transaction
from django.db.backends.sqlite3.base import DatabaseWrapper
from django.db.migrations.executor import MigrationExecutor
from django.db.utils import ConnectionHandler
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone


BEFORE_PUBLIC_IDS = [("core", "0008_project_uuid")]
WITH_PUBLIC_IDS = [("core", "0009_public_identifiers")]
WITH_REPAIR = [("core", "0010_repair_public_id_defaults")]


class LegacyWrites:
    def assert_legacy_writes_get_distinct_public_ids(self, database, legacy, upgraded):
        legacy_fields = {
            "Contact": {"name": "Visitor", "email": "visitor@example.invalid", "message": "Hello", "date_created": timezone.now()},
            "Experience": {"credit": "Example", "category": "Voice Credits"},
            "FooterStat": {"value": "10", "label": "Example", "percent": 10},
            "Affiliations": {"affiliation": "Example"},
            "Project": {"title": "Example", "src": "video"},
            "Skills": {"game_development": "Games", "streaming": "Streams", "voice_acting": "Voice"},
        }
        ids = set()
        for name, values in legacy_fields.items():
            with self.subTest(model=name):
                legacy_model = legacy.get_model("core", name)
                upgraded_rows = upgraded.get_model("core", name).objects.using(database.alias)
                for _ in range(2):
                    legacy_row = legacy_model.objects.using(database.alias).create(**values)
                    public_id = upgraded_rows.get(pk=legacy_row.pk).public_id
                    self.assertEqual(public_id.variant, RFC_4122)
                    self.assertEqual(public_id.version, 4)
                    self.assertNotIn(public_id, ids)
                    ids.add(public_id)
                with self.assertRaises(IntegrityError), transaction.atomic(using=database.alias):
                    upgraded_rows.create(public_id=public_id, **values)


class LegacyWriteTests(LegacyWrites, TestCase):
    def test_migrated_tables_accept_legacy_inserts(self):
        loader = MigrationExecutor(connection).loader
        legacy = loader.project_state(BEFORE_PUBLIC_IDS).apps
        upgraded = loader.project_state(WITH_REPAIR).apps
        self.assert_legacy_writes_get_distinct_public_ids(connection, legacy, upgraded)


class LegacyWriteMigrationTests(LegacyWrites, SimpleTestCase):
    def test_defaults_are_present_as_soon_as_columns_become_required(self):
        self.check_migration_with_legacy_writes(already_migrated=False)

    def test_repair_preserves_data_from_original_public_id_migration(self):
        self.check_migration_with_legacy_writes(already_migrated=True)

    def check_migration_with_legacy_writes(self, *, already_migrated):
        with TemporaryDirectory(prefix="elspeth-legacy-writes-") as directory:
            alias = "legacy-writes"
            config = ConnectionHandler({"default": {
                "ENGINE": "django.db.backends.sqlite3",
                "NAME": str(Path(directory) / "upgrade.sqlite3"),
            }}).settings["default"]
            database = DatabaseWrapper(config, alias=alias)
            connections[alias] = database
            try:
                with override_settings(DATABASE_ROUTERS=[SimpleNamespace(
                    db_for_read=lambda *args, **kwargs: alias,
                    db_for_write=lambda *args, **kwargs: alias,
                )]):
                    self.migrate_and_check_legacy_writes(database, already_migrated=already_migrated)
            finally:
                database.close()
                del connections[alias]

    def migrate_and_check_legacy_writes(self, database, *, already_migrated):
        executor = MigrationExecutor(database)
        executor.migrate(BEFORE_PUBLIC_IDS)
        legacy = executor.loader.project_state(BEFORE_PUBLIC_IDS).apps
        old_contacts = legacy.get_model("core", "Contact").objects.using(database.alias)
        previous = old_contacts.create(
            name="Preserved", email="visitor@example.invalid", message="Hello", date_created=timezone.now(),
        )
        if already_migrated:
            public_ids = import_module("core.migrations.0009_public_identifiers").Migration
            original_operations = [
                migrations.AlterField(operation.model_name, operation.name,
                                      models.UUIDField(default=operation.field.default, unique=True, editable=False))
                if isinstance(operation, migrations.AlterField) else operation
                for operation in public_ids.operations
            ]
            with patch.object(public_ids, "operations", original_operations):
                MigrationExecutor(database).migrate(WITH_PUBLIC_IDS)
        else:
            MigrationExecutor(database).migrate(WITH_PUBLIC_IDS)

        executor = MigrationExecutor(database)
        at_0009 = executor.loader.project_state(WITH_PUBLIC_IDS).apps
        previous_public_id = at_0009.get_model("core", "Contact").objects.using(database.alias).get(pk=previous.pk).public_id
        if already_migrated:
            with self.assertRaises(IntegrityError), transaction.atomic(using=database.alias):
                old_contacts.create(name="No default", email=previous.email, message="Hello", date_created=timezone.now())
        else:
            self.assert_legacy_writes_get_distinct_public_ids(database, legacy, at_0009)

        executor.migrate(WITH_REPAIR)
        repaired = executor.loader.project_state(WITH_REPAIR).apps
        preserved = repaired.get_model("core", "Contact").objects.using(database.alias).get(pk=previous.pk)
        self.assertEqual(preserved.public_id, previous_public_id)
        self.assertEqual(preserved.message, previous.message)
        self.assert_legacy_writes_get_distinct_public_ids(database, legacy, repaired)
