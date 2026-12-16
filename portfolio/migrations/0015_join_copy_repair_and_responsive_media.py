"""Allow deployments that already applied either branch of the migration graph."""
from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("portfolio", "0014_reconcile_seed_copy"),
        ("portfolio", "0014_responsive_media"),
    ]
    operations = []
