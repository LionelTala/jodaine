"""Modèles du catalogue : marques, catégories, sous-catégories."""
from django.db import models, transaction
from django.db.models import Q
from django.db.models.functions import Lower
from django.utils.translation import gettext_lazy as _

NBSP = "\u00a0"


def format_fcfa(amount):
    """Formate un entier en FCFA avec espaces insécables."""
    if amount is None:
        return ""
    return f"{int(amount):,}".replace(",", NBSP) + NBSP + "FCFA"


class Brand(models.Model):
    """Marque de boissons."""
    name = models.CharField(_("nom"), max_length=150)
    is_active = models.BooleanField(_("active"), default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "marque"
        verbose_name_plural = "marques"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(Lower("name"), name="catalog_brand_name_ci_unique"),
        ]

    def save(self, *args, **kwargs):
        if self.name:
            self.name = " ".join(self.name.split())
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class Category(models.Model):
    """Catégorie de boissons (Bières, Jus, Eaux…)."""

    class PackagingType(models.TextChoices):
        CRATE = "CRATE", _("Casier")
        CARTON = "CARTON", _("Carton")

    name = models.CharField(_("nom"), max_length=150)
    code = models.CharField(_("code"), max_length=4)
    packaging_type = models.CharField(
        _("type de conditionnement par défaut"),
        max_length=16,
        choices=PackagingType.choices,
    )
    allow_mixed_packaging = models.BooleanField(
        _("autorise des conditionnements mixtes"), default=False,
    )
    is_active = models.BooleanField(_("active"), default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "catégorie"
        verbose_name_plural = "catégories"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(Lower("name"), name="catalog_category_name_ci_unique"),
            models.UniqueConstraint(Lower("code"), name="catalog_category_code_ci_unique"),
        ]

    def save(self, *args, **kwargs):
        if self.name:
            self.name = " ".join(self.name.split())
        if self.pk is not None:
            old = Category.objects.filter(pk=self.pk).values("code", "packaging_type").first()
            if old:
                if old["code"] != self.code:
                    raise ValueError("Le code d'une catégorie ne peut pas être modifié.")
                if old["packaging_type"] != self.packaging_type:
                    raise ValueError(
                        "Le type de conditionnement par défaut d'une catégorie ne peut pas être modifié."
                    )
        super().save(*args, **kwargs)

    @property
    def pack_label(self):
        return "Casier" if self.packaging_type == self.PackagingType.CRATE else "Carton"

    @property
    def sells_half_pack(self):
        return self.packaging_type == self.PackagingType.CRATE

    def __str__(self):
        return self.name


class Subcategory(models.Model):
    """Sous-catégorie : une catégorie + un type de conditionnement + un prix."""
    category = models.ForeignKey(
        Category, on_delete=models.PROTECT, related_name="subcategories",
    )
    packaging_type = models.CharField(
        _("type de conditionnement"), max_length=16,
        choices=Category.PackagingType.choices,
    )
    reference_price = models.PositiveIntegerField(_("prix de référence"))
    name = models.CharField(_("nom"), max_length=150, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "sous-catégorie"
        verbose_name_plural = "sous-catégories"
        ordering = ["category", "packaging_type", "reference_price"]
        constraints = [
            models.UniqueConstraint(
                fields=["category", "packaging_type", "reference_price"],
                name="catalog_subcategory_category_pack_price_unique",
            ),
        ]

    @staticmethod
    def _pack_label(packaging_type):
        return "Casier" if packaging_type == Category.PackagingType.CRATE else "Carton"

    def save(self, *args, **kwargs):
        if self.reference_price is not None and self.reference_price <= 0:
            raise ValueError("Le prix de référence doit être un entier strictement positif.")
        if self.packaging_type:
            self.name = f"{self._pack_label(self.packaging_type)} à {format_fcfa(self.reference_price)}"
        super().save(*args, **kwargs)

    @classmethod
    def for_price(cls, category, price, packaging_type=None):
        """Retourne la sous-catégorie existante ou la crée.

        `packaging_type` est optionnel : par défaut, celui de la catégorie.
        """
        price = int(price)
        if price <= 0:
            raise ValueError("Le prix de référence doit être un entier strictement positif.")
        if packaging_type is None:
            packaging_type = category.packaging_type
        label = cls._pack_label(packaging_type)
        with transaction.atomic():
            obj, _created = cls.objects.get_or_create(
                category=category, packaging_type=packaging_type, reference_price=price,
                defaults={"name": f"{label} à {format_fcfa(price)}"},
            )
        return obj

    def __str__(self):
        return self.name

    def __str__(self):
        return self.name


# Import en fin de fichier : enregistre Product et ProductPriceVersion
# auprès de l'application catalog sans import circulaire.
from apps.catalog.products import Product, ProductPriceVersion  # noqa: E402,F401

