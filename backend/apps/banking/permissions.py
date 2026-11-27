"""Permissions du module banque."""
from apps.accounts.registry import register

register(
    "banking.view",
    "Consulter les opérations bancaires",
    module="banking", module_label="Banque",
    description="Permet de consulter le compte, les transactions et le solde bancaire. Réservé aux administrateurs.",
    base=False,
)
register(
    "banking.create",
    "Créer des opérations bancaires",
    module="banking", module_label="Banque",
    description="Permet d''enregistrer des dépôts et des retraits.",
    base=False,
)
register(
    "banking.cancel",
    "Annuler des opérations bancaires",
    module="banking", module_label="Banque",
    description="Permet d''annuler une transaction bancaire et de créer la contre-opération.",
    base=False,
)
register(
    "banking.manage_account",
    "Gérer les informations du compte bancaire",
    module="banking", module_label="Banque",
    description="Permet de modifier les informations du compte bancaire unique.",
    base=False,
)
