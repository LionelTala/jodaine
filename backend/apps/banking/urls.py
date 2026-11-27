from django.urls import path

from apps.banking import views

urlpatterns = [
    path("account/", views.account_view, name="banking-account"),
    path("transactions/", views.transactions_view, name="banking-transactions"),
    path("transactions/<int:transaction_id>/", views.transaction_detail_view, name="banking-transaction-detail"),
    path("transactions/<int:transaction_id>/attachment/", views.attachment_view, name="banking-transaction-attachment"),
    path("transactions/deposit/", views.deposit_create_view, name="banking-deposit"),
    path("transactions/withdrawal/", views.withdrawal_create_view, name="banking-withdrawal"),
    path("transactions/<int:transaction_id>/cancel/", views.transaction_cancel_view, name="banking-transaction-cancel"),
    path("summary/", views.summary_view, name="banking-summary"),
    path("report/pdf/", views.report_pdf_view, name="banking-report-pdf"),
]
