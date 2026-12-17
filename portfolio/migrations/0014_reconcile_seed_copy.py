"""Repair recognizable defaults on sites that already ran the original 0006."""
from importlib import import_module

from django.db import migrations


seed = import_module("portfolio.migrations.0006_seed_renderer_defaults")


def reconcile_copy(apps, schema_editor):
    copies = apps.get_model("portfolio", "PageCopy").objects.using(schema_editor.connection.alias)
    for kind, section, defaults in seed.copy_sections():
        rows = copies.filter(page__kind=kind, section=section)
        if section == "intro" and kind in seed.LEGACY_SKILLS:
            # Match only the exact legacy paragraph in its original slot.
            _, original = seed.LEGACY_SKILLS[kind]
            rows.filter(key="intro-body", kind="body", sort_order=2, value=original).update(
                value=seed.INTRO[kind][2]
            )

        # The old migration appended whole blocks after pre-existing CMS rows.
        # A later addition to an initialized section must keep the original copy.
        keys = [key for key, *_ in defaults]
        candidates = list(rows.select_for_update().filter(key__in=keys).order_by("pk").values_list(
            "pk", "key", "kind", "value", "sort_order"
        ))
        if [row[1:] for row in candidates] != defaults:
            continue
        if rows.filter(pk__lt=candidates[0][0], key__startswith="copy-").exists():
            rows.filter(pk__in=[row[0] for row in candidates]).delete()


class Migration(migrations.Migration):
    dependencies = [("portfolio", "0013_creation_receipts")]
    operations = [migrations.RunPython(reconcile_copy, migrations.RunPython.noop)]
