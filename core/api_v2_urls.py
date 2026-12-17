"""Versioned session and contact boundaries used by the portfolio client."""
from django.urls import path
from core.accounts.views import login_view
from core.views import ContactViewSet, logout_view, session_view

app_name = 'core_v2'
urlpatterns = [
    path('session/', session_view, {'include_editor': True}, name='session'),
    path('session/login/', login_view, name='login'),
    path('session/logout/', logout_view, name='logout'),
    path('contact/', ContactViewSet.as_view({'post': 'create'}), name='contact'),
]
