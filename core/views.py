from django.http.response import HttpResponseBadRequest, HttpResponseForbidden
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import JsonResponse
from django.db import DatabaseError
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_POST
from django.shortcuts import render
from django.core.paginator import Paginator
from django.views import View
from django.core.mail import send_mail
from django.conf import settings
from django.template.loader import render_to_string
from django.utils.html import strip_tags
from django.utils import timezone
from django.utils.crypto import salted_hmac

from rest_framework import viewsets, status, mixins
from rest_framework.exceptions import MethodNotAllowed
from rest_framework.views import APIView
from rest_framework.response import Response
from core.contact_quota import QuotaExceeded, contact_client_key, reserve_contact_submission
from core.mixins import ProtectCUDWithTokenMixin, retrieve_request_db_token, validate_request_session

from core.models import Affiliations, Contact, Experience, FooterStat, Project, Skills
from core.serializers import (
    AffiliationSerializer, ContactSerializer, ExperienceSerializer,
    FooterStatSerializer, ProjectSerializer, SkillsSerializer
)

import json
import logging
import re


logger = logging.getLogger(__name__)


def send_contact_email(contact):
    html_content = render_to_string('email.html', {'contact': contact})
    text_content = strip_tags(html_content)

    sent = send_mail(
        f'Website Contact: {contact.name}',
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[settings.DEFAULT_TO_EMAIL],
        message=text_content, html_message=html_content
    )

    if not sent:
        return
    contact.sent = True
    contact.date_sent = timezone.now()
    contact.save()


SMOKE_HEADER = "X-Elspeth-Smoke-Contact"


def smoke_contact_target():
    if (settings.DEPLOYMENT_ENV in ("review", "staging")
            and settings.EMAIL_BACKEND == "django.core.mail.backends.console.EmailBackend"):
        return f"{settings.DEPLOYMENT_ENV}-console"
    return None


