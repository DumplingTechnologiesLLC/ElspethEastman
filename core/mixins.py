from django.http import JsonResponse
from rest_framework import status
from rest_framework.authtoken.models import Token

from core.accounts.tokens import is_session_valid


def retrieve_token(token):
    if token is None:
        return None
    parts = token.split()
    if len(parts) != 2 or parts[0].lower() != "token":
        return None
    return parts[1]


def retrieve_request_token(request):
    return retrieve_token(request.headers.get('Authorization', None))


def retrieve_request_db_token(request):
    request_token = retrieve_request_token(request)
    return Token.objects.filter(key=request_token).first()


def validate_request_session(request, *, refresh=False):
    return is_session_valid(retrieve_request_token(request), refresh=refresh)


class ProtectCUDWithTokenMixin:
    lookup_field = "public_id"
    lookup_url_kwarg = "pk"
    lookup_value_regex = r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"

    def dispatch(self, request, *args, **kwargs):
        if request.method != 'GET' and not validate_request_session(request):
            return JsonResponse({"detail": "Forbidden"}, status=status.HTTP_403_FORBIDDEN)
        return super().dispatch(request, *args, **kwargs)
