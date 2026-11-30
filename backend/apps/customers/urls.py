from django.urls import path

from apps.customers import views

urlpatterns = [
    path("", views.customers_view, name="customers-list"),
    path("<int:customer_id>/", views.customer_detail_view, name="customers-detail"),
    path("<int:customer_id>/history/", views.customer_history_view, name="customers-history"),
    path("<int:customer_id>/statistics/", views.customer_statistics_view, name="customers-statistics"),
    path("<int:customer_id>/orders/", views.customer_orders_view, name="customers-orders"),
]
