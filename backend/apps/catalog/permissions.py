"""Permissions du catalogue, découvertes automatiquement par le registre."""
from apps.accounts.registry import register

register(
    "products.view",
    "Consulter le catalogue",
    module="products",
    module_label="Produits",
    description="Permet de consulter les marques, catégories et sous-catégories.",
    base=True,
)

register(
    "products.manage",
    "Gérer le catalogue (produits, prix, marques, catégories)",
    module="products",
    module_label="Produits",
    description="Permet de créer et modifier les marques et catégories.",
    base=False,
)
