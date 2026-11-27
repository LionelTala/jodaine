"""Modèles Product et ProductPriceVersion."""
from django.db import models, transaction
from django.db.models import Q
from django.db.models.functions import Lower
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.catalog.models import Brand, Category, Subcategory


def format_volume(cl):
    """Formate une contenance en cl : < 100 cl => « 65 cl », sinon litres."""
    if cl is None:
        return ""
    if cl < 100:
        return f"{cl} cl"
    litres = cl / 100
    text = f"{litres:.2f}".rstrip("0").rstrip(".")
    return text.replace(".", ",") + " L"


class Product(models.Model):
    """Produit du catalogue."""

    reference = models.CharField(_("référence"), max_length=16, editable=False)
    name = models.CharField(_("nom"), max_length=200)
    brand = models.ForeignKey(Brand, on_delete=models.PROTECT, related_name="products")
    volume_cl = models.PositiveIntegerField(_("contenance (cl)"))
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="products")
    packaging_type = models.CharField(
        _("type de conditionnement"), max_length=16,
        choices=Category.PackagingType.choices,
    )
    subcategory = models.ForeignKey(
        Subcategory, on_delete=models.PROTECT, related_name="products",
    )
    units_per_pack = models.PositiveIntegerField(_("bouteilles par conditionnement"))
    empty_return_required = models.BooleanField(
        _("retour de contenant vide obligatoire"), default=False,
    )
    purchase_price_pack = models.PositiveIntegerField(_("prix d'achat du conditionnement"))
    sale_price_pack = models.PositiveIntegerField(_("prix de vente du conditionnement"))
    sale_price_half_pack = models.PositiveIntegerField(
        _("prix de vente du demi-casier"), null=True, blank=True,
    )
    sale_price_unit = models.PositiveIntegerField(_("prix de vente de la bouteille"))
    is_active = models.BooleanField(_("actif"), default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="products_created",
    )

    class Meta:
        verbose_name = "produit"
        verbose_name_plural = "produits"
        ordering = ["category__name", "subcategory__reference_price", "name"]
        constraints = [
            models.UniqueConstraint(
                "category", "brand", Lower("name"), "volume_cl", "units_per_pack",
                name="catalog_product_unique_signature",
            ),
            models.CheckConstraint(
                check=Q(purchase_price_pack__gt=0)
                & Q(sale_price_pack__gt=0)
                & Q(sale_price_unit__gt=0),
                name="catalog_product_positive_prices",
            ),
        ]

    @property
    def pack_label(self):
        return "Casier" if self.packaging_type == Category.PackagingType.CRATE else "Carton"

    @property
    def sells_half_pack(self):
        return self.packaging_type == Category.PackagingType.CRATE

    @property
    def has_stock_history(self):
        """Indique si le produit a des mouvements de stock.

        Retourne vrai dès qu'au moins un mouvement de stock existe pour ce
        produit. Import paresseux pour éviter une dépendance circulaire.
        """
        from apps.stock.services import has_any_movement
        return has_any_movement(self)

    def _next_reference(self):
        prefix = self.category.code
        existing = (
            Product.objects.filter(reference__istartswith=f"{prefix}-")
            .values_list("reference", flat=True)
        )
        max_num = 0
        for ref in existing:
            try:
                num = int(ref.split("-", 1)[1])
                if num > max_num:
                    max_num = num
            except (IndexError, ValueError):
                continue
        return f"{prefix}-{max_num + 1:04d}"

    def save(self, *args, **kwargs):
        if self.name:
            self.name = " ".join(self.name.split())
        if self.units_per_pack is None or self.units_per_pack < 2:
            raise ValueError("Le nombre de bouteilles par conditionnement doit être au moins 2.")
        if self.volume_cl is None or self.volume_cl < 1:
            raise ValueError("La contenance doit être un entier supérieur ou égal à 1.")

        is_new = self.pk is None
        if is_new:
            with transaction.atomic():
                Category.objects.select_for_update().get(pk=self.category_id)
                if not self.reference:
                    self.reference = self._next_reference()
                self.subcategory = Subcategory.for_price(
                    self.category, self.sale_price_pack, self.packaging_type,
                )
                super().save(*args, **kwargs)
        else:
            old = Product.objects.filter(pk=self.pk).values(
                "category_id", "reference", "packaging_type",
                "units_per_pack", "empty_return_required",
            ).first()
            if old:
                if old["category_id"] != self.category_id:
                    raise ValueError("La catégorie d'un produit ne peut pas être modifiée.")
                if self.reference != old["reference"]:
                    raise ValueError("La référence d'un produit ne peut pas être modifiée.")
                if old["packaging_type"] != self.packaging_type:
                    raise ValueError("Le type de conditionnement d'un produit ne peut pas être modifié.")
                if self.has_stock_history:
                    if old["units_per_pack"] != self.units_per_pack:
                        raise ValueError(
                            "Ce produit a déjà des mouvements de stock : ce champ ne peut plus être modifié."
                        )
                    if old["empty_return_required"] != self.empty_return_required:
                        raise ValueError(
                            "Ce produit a déjà des mouvements de stock : ce champ ne peut plus être modifié."
                        )
            self.subcategory = Subcategory.for_price(
                self.category, self.sale_price_pack, self.packaging_type,
            )
            super().save(*args, **kwargs)

        # Affectation automatique au type de contenant (par marque).
        # Import paresseux pour éviter la dépendance circulaire catalog -> stock.
        self._sync_product_container()

    def _sync_product_container(self):
        """Affecte/met à jour le ProductContainer selon la marque du produit.

        Règles :
        - empty_return_required=True et packaging_type=CRATE
          -> ContainerType nommé d'après la marque, ProductContainer créé/mis à jour.
        - sinon -> ProductContainer supprimé s'il existe.
        """
        from apps.catalog.models import Category
        from apps.stock.empties import ContainerType, ProductContainer

        requires_return = (
            self.empty_return_required
            and self.packaging_type == Category.PackagingType.CRATE
        )
        if requires_return:
            brand_name = (self.brand.name or "").strip() if self.brand_id else ""
            if not brand_name:
                return
            ct, _created = ContainerType.objects.get_or_create(name=brand_name)
            ProductContainer.objects.update_or_create(
                product=self, defaults={"container_type": ct},
            )
        else:
            ProductContainer.objects.filter(product=self).delete()

    @property
    def formats(self):
        pack_label = self.pack_label
        result = [{
            "code": "PACK",
            "label": pack_label,
            "bottles": self.units_per_pack,
            "sale_price": self.sale_price_pack,
        }]
        if self.sells_half_pack:
            result.append({
                "code": "HALF",
                "label": "Demi-casier",
                "bottles": self.units_per_pack // 2,
                "sale_price": self.sale_price_half_pack,
            })
        result.append({
            "code": "UNIT",
            "label": "Bouteille",
            "bottles": 1,
            "sale_price": self.sale_price_unit,
        })
        return result

    def __str__(self):
        return f"{self.reference} — {self.name}"


