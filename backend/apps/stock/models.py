"""Modèles du stock : niveaux et mouvements."""
from django.db import models
from django.utils.translation import gettext_lazy as _


class StockLevel(models.Model):
    """Niveau de stock courant d'un produit, exprimé en bouteilles."""
    product = models.OneToOneField(
        "catalog.Product", on_delete=models.PROTECT, related_name="stock_level",
    )
    bottles = models.PositiveIntegerField(_("bouteilles en stock"), default=0)
    threshold_packs = models.PositiveIntegerField(
        _("seuil d'alerte (conditionnements)"), null=True, blank=True,
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "niveau de stock"
        verbose_name_plural = "niveaux de stock"
        constraints = [
            models.CheckConstraint(
                check=models.Q(bottles__gte=0),
                name="stock_level_bottles_non_negative",
            ),
        ]

    def __str__(self):
        return f"{self.product.reference} — {self.bottles} bouteilles"


class StockMovement(models.Model):
    """Grand livre des mouvements de stock (ajout seul)."""

    class Kind(models.TextChoices):
        RECEIPT = "RECEIPT", _("Entrée")
        OPENING = "OPENING", _("Stock d'ouverture")
        SALE = "SALE", _("Vente")
        BREAKAGE = "BREAKAGE", _("Casse")
        DAMAGED = "DAMAGED", _("Endommagé")
        LOSS = "LOSS", _("Perte")
        OTHER_OUT = "OTHER_OUT", _("Autre sortie")
        ADJUSTMENT_IN = "ADJUSTMENT_IN", _("Ajustement positif")
        ADJUSTMENT_OUT = "ADJUSTMENT_OUT", _("Ajustement négatif")
        CORRECTION = "CORRECTION", _("Correction")

    product = models.ForeignKey(
        "catalog.Product", on_delete=models.PROTECT, related_name="stock_movements",
    )
    kind = models.CharField(max_length=20, choices=Kind.choices, db_index=True)
    bottles_delta = models.IntegerField(_("variation en bouteilles"))
    units_per_pack = models.PositiveIntegerField(
        _("bouteilles par conditionnement au moment du mouvement"),
    )
    balance_after = models.PositiveIntegerField(_("solde après mouvement"))
    reason = models.CharField(max_length=255, blank=True, default="")
    source_type = models.CharField(max_length=30, blank=True, default="")
    source_id = models.CharField(max_length=64, blank=True, default="")
    reverses = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT,
        related_name="reversed_by",
    )
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="stock_movements_created",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "mouvement de stock"
        verbose_name_plural = "mouvements de stock"
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                check=~models.Q(bottles_delta=0),
                name="stock_movement_delta_non_zero",
            ),
            models.UniqueConstraint(
                fields=["source_type", "source_id", "product", "kind"],
                condition=~models.Q(source_type=""),
                name="stock_movement_source_unique",
            ),
            models.UniqueConstraint(
                fields=["product"],
                condition=models.Q(kind="OPENING"),
                name="stock_movement_single_opening",
            ),
            models.UniqueConstraint(
                fields=["reverses"],
                condition=models.Q(kind="CORRECTION"),
                name="stock_movement_single_correction_per_movement",
            ),
        ]
        indexes = [
            models.Index(fields=["product", "-created_at"]),
            models.Index(fields=["kind", "-created_at"]),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Un mouvement de stock ne peut pas être modifié.")
        if self.bottles_delta == 0:
            raise ValueError("La variation d'un mouvement ne peut pas être nulle.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Un mouvement de stock ne peut pas être supprimé.")




# Import en fin de fichier : enregistre les modèles d'inventaire.
from apps.stock.inventories import Inventory, InventoryLine  # noqa: E402,F401
from apps.stock.empties import (  # noqa: E402,F401
    ContainerType, ProductContainer, EmptyLevel, EmptyMovement, EmptyCount,
)
