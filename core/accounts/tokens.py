"""Validate and issue the API's session tokens."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.db.models.functions import Greatest, Now
from django.utils import timezone
from rest_framework.authtoken.models import Token


SESSION_IDLE_LIMIT = timedelta(days=1)


def is_session_valid(key, *, refresh=False):
    if key is None:
        return False
    now = timezone.now()
    cutoff = now - SESSION_IDLE_LIMIT
    tokens = Token.objects.filter(pk=key)
    valid = tokens.filter(user__is_active=True, created__gt=cutoff)
    if refresh:
        # Update only a token that still exists and is valid. An instance save
        # could recreate a token revoked by a concurrent logout.
        if valid.update(created=Greatest("created", now)):
            return True
    elif valid.exists():
        return True
    tokens.filter(Q(created__lte=cutoff) | Q(user__is_active=False)).delete()
    return False


@transaction.atomic
def issue_session(user, attempt):
    # Updating the active user serializes token rotation for the account, even
    # when there is no token row to lock, and rechecks deactivation after login.
    if not get_user_model().objects.filter(pk=user.pk, is_active=True).update(last_login=Now()):
        Token.objects.filter(user=user, user__is_active=False).delete()
        return None
    Token.objects.filter(user=user, created__lte=timezone.now() - SESSION_IDLE_LIMIT).delete()
    token, _ = Token.objects.get_or_create(user=user)
    attempt.delete()
    return token
