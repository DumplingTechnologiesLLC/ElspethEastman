"""Model, serializer, and API contracts independent of the browser client."""
import builtins
import importlib
import json
import os
from pathlib import Path
import runpy
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.http import HttpRequest
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIRequestFactory, force_authenticate

from core import admin, mixins, views
from core.models import Affiliations, Contact, Experience, FooterStat, Project, Skills


class DomainTests(TestCase):
    def test_model_display_and_persistence(self):
        contact = Contact.objects.create(name='Visitor', email='visitor@example.invalid', message='Hello')
        created = contact.date_created
        contact.message = 'Updated'
        contact.save()
        self.assertEqual(contact.date_created, created)
        self.assertEqual(str(contact), 'Visitor - visitor@example.invalid')
        for tba, year, display in [(True, 2021, 'TBA'), (False, 2021, '2021'), (False, None, '')]:
            experience = Experience(credit='Credit', category=Experience.VOICE_CREDITS, tba=tba, year=year)
            self.assertEqual(str(experience), f'Voice Credits: {display} Credit')
        self.assertEqual(str(FooterStat(value='10+', label='Credits', percent=70)), '10+ Credits | 70%')
        self.assertEqual(str(Affiliations(affiliation='Studio')), 'Studio')
        project = Project.objects.create(title='Project', src='video')
        self.assertIsNone(project.uuid)
        project.save()
        self.assertEqual(project.uuid, project.id)
        project.uuid = 99
        project.save()
        self.assertEqual(project.uuid, 99)
        self.assertEqual(str(project), 'Project')

    def test_resend_admin_action_and_no_selection(self):
        contacts = [Contact(name='A'), Contact(name='B')]
        with patch('core.admin.send_contact_email') as send:
            admin.resend(None, None, contacts)
            self.assertEqual(send.call_count, 2)
            admin.resend(None, None, [])
            self.assertEqual(send.call_count, 2)

    def test_token_helpers_accept_missing_and_unknown_authorization(self):
        self.assertIsNone(mixins.retrieve_token(None))
        self.assertEqual(mixins.retrieve_token('Token abc'), 'abc')
        self.assertIsNone(mixins.retrieve_request_db_token(HttpRequest()))


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ApiContractTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('unit-editor', password='unit-password')
        self.client.force_login(self.user)
        response = self.client.post('/api/session/login/', {'username': 'unit-editor', 'password': 'unit-password'})
        self.token = response.json()['token']
        self.headers = {'HTTP_AUTHORIZATION': f'Token {self.token}'}

    def send(self, method, path, data=None):
        return getattr(self.client, method)(path, data=json.dumps(data), content_type='application/json', **self.headers)

    def test_skills_lookup_contains_only_editable_content_fields(self):
        response = self.client.get('/api/skills/')
        self.assertEqual(set(response.json()['lookup']), {
            'game_development', 'Game Development', 'streaming', 'Streaming', 'voice_acting', 'Voice Acting',
        })

    def test_authenticated_legacy_editor_cannot_change_the_archive(self):
        skills = Skills.objects.create(game_development='Games', streaming='Streams', voice_acting='Voice')
        project = Project.objects.create(title='Project', src='video')
        studio = Affiliations.objects.create(affiliation='Studio')
        credit = Experience.objects.create(category=Experience.VOICE_CREDITS, credit='Credit')
        project_data = {'title': 'Edited', 'src': 'new'}
        studio_data = {'affiliation': 'Edited', 'link': ''}
        credit_data = {'category': credit.category, 'credit': 'Edited', 'year': 2026, 'tba': False}
        skills_data = {'game_development': 'New games', 'streaming': 'New streams', 'voice_acting': 'New voice'}

        def archive():
            return [list(model.objects.order_by('pk').values())
                    for model in (Skills, Project, Affiliations, Experience)]

        before = archive()
        cases = [
            ('patch', '/api/skills/', skills_data, 405),
            ('patch', f'/api/skills/{skills.public_id}/', skills_data, 410),
            ('post', '/api/projects/list/', project_data, 405),
            ('patch', '/api/projects/list/batch_update/', [{'id': str(project.public_id), **project_data}], 410),
            ('patch', f'/api/projects/list/{project.public_id}/', project_data, 410),
            ('put', f'/api/projects/list/{project.public_id}/', project_data, 410),
            ('delete', f'/api/projects/list/{project.public_id}/', None, 410),
            ('post', '/api/affiliations/', studio_data, 405),
            ('patch', f'/api/affiliations/{studio.public_id}/', studio_data, 405),
            ('delete', f'/api/affiliations/{studio.public_id}/', None, 405),
            ('post', '/api/experience/', credit_data, 405),
            ('patch', f'/api/experience/{credit.public_id}/', credit_data, 405),
            ('delete', f'/api/experience/{credit.public_id}/', None, 405),
        ]
        for method, path, data, expected in cases:
            with self.subTest(method=method, path=path):
                response = self.send(method, path, data)
                self.assertEqual(response.status_code, expected)
                self.assertIn('/cms', response.json()['detail'])
                self.assertTrue(set(response['Allow'].split(', ')) <= {'GET', 'HEAD', 'OPTIONS'})
                self.assertEqual(archive(), before)

    def test_project_pagination_validates_query(self):
        response = self.client.get('/api/projects/paginated/')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.content, b'Page is required')
        response = self.client.get('/api/projects/paginated/?page=no')
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.content, b'Page must be an integer')

    def test_legacy_affiliation_list_and_detail_still_use_public_ids(self):
        studio = Affiliations.objects.create(affiliation='Studio', link='https://example.invalid')
        expected = {'id': str(studio.public_id), 'affiliation': studio.affiliation, 'link': studio.link}
        self.assertIn(expected, self.client.get('/api/affiliations/').json())
        self.assertEqual(self.client.get(f'/api/affiliations/{studio.public_id}/').json(), expected)
        self.assertEqual(self.client.get(f'/api/affiliations/{studio.pk}/').status_code, 404)

    def test_legacy_credit_groups_and_details_keep_all_year_formats(self):
        for year, tba, label in [(None, False, ''), (2026, False, '(2026)'), (None, True, '(TBA)')]:
            credit = Experience.objects.create(category=Experience.VOICE_CREDITS, credit='Credit', year=year, tba=tba)
            detail = self.client.get(f'/api/experience/{credit.public_id}/').json()
            self.assertEqual(detail['year'], label)
            self.assertEqual(detail['id'], str(credit.public_id))
            self.assertIn(detail, self.client.get('/api/experience/').json()[credit.category])

    def test_session_validation_and_missing_logout(self):
        self.assertTrue(self.send('post', '/api/session/').json()['isAuthenticated'])
        self.assertEqual(self.send('post', '/api/session/logout/').status_code, 200)
        self.assertFalse(self.send('post', '/api/session/').json()['isAuthenticated'])
        self.assertEqual(self.send('post', '/api/session/logout/').status_code, 400)

    def test_draft_owner_is_stable_across_logins_and_scoped_to_the_verified_editor(self):
        path = '/api/v2/session/'
        first = self.send('post', path).json()['editorId']
        self.assertRegex(first, r'^[0-9a-f]{64}$')
        self.assertNotIn('editorId', self.send('post', '/api/session/').json())
        self.send('post', '/api/v2/session/logout/')
        self.assertEqual(self.send('post', path).json(), {'isAuthenticated': False})

        def login(username):
            response = self.client.post('/api/v2/session/login/', {
                'username': username, 'password': 'unit-password',
            })
            token = response.json()['token']
            self.assertNotEqual(token, self.token)
            return self.client.post(path, HTTP_AUTHORIZATION=f'Token {token}').json()['editorId']

        self.assertEqual(login('unit-editor'), first)
        get_user_model().objects.create_user('another-editor', password='unit-password')
        self.assertNotEqual(login('another-editor'), first)

    def test_v2_session_and_contact_preserve_their_public_write_boundary(self):
        self.assertEqual(self.client.get('/api/v2/session/').status_code, 200)
        self.assertTrue(self.send('post', '/api/v2/session/').json()['isAuthenticated'])
        self.client.logout()
        self.assertEqual(self.client.get('/api/v2/contact/').status_code, 405)
        response = self.client.post('/api/v2/contact/', {
            'name': 'Versioned visitor', 'email': 'visitor@example.invalid', 'message': 'Hello',
        })
        self.assertEqual(response.status_code, 200)
        self.assertTrue(Contact.objects.filter(name='Versioned visitor', sent=True).exists())

    def test_contact_list_rejects_anonymous_and_serializes_a_provided_queryset(self):
        self.client.logout()
        self.assertEqual(self.client.get('/api/contact-me/').status_code, 403)
        factory = APIRequestFactory()
        request = factory.get('/api/contact-me/')
        force_authenticate(request, self.user)
        contacts = [Contact(name='Visitor', email='visitor@example.invalid', message='Hello')]
        with patch.object(views.ContactViewSet, 'get_queryset', return_value=contacts):
            response = views.ContactViewSet.as_view({'get': 'list'})(request)
        self.assertEqual(response.data[0]['name'], 'Visitor')

    def test_authenticated_client_renders_with_a_session(self):
        request = APIRequestFactory().get('/cms')
        request.user = self.user
        response = views.AuthenticatedClient.as_view()(request)
        self.assertEqual(response.status_code, 200)


