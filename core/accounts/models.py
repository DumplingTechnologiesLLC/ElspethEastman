from django.db import models


class LoginThrottleLock(models.Model):
    """A bounded set of rows for serializing overlapping login attempts."""

    id = models.SmallIntegerField(primary_key=True)
    last_attempt_at = models.DateTimeField()


class LoginAttempt(models.Model):
    """A failed or in-progress login, retained for the throttling window."""

    client_key = models.CharField(max_length=64)
    account_key = models.CharField(max_length=64)
    attempted_at = models.DateTimeField(db_index=True)

    class Meta:
        indexes = [
            models.Index(fields=["client_key", "attempted_at"]),
            models.Index(fields=["account_key", "attempted_at"]),
        ]
