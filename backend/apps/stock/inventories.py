"""Modèles et services des inventaires physiques."""
from django.db import models, transaction
from django.utils.translation import gettext_lazy as _

from apps.catalog.models import Category, Product


class Inventory(models.Model):
    """Inventaire physique."""

    class Status(models.TextChoices):
        DRAFT = "DRAFT", _("Brouillon")
        IN_PROGRESS = "IN_PROGRESS", _("En cours")
        TO_VALIDATE = "TO_VALIDATE", _("À valider")
        VALIDATED = "VALIDATED", _("Validé")
        CANCELLED = "CANCELLED", _("Annulé")

    reference = models.CharField(_("référence"), max_length=16, unique=True, editable=False)
    status = models.CharField(
        _("statut"), max_length=16, choices=Status.choices,
        default=Status.DRAFT, db_index=True,
    )
    category = models.ForeignKey(
        Category, null=True, blank=True, on_delete=models.PROTECT,
        related_name="inventories",
    )
    note = models.CharField(_("note"), max_length=255, blank=True, default="")
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="inventories_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    submitted_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="inventories_submitted",
    )
    submitted_at = models.DateTimeField(null=True, blank=True)
    validated_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="inventories_validated",
    )
    validated_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="inventories_cancelled",
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancel_reason = models.CharField(max_length=255, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "inventaire"
        verbose_name_plural = "inventaires"
        ordering = ["-created_at", "-id"]

    @property
    def is_editable(self):
        return self.status in (self.Status.DRAFT, self.Status.IN_PROGRESS, self.Status.TO_VALIDATE)

    def save(self, *args, **kwargs):
        if self.pk is not None:
            old = Inventory.objects.filter(pk=self.pk).values("status").first()
            if old and old["status"] in (self.Status.VALIDATED, self.Status.CANCELLED):
                raise ValueError("Un inventaire validé ou annulé ne peut plus être modifié.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Un inventaire ne peut pas être supprimé.")

    def __str__(self):
        return self.reference


class InventoryLine(models.Model):
    """Ligne d'inventaire : un produit compté (ou non)."""
    inventory = models.ForeignKey(
        Inventory, on_delete=models.PROTECT, related_name="lines",
    )
    product = models.ForeignKey(
        Product, on_delete=models.PROTECT, related_name="inventory_lines",
    )
    excluded = models.BooleanField(default=False)
    units_per_pack = models.PositiveIntegerField(default=1)
    theoretical_bottles = models.PositiveIntegerField(null=True, blank=True)
    counted_packs = models.PositiveIntegerField(null=True, blank=True)
    counted_loose_bottles = models.PositiveIntegerField(null=True, blank=True)
    counted_total_bottles = models.PositiveIntegerField(null=True, blank=True)
    variance_bottles = models.IntegerField(null=True, blank=True)
    justification = models.CharField(max_length=255, blank=True, default="")
    counted_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="inventory_lines_counted",
    )
    counted_at = models.DateTimeField(null=True, blank=True)
    adjustment_movement = models.ForeignKey(
        "stock.StockMovement", null=True, blank=True, on_delete=models.PROTECT,
        related_name="inventory_lines",
    )

    class Meta:
        verbose_name = "ligne d'inventaire"
        verbose_name_plural = "lignes d'inventaire"
        ordering = ["product__name"]
        constraints = [
            models.UniqueConstraint(
                fields=["inventory", "product"],
                name="stock_inventoryline_unique_product",
            ),
        ]

    @property
    def is_counted(self):
        return self.counted_at is not None

    def save(self, *args, **kwargs):
        if self.pk is not None:
            inv = self.inventory
            if inv.status in (Inventory.Status.VALIDATED, Inventory.Status.CANCELLED):
                raise ValueError("Un inventaire validé ou annulé ne peut plus être modifié.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Une ligne d'inventaire ne peut pas être supprimée.")
