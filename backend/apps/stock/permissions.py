"""Permissions du module stock, découvertes par le registre."""
from apps.accounts.registry import register

register(
    "stock.view",
    "Consulter les stocks et les alertes",
    module="stock", module_label="Stock",
    description="Permet de consulter les niveaux de stock et les alertes.",
    base=False,
)
register(
    "stock.receive",
    "Enregistrer les entrées",
    module="stock", module_label="Stock",
    description="Permet d'enregistrer les entrées de stock.",
    base=False,
)
register(
    "stock.issue",
    "Enregistrer les sorties (casse, perte…)",
    module="stock", module_label="Stock",
    description="Permet d'enregistrer les sorties de stock.",
    base=False,
)
register(
    "stock.history",
    "Consulter les mouvements",
    module="stock", module_label="Stock",
    description="Permet de consulter l'historique des mouvements.",
    base=False,
)
register(
    "stock.thresholds",
    "Configurer les seuils d'alerte",
    module="stock", module_label="Stock",
    description="Permet de configurer les seuils d'alerte.",
    base=False,
)
register(
    "stock.adjust",
    "Ajustements, stock d'ouverture et corrections",
    module="stock", module_label="Stock",
    description="Permet d'effectuer des ajustements et corrections.",
    base=False,
)
register(
    "stock.inventory_start",
    "Lancer et saisir un inventaire",
    module="stock", module_label="Stock",
    description="Permet de créer, compter, soumettre et annuler un inventaire.",
    base=False,
)
register(
    "stock.inventory_validate",
    "Valider un inventaire",
    module="stock", module_label="Stock",
    description="Permet de valider, renvoyer en comptage et annuler un inventaire.",
    base=False,
)
register(
    "stock.empties_view",
    "Consulter les emballages vides",
    module="stock", module_label="Stock",
    description="Permet de consulter les emballages vides.",
    base=False,
)
register(
    "stock.empties_manage",
    "Gérer les emballages vides (ouverture, ajustements, comptages, types de contenant)",
    module="stock", module_label="Stock",
    description="Permet de gérer les emballages vides.",
    base=False,
)
