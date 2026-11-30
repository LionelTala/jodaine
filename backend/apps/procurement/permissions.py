"""Permissions du module approvisionnements."""
from apps.accounts.registry import register

register(
    "procurement.view",
    "Consulter les suggestions d''approvisionnement",
    module="procurement", module_label="Approvisionnements",
    description="Permet de consulter les produits à réapprovisionner et les prévisions.",
    base=False,
)
register(
    "procurement.create",
    "Générer un bon de commande d''approvisionnement",
    module="procurement", module_label="Approvisionnements",
    description="Permet de générer un bon de commande PDF pour l''approvisionnement.",
    base=False,
)
