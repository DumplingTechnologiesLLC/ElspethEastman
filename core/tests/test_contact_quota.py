from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
import json
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.core import mail
from django.db import OperationalError, connections
from django.test import Client, SimpleTestCase, TestCase, TransactionTestCase, override_settings, skipUnlessDBFeature
from django.urls import Resolver404, resolve
from rest_framework.test import APIRequestFactory

from core.models import Contact, ContactQuotaLock, ContactSubmission
from core.views import ContactViewSet


LEGACY_CONTACT = "/api/contact-me/"
V2_CONTACT = "/api/v2/contact/"
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
FORM = {"name": "Visitor", "email": "visitor@example.invalid", "message": "Hello"}


@override_settings(EMAIL_BACKEND=EMAIL_BACKEND, HEROKU=False)
class ContactQuotaTests(TestCase):
    def post_contact(self, address="203.0.113.1", **headers):
        return self.client.post(LEGACY_CONTACT, FORM, content_type="application/json", REMOTE_ADDR=address, **headers)

    @override_settings(CONTACT_SUBMISSIONS_PER_DAY=1)
    def test_confirmed_retry_across_routes_and_networks_does_not_send_or_charge_again(self):
        key = str(uuid4())
        self.assertEqual(self.post_contact(HTTP_IDEMPOTENCY_KEY=key).status_code, 200)
        request = APIRequestFactory().post(
            V2_CONTACT, {**FORM, "name": " Visitor "}, format="json",
            HTTP_IDEMPOTENCY_KEY=key, REMOTE_ADDR="203.0.113.10",
        )
        result = ContactViewSet.as_view({"post": "create"})(request)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data, {"message": "Success"})
        self.assertEqual(self.post_contact(HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code, 429)
        self.assertEqual(ContactSubmission.objects.count(), 1)
        self.assertEqual(Contact.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_rejects_bad_keys_changed_payloads_and_replays_after_contact_deletion(self):
        for key in ("", "invalid", "00000000-0000-1000-8000-000000000001"):
            self.assertEqual(self.post_contact(HTTP_IDEMPOTENCY_KEY=key).status_code, 400)
        self.assertFalse(ContactSubmission.objects.exists())
        key = str(uuid4())
        self.assertEqual(self.post_contact(HTTP_IDEMPOTENCY_KEY=key).status_code, 200)
        for field in FORM:
            changed = {**FORM, field: "new-" + FORM[field]}
            response = self.client.post(LEGACY_CONTACT, changed, content_type="application/json",
                                        HTTP_IDEMPOTENCY_KEY=key)
            self.assertEqual(response.status_code, 409)
        Contact.objects.get().delete()
        self.assertEqual(self.post_contact(HTTP_IDEMPOTENCY_KEY=key).status_code, 409)
        self.assertEqual(ContactSubmission.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    def test_unconfirmed_delivery_is_never_retried_automatically(self):
        key = str(uuid4())
        with patch("core.views.send_mail", return_value=0) as send:
            self.assertEqual(self.post_contact(HTTP_IDEMPOTENCY_KEY=key).status_code, 202)
            self.assertEqual(self.post_contact(HTTP_IDEMPOTENCY_KEY=key).status_code, 202)
            send.assert_called_once()
        self.assertFalse(Contact.objects.get().sent)
        self.assertEqual(ContactSubmission.objects.count(), 1)

    @override_settings(CONTACT_SUBMISSIONS_PER_CLIENT_HOUR=1)
    def test_legacy_and_versioned_contact_share_the_same_quota(self):
        self.assertEqual(self.post_contact().status_code, 200)
        request = APIRequestFactory().post(V2_CONTACT, FORM, format="json", REMOTE_ADDR="203.0.113.1")
        try:
            view = resolve(V2_CONTACT).func
        except Resolver404:
            # The versioned route is mounted by a later PR using this same action.
            view = ContactViewSet.as_view({"post": "create"})
        response = view(request)
        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.data, {"detail": "Contact form limit reached. Please try again later."})
        self.assertGreater(int(response["Retry-After"]), 0)
        self.assertEqual(Contact.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 1)

    @override_settings(CONTACT_SUBMISSIONS_PER_CLIENT_HOUR=1)
    def test_direct_requests_ignore_forwarding_headers_and_recover_after_a_rolling_hour(self):
        start = datetime(2026, 12, 11, 23, 50, tzinfo=UTC)
        with patch("core.contact_quota.timezone.now", return_value=start) as clock:
            self.assertEqual(self.post_contact(HTTP_X_FORWARDED_FOR="198.51.100.1").status_code, 200)
            clock.return_value = start + timedelta(seconds=3599, milliseconds=800)
            refused = self.post_contact(HTTP_X_FORWARDED_FOR="198.51.100.2")
            self.assertEqual(refused.status_code, 429)
            self.assertEqual(refused["Retry-After"], "1")
            self.assertEqual(Contact.objects.count(), 1)
            self.assertEqual(len(mail.outbox), 1)
            clock.return_value = start + timedelta(hours=1)
            self.assertEqual(self.post_contact().status_code, 200)

    @override_settings(HEROKU=True, CONTACT_SUBMISSIONS_PER_CLIENT_HOUR=1)
    def test_heroku_uses_only_the_appended_peer_and_groups_ipv6_subnets(self):
        self.assertEqual(self.post_contact(HTTP_X_FORWARDED_FOR="invalid, 2001:db8:a::1").status_code, 200)
        self.assertEqual(self.post_contact(HTTP_X_FORWARDED_FOR="198.51.100.1, 2001:db8:a::2").status_code, 429)
        self.assertEqual(self.post_contact(HTTP_X_FORWARDED_FOR="2001:db8:b::1").status_code, 200)
        self.assertEqual(self.post_contact(HTTP_X_FORWARDED_FOR="::ffff:192.0.2.10").status_code, 200)
        self.assertEqual(self.post_contact(HTTP_X_FORWARDED_FOR="192.0.2.10").status_code, 429)
        self.assertEqual(self.post_contact().status_code, 200)
        self.assertEqual(self.post_contact(HTTP_X_FORWARDED_FOR="192.0.2.11, invalid").status_code, 429)
        self.assertEqual(Contact.objects.count(), 4)
        self.assertEqual(len(mail.outbox), 4)

    @override_settings(CONTACT_SUBMISSIONS_PER_DAY=2, CONTACT_SUBMISSIONS_PER_30_DAYS=3)
    def test_distributed_submissions_hit_daily_and_monthly_budgets_and_expired_records_are_pruned(self):
        start = datetime(2026, 12, 11, 23, 50, tzinfo=UTC)
        with patch("core.contact_quota.timezone.now", return_value=start) as clock:
            self.assertEqual(self.post_contact("203.0.113.1").status_code, 200)
            self.assertEqual(self.post_contact("203.0.113.2").status_code, 200)
            clock.return_value = start + timedelta(hours=23)
            refused = self.post_contact("203.0.113.3")
            self.assertEqual(refused.status_code, 429)
            self.assertEqual(refused["Retry-After"], "3600")
            clock.return_value = start + timedelta(days=1)
            self.assertEqual(self.post_contact("203.0.113.3").status_code, 200)
            refused = self.post_contact("203.0.113.4")
            self.assertEqual(refused.status_code, 429)
            self.assertEqual(refused["Retry-After"], str(29 * 24 * 60 * 60))
            self.assertEqual(Contact.objects.count(), 3)
            self.assertEqual(len(mail.outbox), 3)
            clock.return_value = start + timedelta(days=30)
            self.assertEqual(self.post_contact("203.0.113.4").status_code, 200)
        self.assertEqual(ContactSubmission.objects.count(), 2)
        self.assertEqual(Contact.objects.count(), 4)
        self.assertEqual(len(mail.outbox), 4)

    def test_oversize_and_invalid_payloads_do_not_consume_quota(self):
        overhead = len(json.dumps({**FORM, "unused": ""}))
        sized_body = json.dumps({**FORM, "unused": "a" * (64 * 1024 - overhead)})
        too_large = self.client.post(LEGACY_CONTACT, f"{sized_body} ", content_type="application/json")
        self.assertEqual(too_large.status_code, 413)
        for form, invalid_field in (
            ({**FORM, "message": "x" * 4001}, "message"),
            ({**FORM, "name": "Visitor\r\nSecond line"}, "name"),
            ({**FORM, "name": "Visitor\nSecond line"}, "name"),
        ):
            with self.subTest(invalid_field=invalid_field):
                response = self.client.post(LEGACY_CONTACT, form, content_type="application/json")
                self.assertEqual(response.status_code, 400)
                self.assertIn(invalid_field, response.json())
        malformed = self.client.post(LEGACY_CONTACT, FORM, content_type="application/json", CONTENT_LENGTH="invalid")
        self.assertEqual(malformed.status_code, 400)
        self.assertEqual(Contact.objects.count(), 0)
        self.assertEqual(ContactSubmission.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.client.post(LEGACY_CONTACT, {**FORM, "message": "x" * 4000}).status_code, 200)
        self.assertEqual(self.client.post(LEGACY_CONTACT, sized_body, content_type="application/json").status_code, 200)

    def test_unavailable_quota_storage_fails_closed_without_saving_or_sending(self):
        with self.assertLogs("core.views", level="ERROR"), patch.object(
            ContactSubmission.objects, "create", side_effect=OperationalError("quota unavailable"),
        ):
            self.assertEqual(self.post_contact().status_code, 503)
        self.assertEqual(ContactQuotaLock.objects.count(), 0)
        self.assertEqual(ContactSubmission.objects.count(), 0)
        self.assertEqual(Contact.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 0)

    @override_settings(CONTACT_SUBMISSIONS_PER_CLIENT_HOUR=1)
    def test_provider_failure_keeps_the_pending_contact_and_uses_the_reservation(self):
        key = str(uuid4())
        with patch("core.views.send_mail", side_effect=RuntimeError("provider unavailable")), self.assertRaises(RuntimeError):
            self.post_contact(HTTP_IDEMPOTENCY_KEY=key)
        self.assertEqual(self.post_contact(HTTP_IDEMPOTENCY_KEY=key).status_code, 202)
        self.assertFalse(Contact.objects.get().sent)
        self.assertEqual(ContactSubmission.objects.count(), 1)
        self.assertEqual(self.post_contact().status_code, 429)
        self.assertEqual(Contact.objects.count(), 1)
        self.assertEqual(len(mail.outbox), 0)


@override_settings(EMAIL_BACKEND=EMAIL_BACKEND, HEROKU=False, CONTACT_SUBMISSIONS_PER_DAY=3)
class ConcurrentContactQuotaTests(TransactionTestCase):
    @skipUnlessDBFeature("has_select_for_update")
    def test_racing_retries_acquire_one_receipt(self):
        key = str(uuid4())
        barrier = Barrier(4)

        def send(_):
            try:
                barrier.wait(timeout=10)
                return Client().post(LEGACY_CONTACT, FORM, content_type="application/json",
                                     HTTP_IDEMPOTENCY_KEY=key).status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=4) as workers:
            statuses = list(workers.map(send, range(4)))
        self.assertIn(200, statuses)
        self.assertTrue(set(statuses) <= {200, 202})
        self.assertEqual(ContactSubmission.objects.count(), 1)
        self.assertTrue(Contact.objects.get().sent)
        self.assertEqual(len(mail.outbox), 1)

    @skipUnlessDBFeature("has_select_for_update")
    def test_parallel_requests_from_different_clients_cannot_exceed_the_same_budget(self):
        request_count = 8
        barrier = Barrier(request_count)

        def send(index):
            try:
                barrier.wait(timeout=10)
                return Client().post(LEGACY_CONTACT, FORM, content_type="application/json",
                                     REMOTE_ADDR=f"203.0.113.{index + 1}").status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=request_count) as workers:
            statuses = list(workers.map(send, range(request_count)))
        self.assertEqual(sorted(statuses), [200] * 3 + [429] * 5)
        self.assertEqual(ContactQuotaLock.objects.count(), 1)
        self.assertEqual(ContactSubmission.objects.count(), 3)
        self.assertEqual(Contact.objects.count(), 3)
        self.assertEqual(len(mail.outbox), 3)


class ContactQuotaConfigurationTests(SimpleTestCase):
    def test_rejects_non_positive_limits(self):
        import os
        import runpy

        with patch.dict(os.environ, {"CONTACT_SUBMISSIONS_PER_DAY": "0"}):
            with self.assertRaisesMessage(ValueError, "Contact submission limits must be positive"):
                runpy.run_path("config/settings.py")
