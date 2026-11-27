"""Permissions du module clients."""
from apps.accounts.registry import register

register(
    "customers.view",
    "Consulter les clients",
    module="customers", module_label="Clients",
    description="Permet de consulter la liste et le détail des clients.",
    base=False,
)
register(
    "customers.manage",
    "Gérer les clients",
    module="customers", module_label="Clients",
    description="Permet de créer, modifier, activer et désactiver un client.",
    base=False,
)
