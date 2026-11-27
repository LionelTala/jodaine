"""Permissions du module caisse."""
from apps.accounts.registry import register

register(
    "cash.view",
    "Consulter la caisse",
    module="cash", module_label="Caisse",
    description="Permet de consulter les mouvements et le solde de caisse.",
    base=False,
)
register(
    "cash.manage",
    "Gérer la caisse (entrées et dépenses)",
    module="cash", module_label="Caisse",
    description="Permet d''enregistrer des entrées et des dépenses manuelles.",
    base=False,
)
register(
    "cash.cancel",
    "Annuler des mouvements de caisse",
    module="cash", module_label="Caisse",
    description="Permet d''annuler un mouvement de caisse et de créer la contre-opération.",
    base=False,
)
