"""Run the CLI against Django and the compiled build, without external requests."""
from contextlib import nullcontext, redirect_stdout
from http.client import HTTPMessage
from io import BytesIO, StringIO
import json
from pathlib import Path
import runpy
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.response import addinfourl

from django.conf import settings
from django.test import TestCase, override_settings

from core.models import Contact, ContactSubmission
from portfolio.models import Page


SCRIPT = Path(settings.BASE_DIR) / 'scripts/smoke-deployment.py'
CONTACT = '/api/v2/contact/'
SITE = '/api/v2/site/'
REVISION = '/static/revision.json'
PREVIEW = 'https://redesign-preview.herokuapp.com'
CONSOLE = 'django.core.mail.backends.console.EmailBackend'
HEADER = 'X-Elspeth-Smoke-Contact'


@override_settings(DEPLOYMENT_ENV='review', EMAIL_BACKEND=CONSOLE)
class DeploymentSmokeTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        Page.objects.filter(kind='voiceover').update(slug='voice-acting')

    def setUp(self):
        self.requests = []
        self.responses = {}
        self.redirect = None
        self.status = None
        revision = self.client.get(REVISION)
        self.manifest = json.loads(b''.join(revision.streaming_content))
        self.commit = self.manifest['commit']
        self.pages = self.client.get(SITE).json()['pages']
        self.js = self.manifest['entry']
        self.css = next(name for name in self.manifest['sha256'] if name.endswith('.css'))

    def open(self, request, *, timeout):
        self.assertEqual(timeout, 30)
        self.requests.append(request)
        url = urlsplit(request.full_url)
        path = url.path + ('?' + url.query if url.query else '')
        if path in self.responses and request.get_method() != 'OPTIONS':
            body, mime = self.responses[path]
            headers = {'Content-Type': mime}
            status = 200
        else:
            response = self.client.generic(request.get_method(), path, data=request.data or b'',
                                           headers=dict(request.header_items()), secure=True)
            body = b''.join(response.streaming_content) if response.streaming else response.content
            headers = response.headers
            status = response.status_code
        return nullcontext(SimpleNamespace(status=self.status or status, headers=headers,
                           url=self.redirect or request.full_url, read=lambda: body))

    def run_smoke(self, *options, url=PREVIEW, commit=None):
        output = StringIO()
        with patch('sys.argv', ['smoke-deployment.py', url, commit or self.commit, *options]), \
                patch('urllib.request.OpenerDirector.open', side_effect=self.open), \
                patch('sys.stderr', StringIO()), redirect_stdout(output):
            runpy.run_path(SCRIPT, run_name='__main__')
        return output.getvalue()

    def respond_json(self, path, value):
        self.responses[path] = (json.dumps(value).encode(), 'application/json')

    def test_discovers_renamed_routes_and_downloads_each_real_bundle_once(self):
        self.assertIn('PASS', self.run_smoke(url=PREVIEW + '/'))
        paths = [urlsplit(r.full_url).path for r in self.requests]
        self.assertIn('/login', paths)
        self.assertNotIn('/voiceover', paths)
        self.assertNotIn('/projects', paths)
        for page in self.pages:
            route = '/' + page['slug'] if page['slug'] else ''
            self.assertIn(route or '/', paths)
            self.assertIn('/cms' + route, paths)
            self.assertIn(f'/api/v2/pages/{page["id"]}/', paths)
        for asset in (self.js, self.css):
            self.assertEqual(paths.count(asset), 1)
        self.assertTrue(all(r.get_method() == 'GET' for r in self.requests))

    def test_rejects_unsafe_targets_and_invalid_commit_before_any_request(self):
        for url in ['https://elspetheastman.herokuapp.com', 'https://elspetheastman.com', 'invalid',
                    'http://preview.herokuapp.com', 'https://user@preview.herokuapp.com', PREVIEW + ':1234',
                    PREVIEW + '/extra', PREVIEW + '?query', PREVIEW + '#fragment']:
            with self.subTest(url=url), self.assertRaises(SystemExit):
                self.run_smoke('--contact', url=url)
        with self.assertRaises(SystemExit):
            self.run_smoke(commit='short')
        self.assertEqual(self.requests, [])

    def test_wrong_commit_stops_before_contact(self):
        self.respond_json(REVISION, {'commit': '0' * 40})
        with self.assertRaisesRegex(RuntimeError, 'Wrong deployed commit'):
            self.run_smoke('--contact')
        self.assertEqual(len(self.requests), 1)

    def test_rejects_an_old_build_without_checksums(self):
        self.respond_json(REVISION, {'commit': self.commit})
        with self.assertRaisesRegex(RuntimeError, 'asset manifest'):
            self.run_smoke('--contact')
        self.assertEqual(len(self.requests), 1)

    def test_rejects_duplicate_missing_or_invalid_pages_before_requesting_any_aggregate(self):
        home, first, *rest = self.pages
        for pages in [self.pages[:-1], [home, home, *rest], [dict(home, slug='start'), first, *rest],
                      *[[home, {**first, **change}, *rest] for change in (
                          {'id': 1}, {'id': home['id']}, {'slug': ''}, {'slug': 'login'},
                          {'slug': 'bad/path'}, {'slug': rest[0]['slug']})]]:
            self.respond_json(SITE, {'pages': pages})
            with self.subTest(pages=pages), self.assertRaisesRegex(RuntimeError, 'registry'):
                self.run_smoke('--contact')
            self.assertTrue(all(r.full_url.endswith((REVISION, SITE)) for r in self.requests))

    def test_rejects_missing_or_incompatible_renderer_data_before_contact(self):
        for page in self.pages:
            kind = page['kind']
            path = f'/api/v2/pages/{page["id"]}/'
            data = self.client.get(path).json()
            field = {'home': 'copy', 'music': 'releases', 'voiceover': 'roles',
                     'streaming': 'clips', 'press': 'appearances', 'bio': 'current_items'}[kind]
            for invalid in [{k: v for k, v in data.items() if k != field}, {**data, field: [None]}]:
                self.respond_json(path, invalid)
                with self.subTest(kind=kind), self.assertRaisesRegex(RuntimeError, field):
                    self.run_smoke('--contact')
            self.responses.clear()
        self.assertFalse(any(r.get_method() == 'POST' for r in self.requests))

    def test_checks_mismatched_identity_nested_data_and_foreign_rows(self):
        page = next(page for page in self.pages if page['kind'] == 'music')
        path = f'/api/v2/pages/{page["id"]}/'
        data = self.client.get(path).json()
        for change, message in [
            ({'page': self.pages[0]}, 'page identity'),
            ({'feature': None}, 'feature'),
            ({'feature': {**data['feature'], 'facts': None}}, 'facts'),
            ({'feature': {**data['feature'], 'image': {}}}, 'asset'),
            ({'copy': [{**data['copy'][0], 'kind': 'unknown'}]}, 'kind'),
            ({'feature': {**data['feature'], 'page_id': self.pages[0]['id']}}, 'page_id'),
        ]:
            self.respond_json(path, {**data, **change})
            with self.subTest(message=message), self.assertRaisesRegex(RuntimeError, message):
                self.run_smoke()

    def test_checks_each_shell_and_rejects_unexpected_assets(self):
        html = self.client.get('/').content
        for before, after, message in [
            (b'id="root"', b'id="other"', 'React root'),
            (self.js.encode(), b'/static/old.js', 'entry'),
            (b'rel="stylesheet"', b'rel="alternate"', 'stylesheet'),
            (self.css.encode(), b'/static/other.css', 'asset'),
        ]:
            self.responses['/cms/voice-acting'] = (html.replace(before, after), 'text/html')
            with self.subTest(message=message), self.assertRaisesRegex(RuntimeError, message):
                self.run_smoke('--contact')
        self.assertFalse(any(r.get_method() == 'POST' for r in self.requests))

    def test_checks_asset_mime_content_and_build_digest(self):
        for path, mime in [(self.js, 'text/javascript'), (self.css, 'text/css')]:
            for body, content_type, message in [
                (b'x', 'text/html', 'Content-Type'), (b'  ', mime, 'empty'),
                (b'<!doctype html>', mime, 'HTML'), (b'old bundle', mime, 'checksum'),
            ]:
                self.responses[path] = (body, content_type)
                with self.subTest(path=path, message=message), self.assertRaisesRegex(RuntimeError, message):
                    self.run_smoke('--contact')
            self.responses.clear()
        self.assertFalse(any(r.get_method() == 'POST' for r in self.requests))

    def test_rejects_http_failures_and_redirects_including_same_host(self):
        self.status = 503
        with self.assertRaisesRegex(RuntimeError, 'HTTP 503'):
            self.run_smoke()
        self.status = 200
        for self.redirect in [PREVIEW + '/', 'https://unexpected.invalid']:
            with self.assertRaisesRegex(RuntimeError, 'redirect'):
                self.run_smoke('--contact')

    def test_redirect_is_blocked_before_the_second_network_request(self):
        headers = HTTPMessage()
        headers['Location'] = PREVIEW + '/'
        redirect = addinfourl(BytesIO(), headers, PREVIEW + REVISION, 302)
        redirect.msg = 'Found'
        with patch('sys.argv', ['smoke-deployment.py', PREVIEW, self.commit, '--contact']), \
                patch('urllib.request.HTTPSHandler.https_open', return_value=redirect) as transport:
            with self.assertRaisesRegex(RuntimeError, 'redirect'):
                runpy.run_path(SCRIPT, run_name='__main__')
        transport.assert_called_once()

    @patch('core.views.send_mail')
    def test_contact_requires_a_safe_deployment_on_both_preflight_and_write(self, send_mail):
        for env, backend in [('production', CONSOLE), ('review', 'django.core.mail.backends.locmem.EmailBackend'),
                             ('staging', 'anymail.backends.mailgun.EmailBackend')]:
            with self.subTest(env=env), self.settings(DEPLOYMENT_ENV=env, EMAIL_BACKEND=backend):
                with self.assertRaisesRegex(RuntimeError, 'console'):
                    self.run_smoke('--contact')
                self.assertFalse(any(r.get_method() == 'POST' for r in self.requests))
                response = self.client.post(CONTACT, {}, headers={HEADER: 'review-console'})
                self.assertEqual(response.status_code, 403)
        send_mail.assert_not_called()
        self.assertFalse(ContactSubmission.objects.exists())

    def test_unexpected_contact_result_is_rejected(self):
        self.respond_json(CONTACT, {'message': 'Not sent'})
        with self.assertRaisesRegex(RuntimeError, 'Contact submission failed'):
            self.run_smoke('--contact')

    @override_settings(CONTACT_SUBMISSIONS_PER_CLIENT_HOUR=1)
    def test_contact_retry_reuses_one_receipt_and_one_console_message(self):
        first = self.run_smoke('--contact')
        self.assertIn('console contact submission', first)
        self.assertIn('Subject: Website Contact: CI deployment verification', first)
        retry = self.run_smoke('--contact')
        self.assertIn('console contact submission', retry)
        self.assertNotIn('Subject:', retry)
        self.assertEqual(Contact.objects.count(), 1)
        contact = Contact.objects.get()
        self.assertTrue(contact.sent)
        self.assertEqual(contact.message, f'Non-production smoke check for {self.commit}')
        self.assertIsNotNone(ContactSubmission.objects.get().idempotency_key)
        self.assertEqual([r.get_method() for r in self.requests if r.full_url.endswith(CONTACT)],
                         ['OPTIONS', 'POST', 'OPTIONS', 'POST'])

    @override_settings(DEPLOYMENT_ENV='staging')
    def test_staging_accepts_contact_and_unconfirmed_delivery_fails(self):
        self.assertIn('PASS', self.run_smoke('--contact'))
        with patch('core.views.send_mail', return_value=0):
            self.respond_json(REVISION, {**self.manifest, 'commit': 'b' * 40})
            with self.assertRaisesRegex(RuntimeError, 'HTTP 202'):
                self.run_smoke('--contact', commit='b' * 40)
        self.assertEqual(ContactSubmission.objects.count(), 2)
