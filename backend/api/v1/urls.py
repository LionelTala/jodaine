from django.urls import include, path

from apps.core.views import HealthView

urlpatterns = [
    path("health/", HealthView.as_view(), name="health"),
    path("auth/", include("apps.accounts.urls")),
    path("catalog/", include("apps.catalog.urls")),
    path("stock/", include("apps.stock.urls")),
    path("customers/", include("apps.customers.urls")),
    path("orders/", include("apps.orders.urls")),
    path("cash/", include("apps.cash.urls")),
    path("banking/", include("apps.banking.urls")),
    path("dashboard/", include("apps.dashboard.urls")),
    path("procurement/", include("apps.procurement.urls")),
    path("", include("apps.accounts.user_urls")),
]