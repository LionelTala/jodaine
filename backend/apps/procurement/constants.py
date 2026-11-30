"""Constantes du module approvisionnements."""
from django.conf import settings

HISTORY_DAYS = getattr(settings, "PROCUREMENT_HISTORY_DAYS", 30)
MIN_HISTORY_DAYS = 5
MIN_ORDERS = 3

HORIZON_DAYS = (7, 15, 30)
DEFAULT_HORIZON = 30

PRIORITY_RUPTURE = "rupture"
PRIORITY_BELOW = "below_threshold"
PRIORITY_NEAR = "near_threshold"
PRIORITY_SUFFICIENT = "sufficient"
PRIORITY_NO_THRESHOLD = "no_threshold"

PRIORITY_LABELS = {
    PRIORITY_RUPTURE: "Rupture",
    PRIORITY_BELOW: "Sous le seuil",
    PRIORITY_NEAR: "Proche du seuil",
    PRIORITY_SUFFICIENT: "Suffisamment approvisionné",
    PRIORITY_NO_THRESHOLD: "Seuil non configuré",
}

NEAR_THRESHOLD_RATIO = 1.5
