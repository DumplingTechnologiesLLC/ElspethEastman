"""Install the omitted-insert defaults on databases migrated before the fix to 0009."""

from copy import copy

from django.db import migrations, models


def repair_defaults(apps, schema_editor):
    connection = schema_editor.connection
    for name in ("Contact", "Experience", "FooterStat", "Affiliations", "Project", "Skills"):
        model = apps.get_model("core", name)
        field = model._meta.get_field("public_id")
        with connection.cursor() as cursor:
            columns = connection.introspection.get_table_description(cursor, model._meta.db_table)
        column = next(column for column in columns if column.name == field.column)
        if column.default is None:
            previous_field = copy(field)
            previous_field.db_default = models.NOT_PROVIDED
            schema_editor.alter_field(model, previous_field, field)


class Migration(migrations.Migration):
    dependencies = [("core", "0009_public_identifiers")]
    # The amended 0009 expects these defaults, including when reversing 0010.
    operations = [migrations.RunPython(repair_defaults, migrations.RunPython.noop)]
