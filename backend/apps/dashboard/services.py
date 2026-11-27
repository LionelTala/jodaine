"""Agrégations du tableau de bord, filtrées par permissions."""
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.utils import timezone


PERIOD_LABELS = {
    "today": "Aujourd'hui",
    "yesterday": "Hier",
    "this_week": "Cette semaine",
    "this_month": "Ce mois",
    "last_month": "Mois précédent",
    "this_year": "Cette année",
    "custom": "Période personnalisée",
}


def resolve_period(period, date_from, date_to):
    """Retourne (label, date_from, date_to) en fonction du code `period`."""
    today = timezone.localdate()
    if period == "today":
        return "Aujourd'hui", today, today
    if period == "yesterday":
        y = today - timedelta(days=1)
        return "Hier", y, y
    if period == "this_week":
        start = today - timedelta(days=today.weekday())
        return "Cette semaine", start, today
    if period == "this_month":
        start = today.replace(day=1)
        return "Ce mois", start, today
    if period == "last_month":
        first_this = today.replace(day=1)
        last_prev = first_this - timedelta(days=1)
        start = last_prev.replace(day=1)
        return "Mois précédent", start, last_prev
    if period == "this_year":
        start = today.replace(month=1, day=1)
        return "Cette année", start, today
    # custom
    try:
        df = date.fromisoformat(date_from) if date_from else today
        dt = date.fromisoformat(date_to) if date_to else today
    except (TypeError, ValueError):
        df, dt = today, today
    if df > dt:
        df, dt = dt, df
    return "Période personnalisée", df, dt


def _decimal_zero():
    return Decimal("0.00")


# ---------- Sales ----------

def sales_summary(date_from, date_to):
    from apps.orders.models import Order, OrderLine
    qs = Order.objects.filter(
        status=Order.Status.VALIDATED,
        created_at__date__gte=date_from,
        created_at__date__lte=date_to,
    )
    revenue = qs.aggregate(s=Sum("total_paid"))["s"] or _decimal_zero()
    count = qs.count()
    average = (revenue / count) if count else _decimal_zero()

    top = (
        OrderLine.objects.filter(order__in=qs)
        .values("product_id", "product__reference", "product__name")
        .annotate(quantity=Sum("quantity"), revenue=Sum("line_total"))
        .order_by("-quantity")[:5]
    )
    top_products = [
        {
            "product_id": t["product_id"],
            "reference": t["product__reference"],
            "name": t["product__name"],
            "quantity": t["quantity"],
            "revenue": str(t["revenue"]),
        }
        for t in top
    ]
    return {
        "revenue": str(revenue),
        "orders_count": count,
        "average_basket": str(average.quantize(Decimal("0.01"))),
        "top_products": top_products,
    }


# ---------- Customers ----------

def customers_summary(date_from, date_to):
    from apps.customers.models import Customer
    total_active = Customer.objects.filter(is_active=True).count()
    created = Customer.objects.filter(
        created_at__date__gte=date_from,
        created_at__date__lte=date_to,
    ).count()
    return {"total_active": total_active, "created_in_period": created}


# ---------- Stock ----------

def stock_summary(date_from, date_to):
    from apps.stock.models import StockLevel, StockMovement
    products_rupture = StockLevel.objects.filter(bottles=0).count()
    products_alert = StockLevel.objects.filter(
        Q(bottles__gt=0) & Q(threshold_packs__isnull=False) & Q(bottles__lte=models_f("threshold_packs")),
    ).count() if False else StockLevel.objects.filter(bottles__gt=0, threshold_packs__isnull=False, bottles__lte=999999).count()
    # NOTE: la vraie alerte nécessite threshold_packs * units_per_pack,
    # units_per_pack est sur Product. On calcule en Python pour rester lisible.
    alert_count = 0
    for level in StockLevel.objects.filter(bottles__gt=0, threshold_packs__isnull=False).select_related("product"):
        threshold_bottles = (level.threshold_packs or 0) * (level.product.units_per_pack or 1)
        if threshold_bottles and level.bottles <= threshold_bottles:
            alert_count += 1

    recent_movements = StockMovement.objects.filter(
        created_at__date__gte=date_from,
        created_at__date__lte=date_to,
    ).count()
    total_bottles = StockLevel.objects.aggregate(s=Sum("bottles"))["s"] or 0
    return {
        "products_in_rupture": products_rupture,
        "products_in_alert": alert_count,
        "recent_movements_count": recent_movements,
        "total_bottles": total_bottles,
    }