class ConfigurationTests(SimpleTestCase):
    def settings(self, **variables):
        with patch.dict(os.environ, {'SECRET_KEY': 'unit-secret', 'CONTACT_EMAIL': 'test@example.invalid', 'DEFAULT_FROM_EMAIL': 'test@example.invalid', 'DEFAULT_TO_EMAIL': 'test@example.invalid', 'EMAIL_BACKEND': 'django.core.mail.backends.locmem.EmailBackend', 'DEPLOYMENT_ENV': 'ci', **variables}):
            return runpy.run_path('config/settings.py')

    def test_debug_and_hosted_configuration(self):
        debug = self.settings(DEBUG='True', HEROKU='False')
        self.assertIn('corsheaders.middleware.CorsMiddleware', debug['MIDDLEWARE'])
        hosted = self.settings(DEBUG='False', HEROKU='True', DATABASE_URL='postgres://user:password@localhost:5432/unit')
        self.assertEqual(hosted['DATABASES']['default']['OPTIONS']['sslmode'], 'require')
        self.assertEqual(hosted['DATABASES']['default']['CONN_MAX_AGE'], 600)
        with self.assertRaisesRegex(ValueError, 'Heroku deployments require a Postgres'):
            self.settings(DEBUG='False', HEROKU='True', DATABASE_URL='sqlite:///:memory:')

    def test_nonproduction_email_guard(self):
        with self.assertRaisesRegex(ValueError, 'Non-production deployments require'):
            self.settings(DEBUG='False', HEROKU='False', EMAIL_BACKEND='anymail.backends.mailgun.EmailBackend')
        self.assertEqual(self.settings(DEBUG='False', HEROKU='False', DEPLOYMENT_ENV='development', EMAIL_BACKEND='anymail.backends.mailgun.EmailBackend')['EMAIL_BACKEND'], 'anymail.backends.mailgun.EmailBackend')

    def test_wsgi_entrypoint(self):
        module = importlib.import_module('config.wsgi')
        self.assertTrue(callable(module.application))

    def test_management_entrypoints_and_missing_django(self):
        with patch('django.core.management.execute_from_command_line') as execute:
            runpy.run_path('manage.py', run_name='__main__')
            self.assertEqual(execute.call_count, 1)
        module = runpy.run_path('manage.py')
        original_import = builtins.__import__
        def missing(name, *args, **kwargs):
            if name == 'django.core.management':
                raise ImportError('Django unavailable')
            return original_import(name, *args, **kwargs)
        with patch('builtins.__import__', side_effect=missing), self.assertRaisesRegex(ImportError, "Couldn't import Django"):
            module['main']()
