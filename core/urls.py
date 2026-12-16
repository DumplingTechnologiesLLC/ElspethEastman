from portfolio.views.spa import RegisteredPageClient
from core.views import (
    Client, ContactViewSet, ExperienceViewSet, FooterViewSet,
    PaginatedProjectViewSet, ProjectViewSet, SkillViewSet,
    AffiliationViewSet, RetiredContentWrite, logout_view, session_view
)
from rest_framework.authtoken.views import obtain_auth_token
from rest_framework import routers
from django.urls import include, path
app_name = "core"

router = routers.DefaultRouter()
router.register(r"experience", ExperienceViewSet, basename="records")
router.register(r'contact-me', ContactViewSet, basename='contact-me')
router.register(r"footerstats", FooterViewSet, basename="footerstats")
router.register(r"affiliations", AffiliationViewSet, basename="affiliations")
router.register(r"skills", SkillViewSet, basename="skills")
router.register(r"projects/list", ProjectViewSet, basename="projects")
router.register(r"projects/paginated", PaginatedProjectViewSet,
                basename="projects-paginated")

urlpatterns = [
    path('cms/', Client.as_view(), name="client-cms-slash"),
    path('cms', Client.as_view(), name="client-cms"),
    path('login/', Client.as_view(), name="client-login-slash"),
    path('login', Client.as_view(), name="client-login"),
    path('api/session/', include([
        path('login/', obtain_auth_token, name="api-token"),
        path('logout/', logout_view, name='api-logout'),
        path('', session_view, name='api-session'),
    ])),
    path('api/projects/list/batch_update/', RetiredContentWrite.as_view()),
    path('api/projects/list/<uuid:pk>/', RetiredContentWrite.as_view()),
    path('api/skills/<uuid:pk>/', RetiredContentWrite.as_view()),
    path("api/", include(router.urls)),
    path('', Client.as_view(), name="client"),
    path('cms/<slug:slug>/', RegisteredPageClient.as_view(), name='registered-cms-slash'),
    path('cms/<slug:slug>', RegisteredPageClient.as_view(), name='registered-cms'),
    path('<slug:slug>/', RegisteredPageClient.as_view(), name='registered-page-slash'),
    path('<slug:slug>', RegisteredPageClient.as_view(), name='registered-page'),
]
