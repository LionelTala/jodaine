from django.urls import path

from apps.procurement import views

urlpatterns = [
    path("suggestions/", views.suggestions_view, name="procurement-suggestions"),
    path("order/pdf/", views.order_pdf_view, name="procurement-order-pdf"),
]
