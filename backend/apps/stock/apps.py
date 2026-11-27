from django.apps import AppConfig
from django.db.models.signals import post_save


class StockConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.stock"
    label = "stock"
    verbose_name = "Stock"

    def ready(self):
        from apps.stock import signals  # noqa: F401