from django.urls import path

from apps.procurement import views

urlpatterns = [
    path("order/pdf/", views.order_pdf_view, name="procurement-order-pdf"),
    path("suggestions/", views.suggestions_view, name="procurement-suggestions"),

]
