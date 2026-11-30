"""Services métier du module clients."""
from django.core.exceptions import ValidationError
from django.db import transaction

from apps.customers.models import Customer
from apps.customers.validators import normalize_phone, validate_phone


class CustomerError(Exception):
    """Erreur métier client, transformée en réponse 400 par la vue."""

    def __init__(self, message, field=None):
        self.message = message
        self.field = field
        super().__init__(message)


_TEXT_FIELDS = ("name", "contact_name", "city", "district", "address", "notes")


def _clean(data):
    """Normalise les champs texte d'un payload client."""
    cleaned = {}
    for field in _TEXT_FIELDS:
        if field in data:
            cleaned[field] = " ".join((data[field] or "").split())
    if "phone" in data:
        cleaned["phone"] = normalize_phone(data["phone"])
    if "phone_secondary" in data:
        cleaned["phone_secondary"] = normalize_phone(data["phone_secondary"])
    if "customer_type" in data:
        cleaned["customer_type"] = data["customer_type"]
    return cleaned


def _require_non_empty(cleaned, field, label):
    val = (cleaned.get(field) or "").strip()
    if not val:
        raise CustomerError(f"Le champ « {label} » est obligatoire.", field=field)
    return val


def create_customer(data, actor):
    """Crée un client. `data` contient au minimum name, phone, city."""
    cleaned = _clean(data)
    _require_non_empty(cleaned, "name", "nom")
    _require_non_empty(cleaned, "phone", "téléphone")
    _require_non_empty(cleaned, "city", "ville")
    try:
        validate_phone(cleaned["phone"])
    except ValidationError:
        raise CustomerError("Numéro de téléphone invalide.", field="phone")
    if cleaned.get("phone_secondary"):
        try:
            validate_phone(cleaned["phone_secondary"])
        except ValidationError:
            raise CustomerError("Numéro de téléphone secondaire invalide.", field="phone_secondary")
    with transaction.atomic():
        customer = Customer.objects.create(
            name=cleaned["name"],
            customer_type=cleaned.get("customer_type", Customer.CustomerType.AUTRE),
            contact_name=cleaned.get("contact_name", ""),
            phone=cleaned["phone"],
            phone_secondary=cleaned.get("phone_secondary", ""),
            city=cleaned["city"],
            district=cleaned.get("district", ""),
            address=cleaned.get("address", ""),
            notes=cleaned.get("notes", ""),
            created_by=actor if actor and actor.is_authenticated else None,
        )
    return customer


def update_customer(customer, data, actor):
    """Met à jour un client. Ne touche pas à `is_active` (via set_active)."""
    cleaned = _clean(data)
    if "name" in cleaned:
        _require_non_empty(cleaned, "name", "nom")
    if "phone" in cleaned:
        _require_non_empty(cleaned, "phone", "téléphone")
    if "city" in cleaned:
        _require_non_empty(cleaned, "city", "ville")
    if "phone" in cleaned:
        try:
            validate_phone(cleaned["phone"])
        except ValidationError:
            raise CustomerError("Numéro de téléphone invalide.", field="phone")
    if cleaned.get("phone_secondary"):
        try:
            validate_phone(cleaned["phone_secondary"])
        except ValidationError:
            raise CustomerError("Numéro de téléphone secondaire invalide.", field="phone_secondary")
    for field, value in cleaned.items():
        if field in ("name", "phone", "city"):
            setattr(customer, field, value)
        elif field in ("contact_name", "phone_secondary", "district", "address", "notes", "customer_type"):
            setattr(customer, field, value)
    customer.save()
    return customer


def set_active(customer, active, actor):
    """Active ou désactive un client. Ne supprime jamais la ligne."""
    customer.is_active = bool(active)
    customer.save(update_fields=["is_active", "updated_at"])
    return customer


# ---------- Statistiques individuelles (Mission 13) ----------

