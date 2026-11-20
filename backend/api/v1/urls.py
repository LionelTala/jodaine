from django.urls import path

from apps.core.views import HealthView

app_name = "v1"

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
]
