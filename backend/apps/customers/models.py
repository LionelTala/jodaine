"""Modèles du module clients."""
from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.customers.validators import normalize_phone, validate_phone


class Customer(models.Model):
    """Client du dépôt (bar, restaurant, boutique, hôtel, particulier, autre)."""

    class CustomerType(models.TextChoices):
        BAR = "BAR", _("Bar")
        RESTAURANT = "RESTAURANT", _("Restaurant")
        BOUTIQUE = "BOUTIQUE", _("Boutique")
        HOTEL = "HOTEL", _("Hôtel")
        PARTICULIER = "PARTICULIER", _("Particulier")
        AUTRE = "AUTRE", _("Autre")

    name = models.CharField(_("nom"), max_length=200, db_index=True)
    customer_type = models.CharField(
        _("type de clientèle"), max_length=20,
        choices=CustomerType.choices, default=CustomerType.AUTRE, db_index=True,
    )
    contact_name = models.CharField(
        _("nom du contact"), max_length=150, blank=True, default="",
    )
    phone = models.CharField(_("téléphone"), max_length=30, db_index=True)
    phone_secondary = models.CharField(
        _("téléphone secondaire"), max_length=30, blank=True, default="",
    )
    city = models.CharField(_("ville"), max_length=100, db_index=True)
    district = models.CharField(
        _("quartier / localisation"), max_length=150, blank=True, default="",
    )
    address = models.TextField(_("adresse / indications"), blank=True, default="")
    notes = models.TextField(_("notes internes"), blank=True, default="")
    is_active = models.BooleanField(_("actif"), default=True, db_index=True)
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="customers_created",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "client"
        verbose_name_plural = "clients"
        ordering = ["name", "id"]
        indexes = [
            models.Index(fields=["customer_type", "is_active"]),
            models.Index(fields=["city", "is_active"]),
        ]

    def save(self, *args, **kwargs):
        # Normalisation légère des champs texte (espaces multiples réduits).
        for field in ("name", "contact_name", "phone", "phone_secondary", "city", "district"):
            val = getattr(self, field) or ""
            setattr(self, field, " ".join(val.split()))
        if self.phone:
            validate_phone(self.phone)
        if self.phone_secondary:
            validate_phone(self.phone_secondary)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name