class ContactViewSet(
        mixins.CreateModelMixin,
        mixins.ListModelMixin,
        viewsets.GenericViewSet):
    model = Contact
    serializer_class = ContactSerializer
    authentication_classes = []
    MAX_BODY_BYTES = 64 * 1024

    def options(self, request, *args, **kwargs):
        response = super().options(request, *args, **kwargs)
        target = smoke_contact_target()
        if target:
            response[SMOKE_HEADER] = target
        response["Cache-Control"] = "no-store"
        return response

    def create(self, request, *args, **kwargs):
        # Recheck on the worker handling the write, even after a successful preflight.
        target = request.headers.get(SMOKE_HEADER)
        if target is not None and target != smoke_contact_target():
            return Response({"detail": "Smoke contact disabled."}, status=status.HTTP_403_FORBIDDEN)
        try:
            body_size = int(request.META.get('CONTENT_LENGTH') or 0)
        except ValueError:
            return Response({'detail': 'Invalid request size.'}, status=status.HTTP_400_BAD_REQUEST)
        if body_size > self.MAX_BODY_BYTES:
            return Response({'detail': 'Contact form is too large.'}, status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE)
        serializer = self.get_serializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        try:
            contact, created = reserve_contact_submission(
                contact_client_key(request), request.headers.get("Idempotency-Key"), serializer,
            )
        except QuotaExceeded as error:
            return Response(
                {'detail': 'Contact form limit reached. Please try again later.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
                headers={'Retry-After': str(error.retry_after)},
            )
        except DatabaseError:
            logger.exception('Could not reserve a public contact submission')
            return Response({'detail': 'Contact form is temporarily unavailable.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        # Release the quota lock before contacting the mail provider. Only
        # the original request may send, even when delivery is still uncertain.
        if created:
            send_contact_email(contact)
        if not contact.sent:
            return Response({'detail': 'Delivery has not been confirmed.'}, status=status.HTTP_202_ACCEPTED)
        return Response({'message': "Success"})

    def list(self, request, *args, **kwargs):
        if not request.user.is_authenticated:
            return HttpResponseForbidden('Forbidden')
        queryset = self.get_queryset()
        return Response(
            self.get_serializer(queryset, many=True).data,
        )


RETIRED_EDITOR = 'This editor is retired. Copy your changes, then reopen /cms to edit the live site.'


class LegacyContentViewSet(ProtectCUDWithTokenMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """Keep historical reads for reconciliation and reject saves from old tabs."""

    http_method_names = ('get', 'head', 'options')

    def http_method_not_allowed(self, request, *args, **kwargs):
        raise MethodNotAllowed(request.method, detail=RETIRED_EDITOR)


class RetiredContentWrite(ProtectCUDWithTokenMixin, APIView):
    """Return JSON to old editors for URLs that have no archived read operation."""

    def http_method_not_allowed(self, request, *args, **kwargs):
        return Response({'detail': RETIRED_EDITOR}, status=status.HTTP_410_GONE)


class SkillViewSet(LegacyContentViewSet):
    model = Skills
    serializer_class = SkillsSerializer

    def list(self, request, *args, **kwargs):
        skills = self.model.objects.first()
        lookup = {}
        for field in self.model._meta.fields:
            if field.name in ('id', 'public_id'):
                continue
            regex = re.compile(r'(?<=_)([a-zA-Z])')

            def to_upper(matchobj):
                return matchobj.group(0).upper()
            replaced_lowercase = re.sub(regex, to_upper, field.name)
            replaced_lowercase = replaced_lowercase.replace('_', ' ')

            title_case_field = replaced_lowercase[0].upper(
            ) + replaced_lowercase[1:]
            lookup[field.name] = title_case_field
            lookup[title_case_field] = field.name
        return Response({
            'data': self.get_serializer(skills).data,
            'lookup': lookup
        })


class ProjectViewSet(LegacyContentViewSet):
    serializer_class = ProjectSerializer
    queryset = Project.objects.order_by('-uuid')


class PaginatedProjectViewSet(
    mixins.ListModelMixin,
    viewsets.GenericViewSet
):
    model = Project
    serializer_class = ProjectSerializer
    PAGE_SIZE = 4

    def get_queryset(self):
        return Project.objects.all().order_by('-uuid')

    def list(self, request, *args, **kwargs):
        if 'page' not in request.GET:
            return HttpResponseBadRequest('Page is required')
        try:
            int_page = int(request.GET.get('page'))
        except ValueError:
            return HttpResponseBadRequest('Page must be an integer')
        queryset = self.get_queryset()
        paginator = Paginator(queryset, self.PAGE_SIZE)
        page = paginator.page(int_page)
        return Response({
            'data': self.get_serializer(page, many=True).data,
            'pages': paginator.num_pages
        })


class FooterViewSet(
        mixins.ListModelMixin,
        viewsets.GenericViewSet):
    model = FooterStat
    serializer_class = FooterStatSerializer
    affiliation_class = AffiliationSerializer

    def get_queryset(self):
        return self.model.objects.all().order_by('id')

    def get_affiliation_queryset(self):
        return Affiliations.objects.all().order_by("id")

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        affiliation_qs = self.get_affiliation_queryset()
        response_data = {
            'stats': self.get_serializer(queryset, many=True).data,
            'affiliations': self.affiliation_class(affiliation_qs, many=True).data
        }
        return Response(response_data)


class AffiliationViewSet(mixins.RetrieveModelMixin, LegacyContentViewSet):
    serializer_class = AffiliationSerializer
    queryset = Affiliations.objects.order_by('id')


class ExperienceViewSet(mixins.RetrieveModelMixin, LegacyContentViewSet):
    serializer_class = ExperienceSerializer
    queryset = Experience.objects.all()

    def list(self, request, *args, **kwargs):
        return Response({
            category: self.get_serializer(self.get_queryset().filter(category=category), many=True).data
            for category, _ in Experience.CHOICES
        })


class Client(View):

    def get(self, request):
        return render(request, 'build/index.html', {})


class AuthenticatedClient(LoginRequiredMixin, View):
    redirect_field_name = 'redirect_to'
    login_url = '/login/'

    def get(self, request):
        return render(request, 'build/index.html', {})


# @require_POST
# def login_view(request):
#     data = json.loads(request.body)
#     username = data.get('username')
#     password = data.get('password')

#     if username is None or password is None:
#         return JsonResponse({'detail': 'Please provide username and password.'}, status=status.HTTP_400_BAD_REQUEST)

#     user = authenticate(username=username, password=password)

#     if user is None:
#         return JsonResponse({'detail': 'Invalid credentials.'}, status=status.HTTP_400_BAD_REQUEST)

#     login(request, user)
#     return JsonResponse({'detail': 'Successfully logged in.'})


def logout_view(request):
    token = retrieve_request_db_token(request)
    if token is None:
        return JsonResponse({'detail': 'You\'re not logged in.'}, status=status.HTTP_400_BAD_REQUEST)
    token.delete()
    return JsonResponse({'detail': 'Successfully logged out.'})


@ensure_csrf_cookie
def session_view(request, *, include_editor=False):
    token = retrieve_request_db_token(request)
    if token is None or not validate_request_session(request, refresh=True):
        return JsonResponse({'isAuthenticated': False})
    response = {'isAuthenticated': True}
    if include_editor:
        # Stable across token rotation, without exposing a database ID or credential.
        response['editorId'] = salted_hmac(
            'portfolio.draft-owner', str(token.user_id), algorithm='sha256',
        ).hexdigest()
    return JsonResponse(response)
