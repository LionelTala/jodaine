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
