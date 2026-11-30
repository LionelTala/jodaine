"""Moteur de prévision des besoins d'approvisionnement.

Aucune écriture en base : lecture seule sur Product, StockLevel, Order,
OrderLine. Le PDF est généré à la volée (B1-C).
"""
import math
from datetime import timedelta
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone

from apps.procurement import constants


class ProcurementError(Exception):
    """Erreur métier approvisionnements, transformée en 400 par la vue."""

    def __init__(self, message, field=None):
        self.message = message
        self.field = field
        super().__init__(message)


# ---------- Priorité ----------

def _priority_for(stock_bottles, threshold_packs, units_per_pack, daily_avg):
    if threshold_packs is None or units_per_pack <= 0:
        return constants.PRIORITY_NO_THRESHOLD, None
    threshold_bottles = threshold_packs * units_per_pack
    if threshold_bottles <= 0:
        return constants.PRIORITY_NO_THRESHOLD, None
    if stock_bottles == 0:
        return constants.PRIORITY_RUPTURE, 0.0
    ratio = stock_bottles / threshold_bottles
    if ratio < 1:
        return constants.PRIORITY_BELOW, ratio
    if ratio < constants.NEAR_THRESHOLD_RATIO:
        return constants.PRIORITY_NEAR, ratio
    return constants.PRIORITY_SUFFICIENT, ratio


def _priority_order(priority):
    return {
        constants.PRIORITY_RUPTURE: 1,
        constants.PRIORITY_BELOW: 2,
        constants.PRIORITY_NEAR: 3,
        constants.PRIORITY_SUFFICIENT: 4,
        constants.PRIORITY_NO_THRESHOLD: 5,
    }.get(priority, 99)


# ---------- Historique ----------

def _sales_history(product, days):
    """Retourne (bottles_sold, orders_count, days_observed) sur la fenêtre."""
    from apps.orders.models import Order, OrderLine
    since = timezone.now() - timedelta(days=days)
    qs = OrderLine.objects.filter(
        product=product,
        order__status=Order.Status.VALIDATED,
        order__created_at__gte=since,
    )
    bottles_sold = 0
    for line in qs:
        bottles_sold += line.quantity * (line.units_per_pack_snapshot or 1)
    orders_count = qs.values("order_id").distinct().count()
    # Jours observés : nombre de jours distincts avec au moins une vente
    days_observed = qs.values("order__created_at__date").distinct().count()
    return bottles_sold, orders_count, days_observed


# ---------- Suggestion par produit ----------

def _build_suggestion(product, stock_level, horizon, history_days):
    stock_bottles = stock_level.bottles if stock_level else 0
    threshold_packs = stock_level.threshold_packs if stock_level else None
    units_per_pack = max(product.units_per_pack or 1, 1)

    bottles_sold, orders_count, days_observed = _sales_history(product, history_days)
    history_sufficient = (
        days_observed >= constants.MIN_HISTORY_DAYS
        and orders_count >= constants.MIN_ORDERS
    )

    if history_sufficient:
        daily_avg = bottles_sold / history_days
        forecast_demand = daily_avg * horizon
        need_bottles = forecast_demand - stock_bottles
        if need_bottles <= 0:
            recommended_packs = 0
        else:
            recommended_packs = math.ceil(need_bottles / units_per_pack)
    else:
        daily_avg = None
        forecast_demand = None
        need_bottles = None
        recommended_packs = 0

    priority, ratio = _priority_for(
        stock_bottles, threshold_packs, units_per_pack, daily_avg,
    )

    purchase_price = product.purchase_price_pack or 0
    estimated_cost = int(recommended_packs) * int(purchase_price)

    return {
        "product": {
            "id": product.pk,
            "reference": product.reference,
            "name": product.name,
            "brand": {"id": product.brand_id, "name": product.brand.name},
            "packaging_type": product.packaging_type,
            "packaging_type_label": product.pack_label,
            "units_per_pack": units_per_pack,
        },
        "stock_bottles": stock_bottles,
        "stock_packs": round(stock_bottles / units_per_pack, 2),
        "threshold_packs": threshold_packs,
        "threshold_bottles": (
            threshold_packs * units_per_pack if threshold_packs is not None else None
        ),
        "ratio": round(ratio, 4) if ratio is not None else None,
        "priority": priority,
        "priority_label": constants.PRIORITY_LABELS[priority],
        "daily_avg_bottles": round(daily_avg, 2) if daily_avg is not None else None,
        "forecast_demand_bottles": (
            round(forecast_demand, 2) if forecast_demand is not None else None
        ),
        "need_bottles": round(need_bottles, 2) if need_bottles is not None else None,
        "recommended_packs": recommended_packs,
        "history_sufficient": history_sufficient,
        "history_days_observed": days_observed,
        "catalogue_purchase_price_pack": int(purchase_price),
        "estimated_cost": estimated_cost,
    }


# ---------- Liste complète ----------

def build_suggestions(horizon, *, search=None, packaging_type=None,
                      priority_filter=None, history_days=None):
    """Retourne la liste des suggestions triées par priorité."""
    from apps.catalog.products import Product
    from apps.stock.models import StockLevel

    if horizon not in constants.HORIZON_DAYS:
        raise ProcurementError("Horizon invalide.", field="horizon")

    days = history_days or constants.HISTORY_DAYS

    qs = Product.objects.filter(is_active=True).select_related("brand")
    if packaging_type in ("CRATE", "CARTON"):
        qs = qs.filter(packaging_type=packaging_type)

    if search:
        from django.db.models import Q
        for word in search.split():
            qs = qs.filter(
                Q(reference__icontains=word)
                | Q(name__icontains=word)
                | Q(brand__name__icontains=word)
            )

    stock_map = {
        sl.product_id: sl for sl in StockLevel.objects.filter(product_id__in=qs.values("pk"))
    }

    suggestions = []
    for product in qs:
        s = _build_suggestion(product, stock_map.get(product.pk), horizon, days)
        if priority_filter and s["priority"] != priority_filter:
            continue
        suggestions.append(s)

    # Tri : priorité puis ratio croissant (sauf no_threshold : daily_avg décroissant)
    def sort_key(s):
        po = _priority_order(s["priority"])
        if s["priority"] == constants.PRIORITY_NO_THRESHOLD:
            return (po, -float(s["daily_avg_bottles"] or 0))
        return (po, float(s["ratio"]) if s["ratio"] is not None else 999.0)

    suggestions.sort(key=sort_key)
    return suggestions, days
