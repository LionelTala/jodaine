"""Modèles du module commandes."""
from django.db import models
from django.utils.translation import gettext_lazy as _


class OrderSequence(models.Model):
    """Compteur annuel pour la génération des références de commande."""

    year = models.PositiveIntegerField(_("année"), unique=True)
    last_value = models.PositiveIntegerField(_("dernière valeur"), default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "séquence de commande"
        verbose_name_plural = "séquences de commande"

    def __str__(self):
        return f"{self.year} — {self.last_value}"


class Order(models.Model):
    """Commande validée (statut et paiement fixés à la création)."""

    class Status(models.TextChoices):
        VALIDATED = "VALIDATED", _("Validée")
        CANCELLED = "CANCELLED", _("Annulée")

    class PaymentStatus(models.TextChoices):
        PAID = "PAID", _("Payée")
        REFUNDED = "REFUNDED", _("Remboursée")

    reference = models.CharField(_("référence"), max_length=30, unique=True, db_index=True)
    customer = models.ForeignKey(
        "customers.Customer", on_delete=models.PROTECT, related_name="orders",
    )
    status = models.CharField(
        _("statut"), max_length=20, choices=Status.choices, default=Status.VALIDATED,
    )
    payment_status = models.CharField(
        _("statut de paiement"), max_length=20, choices=PaymentStatus.choices,
        default=PaymentStatus.PAID,
    )
    payment_recorded_at = models.DateTimeField(_("paiement enregistré le"))
    payment_recorded_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="orders_payment_recorded",
    )
    total_catalogue = models.DecimalField(
        _("total catalogue"), max_digits=12, decimal_places=2, default=0,
    )
    total_discount = models.DecimalField(
        _("remise totale"), max_digits=12, decimal_places=2, default=0,
    )
    total_paid = models.DecimalField(
        _("total payé"), max_digits=12, decimal_places=2, default=0,
    )
    notes = models.TextField(_("notes"), blank=True, default="")
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="orders_created",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "commande"
        verbose_name_plural = "commandes"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["customer", "-created_at"]),
            models.Index(fields=["-created_at"]),
            models.Index(fields=["reference"]),
        ]
        constraints = [
            models.CheckConstraint(
                check=models.Q(status__in=["VALIDATED", "CANCELLED"]),
                name="order_status_valid",
            ),
            models.CheckConstraint(
                check=models.Q(payment_status__in=["PAID", "REFUNDED"]),
                name="order_payment_valid",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            old = Order.objects.filter(pk=self.pk).values("status", "payment_status").first()
            if old:
                if old["status"] == "VALIDATED" and self.status == "CANCELLED":
                    pass # Transition autorisée
                elif old["status"] == "CANCELLED" and self.status == "CANCELLED":
                    pass # Déjà annulée
                elif old["status"] != self.status:
                    raise ValueError("Transition de statut non autorisée.")
                
                if old["payment_status"] == "PAID" and self.payment_status == "REFUNDED":
                    pass # Remboursement autorisé
                elif old["payment_status"] != self.payment_status and old["payment_status"] != "REFUNDED":
                    raise ValueError("Transition de paiement non autorisée.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Une commande ne peut pas être supprimée.")

    def __str__(self):
        return self.reference


class OrderLine(models.Model):
    """Ligne de commande avec snapshot tarifaire et de conditionnement."""

    class Format(models.TextChoices):
        PACK = "PACK", _("Conditionnement complet")
        HALF = "HALF", _("Demi-conditionnement")
        UNIT = "UNIT", _("Bouteille")

    order = models.ForeignKey(
        Order, on_delete=models.CASCADE, related_name="lines",
    )
    product = models.ForeignKey(
        "catalog.Product", on_delete=models.PROTECT, related_name="order_lines",
    )
    format = models.CharField(max_length=10, choices=Format.choices)
    quantity = models.PositiveIntegerField(_("quantité"))
    units_per_pack_snapshot = models.PositiveIntegerField(
        _("bouteilles par conditionnement (snapshot)"),
    )
    packaging_type_snapshot = models.CharField(
        _("type de conditionnement (snapshot)"), max_length=20,
    )
    catalogue_unit_price = models.DecimalField(
        _("prix catalogue unitaire"), max_digits=12, decimal_places=2,
    )
    applied_unit_price = models.DecimalField(
        _("prix appliqué unitaire"), max_digits=12, decimal_places=2,
    )
    unit_discount = models.DecimalField(
        _("remise unitaire"), max_digits=12, decimal_places=2, default=0,
    )
    line_catalogue_total = models.DecimalField(
        _("total catalogue ligne"), max_digits=12, decimal_places=2,
    )
    line_discount_total = models.DecimalField(
        _("remise totale ligne"), max_digits=12, decimal_places=2, default=0,
    )
    line_total = models.DecimalField(
        _("total ligne"), max_digits=12, decimal_places=2,
    )

    class Meta:
        verbose_name = "ligne de commande"
        verbose_name_plural = "lignes de commande"
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(
                check=models.Q(quantity__gt=0),
                name="order_line_quantity_positive",
            ),
            models.CheckConstraint(
                check=models.Q(applied_unit_price__gt=0),
                name="order_line_applied_price_positive",
            ),
            models.CheckConstraint(
                check=models.Q(unit_discount__gte=0),
                name="order_line_unit_discount_non_negative",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Une ligne de commande ne peut pas être modifiée.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Une ligne de commande ne peut pas être supprimée.")


class OrderLineEmptyReturn(models.Model):
    """Snapshot des retours d'emballages attendus pour une ligne."""

    order_line = models.ForeignKey(
        OrderLine, on_delete=models.CASCADE, related_name="empty_returns",
    )
    container_type = models.ForeignKey(
        "stock.ContainerType", on_delete=models.PROTECT,
        related_name="order_line_returns",
    )
    bottles_returned = models.PositiveIntegerField(_("bouteilles retournées"))

    class Meta:
        verbose_name = "retour d'emballage de ligne"
        verbose_name_plural = "retours d'emballage de ligne"

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Un retour d'emballage de ligne ne peut pas être modifié.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Un retour d'emballage de ligne ne peut pas être supprimé.")
