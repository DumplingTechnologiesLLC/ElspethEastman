from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import OperationalError, connections
from django.test import Client, SimpleTestCase, TestCase, TransactionTestCase, override_settings, skipUnlessDBFeature
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory

from core.accounts.models import LoginAttempt, LoginThrottleLock
from core.accounts.tokens import issue_session
from portfolio.api import ContentAPIView


LEGACY_LOGIN = "/api/session/login/"
V2_LOGIN = "/api/v2/session/login/"
LEGACY_SESSION = "/api/session/"
V2_SESSION = "/api/v2/session/"
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


class PortfolioWrite(ContentAPIView):
    def patch(self, request):
        return Response(status=204)


@override_settings(PASSWORD_HASHERS=PASSWORD_HASHERS)
class SessionLifecycleTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("editor", password="test-password")
        self.token = Token.objects.create(user=self.user)
        self.headers = {"HTTP_AUTHORIZATION": f"Token {self.token.key}"}

    def test_live_tokens_refresh_through_both_session_routes(self):
        now = datetime(2026, 12, 11, 12, tzinfo=UTC)
        for session in (LEGACY_SESSION, V2_SESSION):
            with self.subTest(session=session), patch("core.accounts.tokens.timezone.now", return_value=now):
                Token.objects.filter(pk=self.token.pk).update(created=now - timedelta(hours=23))
                response = self.client.get(session, **self.headers)
                data = response.json()
                if session == V2_SESSION:
                    self.assertRegex(data.pop("editorId"), r"^[0-9a-f]{64}$")
                self.assertEqual(data, {"isAuthenticated": True})
                self.assertIn("csrftoken", response.cookies)
                self.token.refresh_from_db()
                self.assertEqual(self.token.created, now)

    def test_logout_during_refresh_cannot_restore_the_token_or_identify_a_draft_owner(self):
        from core.mixins import validate_request_session

        def revoke_then_validate(request, **kwargs):
            self.token.delete()
            return validate_request_session(request, **kwargs)

        with patch("core.views.validate_request_session", side_effect=revoke_then_validate):
            response = self.client.post(V2_SESSION, **self.headers)
        self.assertEqual(response.json(), {"isAuthenticated": False})
        self.assertFalse(Token.objects.filter(user=self.user).exists())

    def test_tokens_at_the_idle_limit_are_rejected_and_revoked_on_either_session_route(self):
        now = datetime(2026, 12, 11, 12, tzinfo=UTC)
        for session in (LEGACY_SESSION, V2_SESSION):
            with self.subTest(session=session), patch("core.accounts.tokens.timezone.now", return_value=now):
                token = Token.objects.get_or_create(user=self.user)[0]
                Token.objects.filter(pk=token.pk).update(created=now - timedelta(days=1))
                response = self.client.get(session, HTTP_AUTHORIZATION=f"Token {token.key}")
                self.assertEqual(response.json(), {"isAuthenticated": False})
                self.assertFalse(Token.objects.filter(pk=token.pk).exists())

    def test_disabled_users_cannot_validate_or_make_legacy_or_portfolio_writes(self):
        get_user_model().objects.filter(pk=self.user.pk).update(is_active=False)
        for session in (LEGACY_SESSION, V2_SESSION):
            token = Token.objects.get_or_create(user=self.user)[0]
            response = self.client.get(session, HTTP_AUTHORIZATION=f"Token {token.key}")
            self.assertEqual(response.json(), {"isAuthenticated": False})
            self.assertFalse(Token.objects.filter(pk=token.pk).exists())

        legacy_token = Token.objects.create(user=self.user)
        legacy_write = self.client.patch(
            "/api/skills/", {}, content_type="application/json", HTTP_AUTHORIZATION=f"Token {legacy_token.key}",
        )
        self.assertEqual(legacy_write.status_code, 403)
        self.assertFalse(Token.objects.filter(pk=legacy_token.pk).exists())

        v2_token = Token.objects.create(user=self.user)
        v2_request = APIRequestFactory().patch("/api/v2/pages/", HTTP_AUTHORIZATION=f"Token {v2_token.key}")
        self.assertEqual(PortfolioWrite.as_view()(v2_request).status_code, 403)
        self.assertFalse(Token.objects.filter(pk=v2_token.pk).exists())

        self.assertEqual(self.client.post(V2_LOGIN, {"username": "editor", "password": "test-password"}).status_code, 400)
        self.assertFalse(Token.objects.filter(user=self.user).exists())

    def test_expired_portfolio_writes_are_rejected_and_live_tokens_still_work(self):
        current = PortfolioWrite.as_view()(APIRequestFactory().patch("/api/v2/pages/", **self.headers))
        self.assertEqual(current.status_code, 204)
        Token.objects.filter(pk=self.token.pk).update(created=timezone.now() - timedelta(days=2))
        expired = PortfolioWrite.as_view()(APIRequestFactory().patch("/api/v2/pages/", **self.headers))
        self.assertEqual(expired.status_code, 403)
        self.assertFalse(Token.objects.filter(pk=self.token.pk).exists())

    def test_a_plain_login_replaces_an_expired_token_before_the_old_token_is_checked(self):
        Token.objects.filter(pk=self.token.pk).update(created=timezone.now() - timedelta(days=2))
        response = self.client.post(V2_LOGIN, {"username": "editor", "password": "test-password"})
        self.assertEqual(response.status_code, 200)
        fresh = response.json()["token"]
        self.assertNotEqual(fresh, self.token.key)
        self.assertFalse(self.client.get(LEGACY_SESSION, **self.headers).json()["isAuthenticated"])
        self.assertTrue(self.client.get(V2_SESSION, HTTP_AUTHORIZATION=f"Token {fresh}").json()["isAuthenticated"])
        self.assertEqual(list(Token.objects.filter(user=self.user).values_list("key", flat=True)), [fresh])

    def test_alternate_authorization_schemes_and_malformed_tokens_do_not_refresh_the_session(self):
        for value in (f"Basic {self.token.key}", f"Token {self.token.key} extra", "Token", "Token missing"):
            with self.subTest(value=value):
                self.assertFalse(self.client.get(LEGACY_SESSION, HTTP_AUTHORIZATION=value).json()["isAuthenticated"])
        original_created = self.token.created
        self.token.refresh_from_db()
        self.assertEqual(self.token.created, original_created)

    def test_login_rechecks_account_status_after_the_password_is_verified(self):
        def disable_then_issue(user, attempt):
            get_user_model().objects.filter(pk=user.pk).update(is_active=False)
            return issue_session(user, attempt)

        with patch("core.accounts.views.issue_session", side_effect=disable_then_issue):
            response = self.client.post(LEGACY_LOGIN, {"username": "editor", "password": "test-password"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("non_field_errors", response.json())
        self.assertFalse(Token.objects.filter(user=self.user).exists())


@override_settings(PASSWORD_HASHERS=PASSWORD_HASHERS, HEROKU=False)
class LoginThrottleTests(TestCase):
    def login(self, username, *, password="wrong", path=LEGACY_LOGIN, address="203.0.113.1", **headers):
        return self.client.post(path, {"username": username, "password": password}, REMOTE_ADDR=address, **headers)

    @override_settings(LOGIN_ATTEMPTS_PER_CLIENT=2)
    def test_both_routes_share_the_client_budget_before_password_verification(self):
        start = datetime(2026, 12, 11, 23, 58, tzinfo=UTC)
        with patch("core.accounts.login_throttle.timezone.now", return_value=start) as clock:
            self.assertEqual(self.login("one", HTTP_X_FORWARDED_FOR="192.0.2.1").status_code, 400)
            self.assertEqual(self.login("two", path=V2_LOGIN, HTTP_X_FORWARDED_FOR="192.0.2.2").status_code, 400)
            clock.return_value = start + timedelta(seconds=899, milliseconds=100)
            with patch("rest_framework.authtoken.serializers.authenticate") as authenticate:
                limited = self.login("three", path=V2_LOGIN, HTTP_X_FORWARDED_FOR="192.0.2.3")
                authenticate.assert_not_called()
            self.assertEqual(limited.status_code, 429)
            self.assertEqual(limited["Retry-After"], "1")
            self.assertEqual(LoginAttempt.objects.count(), 2)
            clock.return_value = start + timedelta(minutes=15)
            self.assertEqual(self.login("three").status_code, 400)
            self.assertEqual(LoginAttempt.objects.count(), 1)

    @override_settings(LOGIN_ATTEMPTS_PER_ACCOUNT=1)
    def test_account_budget_applies_across_clients_without_limiting_unrelated_accounts(self):
        get_user_model().objects.create_user("unrelated", password="right")
        self.assertEqual(self.login("Editor").status_code, 400)
        with patch("rest_framework.authtoken.serializers.authenticate") as authenticate:
            limited = self.login("ｅｄｉｔｏｒ", address="203.0.113.2", path=V2_LOGIN)
            authenticate.assert_not_called()
        self.assertEqual(limited.status_code, 429)
        self.assertGreater(int(limited["Retry-After"]), 0)
        self.assertEqual(self.login("unrelated", address="203.0.113.2", password="right", path=V2_LOGIN).status_code, 200)

    @override_settings(LOGIN_ATTEMPTS_PER_CLIENT=1, LOGIN_ATTEMPTS_PER_ACCOUNT=1)
    def test_successful_logins_do_not_deplete_either_failure_budget(self):
        get_user_model().objects.create_user("editor", password="right")
        self.assertEqual(self.login("editor", password="right").status_code, 200)
        self.assertEqual(self.login("editor", password="right", path=V2_LOGIN).status_code, 200)
        self.assertEqual(LoginAttempt.objects.count(), 0)
        self.assertEqual(self.login("editor").status_code, 400)
        self.assertEqual(self.login("editor", path=V2_LOGIN).status_code, 429)

    @override_settings(HEROKU=True, LOGIN_ATTEMPTS_PER_CLIENT=1)
    def test_heroku_clusters_peer_addresses_without_trusting_forwarded_prefixes(self):
        for username, forwarding, expected in (
            ("one", {"HTTP_X_FORWARDED_FOR": "invalid, 2001:db8:a::1"}, 400),
            ("two", {"HTTP_X_FORWARDED_FOR": "192.0.2.1, 2001:db8:a::2"}, 429),
            ("three", {"HTTP_X_FORWARDED_FOR": "2001:db8:b::1"}, 400),
            ("four", {"HTTP_X_FORWARDED_FOR": "::ffff:192.0.2.1"}, 400),
            ("five", {"HTTP_X_FORWARDED_FOR": "192.0.2.1"}, 429),
            ("six", {}, 400),
            ("seven", {"HTTP_X_FORWARDED_FOR": "192.0.2.2, invalid"}, 429),
        ):
            with self.subTest(username=username):
                self.assertEqual(self.login(username, **forwarding).status_code, expected)

    def test_overlong_usernames_are_rejected_before_reservation_or_authentication(self):
        with patch("rest_framework.authtoken.serializers.authenticate") as authenticate:
            refused = self.login("a" * 151)
            authenticate.assert_not_called()
        self.assertEqual(refused.status_code, 400)
        self.assertIn("username", refused.json())
        self.assertFalse(LoginAttempt.objects.exists())

    def test_login_budget_database_failure_does_not_start_password_verification(self):
        with (
            self.assertLogs("core.accounts.views", level="ERROR"),
            patch.object(LoginAttempt.objects, "create", side_effect=OperationalError("login budget unavailable")),
            patch("rest_framework.authtoken.serializers.authenticate") as authenticate,
        ):
            response = self.login("editor")
            authenticate.assert_not_called()
        self.assertEqual(response.status_code, 503)
        self.assertFalse(LoginThrottleLock.objects.exists())
        self.assertFalse(LoginAttempt.objects.exists())


@override_settings(PASSWORD_HASHERS=PASSWORD_HASHERS, HEROKU=False)
class ConcurrentLoginTests(TransactionTestCase):
    def log_in_concurrently(self, count, password):
        barrier = Barrier(count)

        def send(index):
            try:
                barrier.wait(timeout=10)
                path = V2_LOGIN if index % 2 else LEGACY_LOGIN
                return Client().post(path, {"username": "editor", "password": password}, REMOTE_ADDR=f"203.0.113.{index + 1}")
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=count) as workers:
            return list(workers.map(send, range(count)))

    @skipUnlessDBFeature("has_select_for_update")
    @override_settings(LOGIN_ATTEMPTS_PER_ACCOUNT=2)
    def test_workers_cannot_exceed_one_account_budget(self):
        responses = self.log_in_concurrently(6, "wrong")
        self.assertEqual(sorted(response.status_code for response in responses), [400] * 2 + [429] * 4)
        self.assertEqual(LoginAttempt.objects.count(), 2)

    @skipUnlessDBFeature("has_select_for_update")
    def test_concurrent_reauthentication_rotates_an_expired_token_only_once(self):
        user = get_user_model().objects.create_user("editor", password="right")
        token = Token.objects.create(user=user)
        Token.objects.filter(pk=token.pk).update(created=timezone.now() - timedelta(days=2))
        responses = self.log_in_concurrently(4, "right")
        self.assertEqual([response.status_code for response in responses], [200] * 4)
        refreshed_keys = {response.json()["token"] for response in responses}
        self.assertEqual(refreshed_keys, {Token.objects.get(user=user).key})
        self.assertNotIn(token.key, refreshed_keys)
        self.assertFalse(LoginAttempt.objects.exists())


class LoginConfigurationTests(SimpleTestCase):
    def test_rejects_non_positive_login_attempt_limits(self):
        import os
        import runpy

        with patch.dict(os.environ, {"LOGIN_ATTEMPTS_PER_ACCOUNT": "0"}):
            with self.assertRaisesMessage(ValueError, "Login attempt limits must be positive"):
                runpy.run_path("config/settings.py")
