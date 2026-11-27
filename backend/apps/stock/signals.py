"""Signaux de l'application stock."""
from django.db.models.signals import post_save
from django.dispatch import receiver


@receiver(post_save, sender="catalog.Product")
def create_container_for_product(sender, instance, created, **kwargs):
    """Crée un ContainerType + ProductContainer à la création d'un produit
    exigeant un retour d'emballage, s'il n'en a pas déjà."""
    if not instance.empty_return_required:
        return
    from apps.stock.empties import ContainerType, ProductContainer
    if ProductContainer.objects.filter(product=instance).exists():
        return
    name = f"{instance.reference} — {instance.name}"
    container, _ = ContainerType.objects.get_or_create(name=name)
    ProductContainer.objects.create(product=instance, container_type=container)