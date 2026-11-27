"""Modèles et services des emballages vides."""
from django.db import models, transaction
from django.db.models.functions import Lower
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.catalog.models import Product


class ContainerType(models.Model):
    """Type de contenant (bouteille vide)."""
    name = models.CharField(_("nom"), max_length=150)
    is_active = models.BooleanField(_("actif"), default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "type de contenant"
        verbose_name_plural = "types de contenant"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(Lower("name"), name="stock_containertype_name_ci_unique"),
        ]

    def save(self, *args, **kwargs):
        if self.name:
            self.name = " ".join(self.name.split())
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class ProductContainer(models.Model):
    """Lien produit -> type de contenant (OneToOne)."""
    product = models.OneToOneField(
        Product, on_delete=models.PROTECT, related_name="container",
    )
    container_type = models.ForeignKey(
        ContainerType, on_delete=models.PROTECT, related_name="products",
    )

    class Meta:
        verbose_name = "lien produit / contenant"
        verbose_name_plural = "liens produit / contenant"


class EmptyLevel(models.Model):
    """Niveau de bouteilles vides pour un type de contenant."""
    container_type = models.OneToOneField(
        ContainerType, on_delete=models.PROTECT, related_name="empty_level",
    )
    bottles = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "niveau d'emballages vides"
        verbose_name_plural = "niveaux d'emballages vides"
        constraints = [
            models.CheckConstraint(
                check=models.Q(bottles__gte=0),
                name="stock_emptylevel_bottles_non_negative",
            ),
        ]


class EmptyMovement(models.Model):
    """Grand livre des mouvements d'emballages vides (ajout seul)."""

    class Kind(models.TextChoices):
        OPENING = "OPENING", _("Solde d'ouverture")
        RETURN_FROM_CLIENT = "RETURN_FROM_CLIENT", _("Retour client")
        RETURNED_TO_SUPPLIER = "RETURNED_TO_SUPPLIER", _("Rendus au fournisseur")
        BREAKAGE = "BREAKAGE", _("Casse")
        ADJUSTMENT_IN = "ADJUSTMENT_IN", _("Ajustement positif")
        ADJUSTMENT_OUT = "ADJUSTMENT_OUT", _("Ajustement négatif")
        CORRECTION = "CORRECTION", _("Correction")

    container_type = models.ForeignKey(
        ContainerType, on_delete=models.PROTECT, related_name="movements",
    )
    kind = models.CharField(max_length=32, choices=Kind.choices, db_index=True)
    bottles_delta = models.IntegerField()
    balance_after = models.PositiveIntegerField()
    product = models.ForeignKey(
        Product, null=True, blank=True, on_delete=models.PROTECT,
        related_name="empty_movements",
    )
    reason = models.CharField(max_length=255, blank=True, default="")
    source_type = models.CharField(max_length=30, blank=True, default="")
    source_id = models.CharField(max_length=64, blank=True, default="")
    reverses = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT,
        related_name="reversed_by",
    )
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="empty_movements_created",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "mouvement d'emballages vides"
        verbose_name_plural = "mouvements d'emballages vides"
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(
                check=~models.Q(bottles_delta=0),
                name="stock_emptymovement_delta_non_zero",
            ),
            models.UniqueConstraint(
                fields=["source_type", "source_id", "product", "kind"],
                condition=~models.Q(source_type=""),
                name="stock_emptymovement_source_unique",
            ),
            models.UniqueConstraint(
                fields=["container_type"],
                condition=models.Q(kind="OPENING"),
                name="stock_emptymovement_single_opening",
            ),
            models.UniqueConstraint(
                fields=["reverses"],
                condition=models.Q(kind="CORRECTION"),
                name="stock_emptymovement_single_correction",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Un mouvement d'emballages vides ne peut pas être modifié.")
        if self.bottles_delta == 0:
            raise ValueError("La variation ne peut pas être nulle.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Un mouvement d'emballages vides ne peut pas être supprimé.")


class EmptyCount(models.Model):
    """Comptage ponctuel des emballages vides (immuable)."""
    container_type = models.ForeignKey(
        ContainerType, on_delete=models.PROTECT, related_name="counts",
    )
    theoretical_bottles = models.PositiveIntegerField()
    counted_bottles = models.PositiveIntegerField()
    variance_bottles = models.IntegerField()
    justification = models.CharField(max_length=255, blank=True, default="")
    movement = models.ForeignKey(
        EmptyMovement, null=True, blank=True, on_delete=models.PROTECT,
        related_name="counts",
    )
    counted_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="empty_counts",
    )
    counted_at = models.DateTimeField(default=timezone.now)

    class Meta:
        verbose_name = "comptage d'emballages vides"
        verbose_name_plural = "comptages d'emballages vides"
        ordering = ["-counted_at", "-id"]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Un comptage ne peut pas être modifié.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Un comptage ne peut pas être supprimé.")
