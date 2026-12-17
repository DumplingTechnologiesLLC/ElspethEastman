from django.conf import settings
from django.db import models


class CreationReceipt(models.Model):
    """Remember the created resource without keeping a second copy of its content."""

    editor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    key = models.UUIDField()
    fingerprint = models.CharField(max_length=64)
    record_id = models.UUIDField(null=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("editor", "key"), name="portfolio_editor_creation_key"),
        ]
