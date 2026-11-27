from django.urls import path

from apps.cash import views

urlpatterns = [
    path("movements/", views.movements_view, name="cash-movements"),
    path("movements/<int:movement_id>/", views.movement_detail_view, name="cash-movement-detail"),
    path("movements/<int:movement_id>/attachment/", views.attachment_view, name="cash-movement-attachment"),
    path("movements/<int:movement_id>/cancel/", views.movement_cancel_view, name="cash-movement-cancel"),
    path("movements/in/", views.entry_create_view, name="cash-entry-create"),
    path("movements/out/", views.expense_create_view, name="cash-expense-create"),
    path("summary/", views.summary_view, name="cash-summary"),
    path("report/pdf/", views.report_pdf_view, name="cash-report-pdf"),
]
