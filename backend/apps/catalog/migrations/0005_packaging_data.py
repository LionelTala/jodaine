"""Migration de données : packaging_type par produit et sous-catégorie."""
from django.db import migrations


def seed(apps, schema_editor):
    Category = apps.get_model("catalog", "Category")
    Product = apps.get_model("catalog", "Product")
    Subcategory = apps.get_model("catalog", "Subcategory")

    # Jus : autorise les conditionnements mixtes
    Category.objects.filter(code="JUS").update(allow_mixed_packaging=True)

    # Produits : récupérer le packaging_type de la catégorie
    for p in Product.objects.select_related("category").all():
        p.packaging_type = p.category.packaging_type
        if p.packaging_type == "CRATE":
            p.empty_return_required = True
        p.save(update_fields=["packaging_type", "empty_return_required"])

    # Sous-catégories : récupérer le packaging_type de la catégorie
    for s in Subcategory.objects.select_related("category").all():
        s.packaging_type = s.category.packaging_type
        s.save(update_fields=["packaging_type"])


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("catalog", "0004_product_packaging"),
    ]

    operations = [
        migrations.RunPython(seed, noop),
    ]