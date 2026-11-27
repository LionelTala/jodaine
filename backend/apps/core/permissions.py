"""Permissions provisoires, à déplacer dans leurs modules respectifs."""
from apps.accounts.registry import register

 
# PROVISOIRE : sera déplacé dans apps.reports.permissions.
register(
    "reports.view",
    "Consulter les rapports financiers",
    module="reports",
    module_label="Rapports",
    description="Permet de consulter les rapports financiers.",
    base=False,
)
