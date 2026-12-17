import logging

from django.contrib.auth import get_user_model
from django.db import DatabaseError
from rest_framework import serializers, status
from rest_framework.authtoken.serializers import AuthTokenSerializer
from rest_framework.authtoken.views import ObtainAuthToken
from rest_framework.exceptions import Throttled, ValidationError
from rest_framework.response import Response

from core.accounts.login_throttle import reserve_login_attempt
from core.accounts.tokens import issue_session


logger = logging.getLogger(__name__)


class LoginSerializer(AuthTokenSerializer):
    username = serializers.CharField(
        max_length=get_user_model()._meta.get_field(get_user_model().USERNAME_FIELD).max_length,
        write_only=True,
    )

    def validate(self, attrs):
        attempt, retry_after = reserve_login_attempt(self.context["request"], attrs["username"])
        if retry_after is not None:
            raise Throttled(wait=retry_after, detail="Please wait before trying to sign in again.")
        credentials = super().validate(attrs)
        credentials["attempt"] = attempt
        return credentials


class LoginView(ObtainAuthToken):
    serializer_class = LoginSerializer

    def post(self, request, *args, **kwargs):
        try:
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            credentials = serializer.validated_data
            token = issue_session(credentials["user"], credentials["attempt"])
        except DatabaseError:
            logger.exception("Could not complete a public login")
            return Response(
                {"detail": "Sign-in is temporarily unavailable. Please try again later."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        if token is None:
            raise ValidationError({"non_field_errors": ["Unable to log in with provided credentials."]})
        return Response({"token": token.key})


login_view = LoginView.as_view()
