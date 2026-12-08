from django.urls import path

from apps.orders import views

urlpatterns = [
    path("", views.orders_view, name="orders-list"),
    path("<int:order_id>/", views.order_detail_view, name="orders-detail"),
    path("<int:order_id>/history/", views.order_history_view, name="orders-history"),
    path(
        "by-customer/<int:customer_id>/",
        views.orders_by_customer_view, name="orders-by-customer",
    ),
    path(
        "<int:order_id>/pdf/<str:doc_type>/",
        views.order_pdf_view, name="orders-pdf",
    ),
    path("<int:order_id>/cancel/", views.order_cancel_view, name="orders-cancel"),
]
