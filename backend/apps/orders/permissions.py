"""Permissions du module commandes."""
from apps.accounts.registry import register

register(
    "orders.view",
    "Consulter les commandes",
    module="orders", module_label="Commandes",
    description="Permet de consulter la liste et le détail des commandes.",
    base=False,
)
register(
    "orders.create",
    "Créer des commandes",
    module="orders", module_label="Commandes",
    description="Permet de créer et valider des commandes.",
    base=False,
)
register(
    "orders.cancel",
    "Annuler des commandes",
    module="orders", module_label="Commandes",
    description="Permet d''annuler une commande validée et de restaurer le stock.",
    base=False,
)