class ProductPriceVersion(models.Model):
    """Version tarifaire d'un produit (ajout seul)."""
    product = models.ForeignKey(
        Product, on_delete=models.PROTECT, related_name="versions",
    )
    purchase_price_pack = models.PositiveIntegerField()
    sale_price_pack = models.PositiveIntegerField()
    sale_price_half_pack = models.PositiveIntegerField(null=True, blank=True)
    sale_price_unit = models.PositiveIntegerField()
    units_per_pack = models.PositiveIntegerField()
    subcategory = models.ForeignKey(Subcategory, on_delete=models.PROTECT)
    effective_from = models.DateTimeField(default=timezone.now, editable=False)
    changed_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
    )
    note = models.CharField(max_length=200, blank=True, default="")

    class Meta:
        verbose_name = "version tarifaire"
        verbose_name_plural = "versions tarifaires"
        ordering = ["-effective_from", "-id"]
        indexes = [models.Index(fields=["product", "-effective_from"])]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Une version tarifaire ne peut pas être modifiée.")
        if self.purchase_price_pack is None or self.purchase_price_pack <= 0:
            raise ValueError("Prix d'achat invalide.")
        if self.sale_price_pack is None or self.sale_price_pack <= 0:
            raise ValueError("Prix de vente du conditionnement invalide.")
        if self.sale_price_unit is None or self.sale_price_unit <= 0:
            raise ValueError("Prix de vente de la bouteille invalide.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Une version tarifaire ne peut pas être supprimée.")