def _parse_date_range(date_from, date_to):
    """Retourne (start_dt, end_dt) aware dans le fuseau local, ou (None, None)."""
    from datetime import datetime, time
    from django.utils import timezone

    start_dt = end_dt = None
    if date_from:
        try:
            d = datetime.strptime(date_from, "%Y-%m-%d").date()
            start_dt = timezone.make_aware(
                datetime.combine(d, time.min), timezone.get_current_timezone(),
            )
        except ValueError:
            raise CustomerError("date_from invalide (YYYY-MM-DD attendu).", field="date_from")
    if date_to:
        try:
            d = datetime.strptime(date_to, "%Y-%m-%d").date()
            end_dt = timezone.make_aware(
                datetime.combine(d, time.max), timezone.get_current_timezone(),
            )
        except ValueError:
            raise CustomerError("date_to invalide (YYYY-MM-DD attendu).", field="date_to")
    if start_dt and end_dt and start_dt > end_dt:
        raise CustomerError(
            "date_from doit être antérieure à date_to.", field="date_from",
        )
    return start_dt, end_dt


def customer_statistics(customer, date_from=None, date_to=None):
    """Retourne les statistiques agrégées d'un client sur la période."""
    from decimal import Decimal
    from django.db.models import Count, Max, Sum
    from apps.orders.models import Order, OrderLine

    start_dt, end_dt = _parse_date_range(date_from, date_to)

    qs = Order.objects.filter(
        customer=customer, status=Order.Status.VALIDATED,
    )
    if start_dt:
        qs = qs.filter(created_at__gte=start_dt)
    if end_dt:
        qs = qs.filter(created_at__lte=end_dt)

    agg = qs.aggregate(
        total_orders=Count("id"),
        total_amount=Sum("total_paid"),
        total_discount=Sum("total_discount"),
        last_order_at=Max("created_at"),
    )
    total_orders = agg["total_orders"] or 0
    total_amount = agg["total_amount"] or Decimal("0.00")
    total_discount = agg["total_discount"] or Decimal("0.00")
    average = (
        (total_amount / total_orders) if total_orders else Decimal("0.00")
    ).quantize(Decimal("0.01"))

    distinct_products = (
        OrderLine.objects.filter(order__in=qs)
        .values("product_id").distinct().count()
    )

    top_qs = (
        OrderLine.objects.filter(order__in=qs)
        .values(
            "product_id", "format",
            "product__reference", "product__name",
            "product__brand__name",
            "units_per_pack_snapshot",
            "packaging_type_snapshot",
        )
        .annotate(
            quantity=Sum("quantity"),
            amount=Sum("line_total"),
            order_count=Count("order_id", distinct=True),
        )
        .order_by("-quantity", "-amount")[:10]
    )

    top_products = []
    for row in top_qs:
        fmt = row["format"]
        if fmt == "PACK":
            label = (
                "Casier" if row["packaging_type_snapshot"] == "CRATE" else "Carton"
            )
        elif fmt == "HALF":
            label = "Demi-casier"
        else:
            label = "Bouteille"
        top_products.append({
            "product_id": row["product_id"],
            "product_reference": row["product__reference"],
            "product_name": row["product__name"],
            "brand_name": row["product__brand__name"],
            "format": fmt,
            "format_label": label,
            "units_per_pack_snapshot": row["units_per_pack_snapshot"],
            "quantity": row["quantity"],
            "amount_fcfa": str(row["amount"] or Decimal("0.00")),
            "order_count": row["order_count"],
        })

    return {
        "summary": {
            "total_orders": total_orders,
            "total_amount_fcfa": str(total_amount),
            "average_order_amount_fcfa": str(average),
            "total_discount_fcfa": str(total_discount),
            "last_order_at": (
                agg["last_order_at"].isoformat() if agg["last_order_at"] else None
            ),
            "distinct_products_count": distinct_products,
        },
        "top_products": top_products,
    }


def customer_orders(customer, date_from=None, date_to=None, ordering="-created_at"):
    """Retourne le QuerySet des commandes du client sur la période."""
    from apps.orders.models import Order
    from django.db.models import Count

    start_dt, end_dt = _parse_date_range(date_from, date_to)

    qs = (
        Order.objects.filter(customer=customer)
        .select_related("customer")
        .annotate(lines_count=Count("lines"))
    )
    if start_dt:
        qs = qs.filter(created_at__gte=start_dt)
    if end_dt:
        qs = qs.filter(created_at__lte=end_dt)

    allowed_ordering = {
        "-created_at", "created_at",
        "-total_paid", "total_paid",
        "-reference", "reference",
    }
    if ordering not in allowed_ordering:
        ordering = "-created_at"
    return qs.order_by(ordering, "-id")
