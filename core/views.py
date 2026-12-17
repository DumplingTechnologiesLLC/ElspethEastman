from uuid import UUID

from django.http.response import HttpResponseBadRequest, HttpResponseForbidden
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import JsonResponse
from django.db import DatabaseError
from django.db.models import Max
from django.db import transaction
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_POST
from django.shortcuts import render, get_object_or_404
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
from rest_framework.decorators import action
from rest_framework.response import Response
from core.contact_quota import QuotaExceeded, contact_client_key, reserve_contact_submission
from core.mixins import ProtectCUDWithTokenMixin, retrieve_request_db_token, validate_request_session

from core.models import Affiliations, Contact, Experience, FooterStat, Project, Skills
from core.serializers import (
    AffiliationSerializer, ContactSerializer, ExperienceSerializer, ExperienceCreationSerializer,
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


class ContactViewSet(
        mixins.CreateModelMixin,
        mixins.ListModelMixin,
        viewsets.GenericViewSet):
    model = Contact
    serializer_class = ContactSerializer
    authentication_classes = []
    MAX_BODY_BYTES = 64 * 1024

    def create(self, request, *args, **kwargs):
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


class SkillViewSet(
    ProtectCUDWithTokenMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet
):
    model = Skills
    serializer_class = SkillsSerializer

    def get_queryset(self):
        return self.model.objects.first()

    def put(self, request,):
        raise MethodNotAllowed('PUT', detail='Use Patch')

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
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
            'data': self.get_serializer(queryset).data,
            'lookup': lookup
        })

    def patch(self, request, *args, **kwargs):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        item = self.get_queryset()
        serializer = self.get_serializer(data=request.data, instance=item)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        item = serializer.save()
        return Response(self.get_serializer(item).data)


class ProjectViewSet(
        ProtectCUDWithTokenMixin,
        mixins.ListModelMixin,
        mixins.CreateModelMixin,
        mixins.UpdateModelMixin,
        mixins.DestroyModelMixin,
        viewsets.GenericViewSet):
    model = Project
    serializer_class = ProjectSerializer

    def get_queryset(self):
        return Project.objects.all().order_by('-uuid')

    @action(detail=False, methods=['PATCH'], name='Update a group of projects at once')
    @transaction.atomic
    def batch_update(self, request):
        if not isinstance(request.data, list):
            return Response({'error': 'Submit a list of projects.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            project_ids = [UUID(str(item['id'])) for item in request.data]
        except (KeyError, TypeError, ValueError):
            return Response({'error': 'Each project must have a valid ID.'}, status=status.HTTP_400_BAD_REQUEST)

        # Lock rows in a stable order so deletion and overlapping batches cannot
        # change the rows between validation and saving.
        projects = self.get_queryset().select_for_update().filter(public_id__in=project_ids).order_by('pk')
        projects_by_id = {project.public_id: project for project in projects}
        validated_serializers = []
        for item, project_id in zip(request.data, project_ids):
            project = projects_by_id.get(project_id)
            if project is None:
                return Response(
                    {'error': 'A project in this batch no longer exists.', 'id': item['id']},
                    status=status.HTTP_404_NOT_FOUND,
                )
            serializer = self.get_serializer(project, data=item)
            if not serializer.is_valid():
                return Response({
                    'error': 'There was a problem with your submission.',
                    'errors': serializer.errors,
                    'id': item.get('id')
                }, status=status.HTTP_400_BAD_REQUEST)
            validated_serializers.append(serializer)
        for serializer in validated_serializers:
            serializer.save()
        return Response({'message': 'Success, all projects updated'})

    def put(self, request,):
        raise MethodNotAllowed('PUT', detail='Use Patch')

    def destroy(self, request, pk):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        project = get_object_or_404(Project, public_id=pk)
        project.delete()
        return Response({'message': 'Success'})

    def create(self, request, *args, **kwargs):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        serializer = self.get_serializer(data=request.data)
        if not serializer.is_valid():
            return Response({
                'error': 'There was a problem with your submission',
                'errors': serializer.errors,
                'id': -1}, status=status.HTTP_400_BAD_REQUEST)
        project = serializer.save()
        project.uuid = Project.objects.aggregate(Max('uuid'))['uuid__max']
        project.save()
        return Response({'message': "Success", 'project': self.get_serializer(project).data})

    def patch(self, request, pk,):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        project = self.get_object(pk)
        serializer = self.get_serializer(project, data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        item = serializer.save()
        return Response(self.get_serializer(item).data)

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        return Response(self.get_serializer(queryset, many=True).data,)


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


class AffiliationViewSet(
    ProtectCUDWithTokenMixin,
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet
):
    serializer_class = AffiliationSerializer
    model = Affiliations

    def get_queryset(self):
        return Affiliations.objects.all().order_by("id")

    def put(self, request,):
        raise MethodNotAllowed('PUT', detail='Use Patch')

    def destroy(self, request, pk):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        project = get_object_or_404(Affiliations, public_id=pk)
        project.delete()
        return Response({'message': 'Success'})

    def create(self, request, *args, **kwargs):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        serializer = self.get_serializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        project = serializer.save()
        return Response(self.get_serializer(project).data)

    def patch(self, request, pk,):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        affiliation = get_object_or_404(Affiliations, public_id=pk)
        serializer = self.get_serializer(affiliation, data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        item = serializer.save()
        return Response(self.get_serializer(item).data)

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        return Response(self.get_serializer(queryset, many=True).data,)


class ExperienceViewSet(
        ProtectCUDWithTokenMixin,
        mixins.ListModelMixin,
        mixins.CreateModelMixin,
        mixins.RetrieveModelMixin,
        mixins.DestroyModelMixin,
        viewsets.GenericViewSet):
    serializer_class = ExperienceSerializer
    creation_serializer = ExperienceCreationSerializer
    model = Experience

    def get_queryset(self):
        groups = {}
        for choice in self.model.CHOICES:
            groups[choice[0]] = self.model.objects.filter(category=choice[0])
        return groups

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        serialized_groups = {}
        for category, qs in queryset.items():
            serialized_groups[category] = self.get_serializer(
                qs, many=True).data
        return Response(serialized_groups)

    def retrieve(self, request, pk=None):
        queryset = self.model.objects.all()
        exp = get_object_or_404(queryset, public_id=pk)
        serializer = self.get_serializer(exp)
        return Response(serializer.data)

    def patch(self, request, pk,):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        project = get_object_or_404(self.model, public_id=pk)
        serializer = self.creation_serializer(project, data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        item = serializer.save()
        return Response(data={'object': self.get_serializer(item).data}, status=status.HTTP_200_OK)

    def put(self, request,):
        raise MethodNotAllowed('PUT', detail='Use Patch')

    def destroy(self, request, pk):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        experience = get_object_or_404(self.model, public_id=pk)
        experience.delete()
        return Response({'message': 'Success'})

    def create(self, request):
        # if not request.user.is_authenticated:
        #     return Response({'message': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        data = request.data
        serializer = self.creation_serializer(data=data)
        if serializer.is_valid():
            exp = serializer.save()
            return Response(data={"object": self.get_serializer(exp).data}, status=status.HTTP_200_OK)
        return Response(data=serializer.errors, status=status.HTTP_400_BAD_REQUEST)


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