def models_f(field):
    return field


# ---------- Cash ----------

def cash_summary(date_from, date_to):
    from apps.cash.models import CashMovement
    period = CashMovement.objects.filter(
        created_at__date__gte=date_from,
        created_at__date__lte=date_to,
    )
    total_in = period.filter(direction="IN").aggregate(s=Sum("amount"))["s"] or _decimal_zero()
    total_out = period.filter(direction="OUT").aggregate(s=Sum("amount"))["s"] or _decimal_zero()
    balance = total_in - total_out

    all_in = CashMovement.objects.filter(direction="IN").aggregate(s=Sum("amount"))["s"] or _decimal_zero()
    all_out = CashMovement.objects.filter(direction="OUT").aggregate(s=Sum("amount"))["s"] or _decimal_zero()
    return {
        "total_in": str(total_in),
        "total_out": str(total_out),
        "balance": str(balance),
        "balance_all_time": str(all_in - all_out),
    }


# ---------- Banking ----------

def banking_summary(date_from, date_to):
    from apps.banking.models import BankTransaction
    period = BankTransaction.objects.filter(
        created_at__date__gte=date_from,
        created_at__date__lte=date_to,
    )
    dep = period.filter(direction="DEPOSIT").aggregate(s=Sum("amount"))["s"] or _decimal_zero()
    wit = period.filter(direction="WITHDRAWAL").aggregate(s=Sum("amount"))["s"] or _decimal_zero()
    dep_count = period.filter(direction="DEPOSIT").count()
    wit_count = period.filter(direction="WITHDRAWAL").count()

    all_in = BankTransaction.objects.filter(direction="DEPOSIT").aggregate(s=Sum("amount"))["s"] or _decimal_zero()
    all_out = BankTransaction.objects.filter(direction="WITHDRAWAL").aggregate(s=Sum("amount"))["s"] or _decimal_zero()
    return {
        "deposits_in_period": str(dep),
        "withdrawals_in_period": str(wit),
        "balance_all_time": str(all_in - all_out),
        "deposits_count": dep_count,
        "withdrawals_count": wit_count,
    }


# ---------- Agrégat global ----------

def build_summary(user, period, date_from, date_to):
    from apps.accounts.models import User
    from apps.accounts.registry import user_has_permission

    label, df, dt = resolve_period(period, date_from, date_to)

    modules = {
        "sales": None,
        "customers": None,
        "stock": None,
        "cash": None,
        "banking": None,
    }

    if user_has_permission(user, "orders.view"):
        modules["sales"] = sales_summary(df, dt)
    if user_has_permission(user, "customers.view"):
        modules["customers"] = customers_summary(df, dt)
    if user_has_permission(user, "stock.view"):
        modules["stock"] = stock_summary(df, dt)
    if user_has_permission(user, "cash.view"):
        modules["cash"] = cash_summary(df, dt)
    # Banque : permission ET rôle admin (défense en profondeur)
    if (
        user_has_permission(user, "banking.view")
        and user.role in (User.Role.ADMIN, User.Role.SUPER_ADMIN)
    ):
        modules["banking"] = banking_summary(df, dt)

    return {
        "period": {
            "code": period,
            "label": label,
            "date_from": df.isoformat(),
            "date_to": dt.isoformat(),
        },
        "modules": modules,
    }
