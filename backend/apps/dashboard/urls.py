from django.urls import path

from apps.dashboard import views

urlpatterns = [
    path("summary/", views.summary_view, name="dashboard-summary"),
]
