from django.urls import path

from apps.customers import views

urlpatterns = [
    path("", views.customers_view, name="customers-list"),
    path("<int:customer_id>/", views.customer_detail_view, name="customers-detail"),
    path("<int:customer_id>/history/", views.customer_history_view, name="customers-history"),
]
