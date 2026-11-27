"""Données initiales : trois catégories (Bières, Jus, Eaux)."""
from django.db import migrations


def seed(apps, schema_editor):
    Category = apps.get_model("catalog", "Category")
    Category.objects.get_or_create(
        code="BIE",
        defaults={"name": "Bières", "packaging_type": "CRATE"},
    )
    Category.objects.get_or_create(
        code="JUS",
        defaults={"name": "Jus", "packaging_type": "CARTON"},
    )
    Category.objects.get_or_create(
        code="EAU",
        defaults={"name": "Eaux", "packaging_type": "CARTON"},
    )


def noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("catalog", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed, noop),
    ]