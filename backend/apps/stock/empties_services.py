"""Services métier des emballages vides."""
from django.db import transaction
from django.db.models.functions import Lower
from django.utils import timezone

from apps.catalog.models import Product
from apps.stock.empties import (
    ContainerType, EmptyCount, EmptyLevel, EmptyMovement, ProductContainer,
)


class EmptyError(Exception):
    def __init__(self, message, field=None):
        self.message = message
        self.field = field
        super().__init__(message)


def get_or_create_level(container_type):
    level, _created = EmptyLevel.objects.get_or_create(
        container_type=container_type, defaults={"bottles": 0},
    )
    return level


def _locked_level(container_type):
    get_or_create_level(container_type)
    return EmptyLevel.objects.select_for_update().get(container_type=container_type)


def _record(container_type, kind, delta, reason, user, *, product=None,
            source_type="", source_id="", reverses=None, level=None):
    if delta == 0:
        raise EmptyError("La variation ne peut pas être nulle.")
    if level is None:
        level = _locked_level(container_type)
    new_balance = level.bottles + delta
    if new_balance < 0:
        raise EmptyError("Le solde d'emballages vides est insuffisant.")
    level.bottles = new_balance
    level.save(update_fields=["bottles", "updated_at"])
    return EmptyMovement.objects.create(
        container_type=container_type, kind=kind, bottles_delta=delta,
        balance_after=new_balance, product=product, reason=reason or "",
        source_type=source_type, source_id=source_id, reverses=reverses,
        created_by=user if user and user.is_authenticated else None,
    )


# ---------- Opérations ----------

def create_container(name, user, request=None):
    name = " ".join((name or "").split())
    if not name:
        raise EmptyError("Le nom est obligatoire.")
    if ContainerType.objects.filter(name__iexact=name).exists():
        raise EmptyError("Un type de contenant avec ce nom existe déjà.")
    return ContainerType.objects.create(name=name)


def update_container(container, data, user, request=None):
    if "name" in data:
        name = " ".join((data["name"] or "").split())
        if not name:
            raise EmptyError("Le nom est obligatoire.")
        if ContainerType.objects.filter(name__iexact=name).exclude(pk=container.pk).exists():
            raise EmptyError("Un type de contenant avec ce nom existe déjà.")
        container.name = name
    if "is_active" in data:
        container.is_active = bool(data["is_active"])
    container.save()
    return container


def assign(container, product_ids, user, request=None):
    if container.movements.exists():
        raise EmptyError("Ce type de contenant a des mouvements : affectation impossible.")
    products = list(Product.objects.filter(pk__in=product_ids))
    for p in products:
        if not p.empty_return_required:
            raise EmptyError(f"Le produit {p.reference} n'exige pas de retour d'emballages.")
    with transaction.atomic():
        for p in products:
            ProductContainer.objects.update_or_create(
                product=p, defaults={"container_type": container},
            )


def opening(container_type, bottles, user):
    if EmptyMovement.objects.filter(
        container_type=container_type, kind=EmptyMovement.Kind.OPENING,
    ).exists():
        raise EmptyError("Le solde d'ouverture a déjà été enregistré pour ce type de contenant.")
    if bottles <= 0:
        raise EmptyError("La quantité doit être strictement positive.")
    with transaction.atomic():
        return _record(container_type, EmptyMovement.Kind.OPENING, bottles, "Solde d'ouverture", user)


def returned_to_supplier(container_type, bottles, reason, user, request=None):
    if bottles <= 0:
        raise EmptyError("La quantité doit être strictement positive.")
    with transaction.atomic():
        return _record(container_type, EmptyMovement.Kind.RETURNED_TO_SUPPLIER, -bottles, reason, user)


def breakage(container_type, bottles, reason, user, request=None):
    if not reason:
        raise EmptyError("Le motif est obligatoire pour une casse.", field="reason")
    if bottles <= 0:
        raise EmptyError("La quantité doit être strictement positive.")
    with transaction.atomic():
        return _record(container_type, EmptyMovement.Kind.BREAKAGE, -bottles, reason, user)


def adjust(container_type, direction, bottles, reason, user, request=None):
    if direction not in ("IN", "OUT"):
        raise EmptyError("Direction invalide.")
    if not reason:
        raise EmptyError("Le motif est obligatoire pour un ajustement.", field="reason")
    if bottles <= 0:
        raise EmptyError("La quantité doit être strictement positive.")
    kind = (
        EmptyMovement.Kind.ADJUSTMENT_IN if direction == "IN"
        else EmptyMovement.Kind.ADJUSTMENT_OUT
    )
    delta = bottles if direction == "IN" else -bottles
    with transaction.atomic():
        return _record(container_type, kind, delta, reason, user)


def reverse_movement(movement, reason, user, request=None):
    if not reason:
        raise EmptyError("Le motif est obligatoire pour une correction.", field="reason")
    if movement.kind == EmptyMovement.Kind.CORRECTION:
        raise EmptyError("Un mouvement de correction ne peut pas être corrigé.")
    if EmptyMovement.objects.filter(
        reverses=movement, kind=EmptyMovement.Kind.CORRECTION,
    ).exists():
        raise EmptyError("Ce mouvement a déjà été corrigé.")
    with transaction.atomic():
        return _record(
            movement.container_type, EmptyMovement.Kind.CORRECTION,
            -movement.bottles_delta, reason, user,
            reverses=movement,
        )


def record_count(container_type, counted_bottles, justification, user, request=None):
    level = _locked_level(container_type)
    theoretical = level.bottles
    variance = counted_bottles - theoretical
    if variance != 0 and len((justification or "").strip()) < 3:
        raise EmptyError(
            "La justification (>= 3 caractères) est obligatoire en cas d'écart.",
            field="justification",
        )
    with transaction.atomic():
        movement = None
        if variance != 0:
            kind = (
                EmptyMovement.Kind.ADJUSTMENT_IN if variance > 0
                else EmptyMovement.Kind.ADJUSTMENT_OUT
            )
            movement = _record(
                container_type, kind, variance, justification or "Comptage",
                user, level=level,
            )
        return EmptyCount.objects.create(
            container_type=container_type,
            theoretical_bottles=theoretical,
            counted_bottles=counted_bottles,
            variance_bottles=variance,
            justification=justification or "",
            movement=movement,
            counted_by=user if user and user.is_authenticated else None,
            counted_at=timezone.now(),
        )


# ---------- Fonctions pour le futur module de vente ----------

def required_empties(product, format_code, quantity):
    if not product.empty_return_required:
        return 0
    qty = max(int(quantity or 0), 0)
    if format_code == "PACK":
        return qty * product.units_per_pack
    if format_code == "HALF":
        from apps.catalog.models import Category
        if product.packaging_type != Category.PackagingType.CRATE or not product.sale_price_half_pack:
            raise EmptyError("Format demi-casier invalide pour ce produit.")
        return qty * (product.units_per_pack // 2)
    if format_code == "UNIT":
        return qty
    raise EmptyError("Format invalide.")


def check_returns(lines):
    for product, format_code, quantity, returned in lines:
        required = required_empties(product, format_code, quantity)
        if returned != required:
            raise EmptyError(
                f"Retour d'emballages incomplet pour {product.reference} : "
                f"{required} bouteilles vides exigées, {returned} rapportées."
            )


def reverse_returns_for_sale(source_id, reason, user):
    """Annule les retours d'emballages d'une vente (retire les vides du stock)."""
    if EmptyMovement.objects.filter(
        source_type="sale_cancel", source_id=str(source_id)
    ).exists():
        return
    with transaction.atomic():
        # Récupérer les mouvements de retour initiaux
        movements = EmptyMovement.objects.filter(
            source_type="order", source_id=str(source_id), kind=EmptyMovement.Kind.RETURN_FROM_CLIENT
        )
        for m in movements:
            _record(
                m.container_type, EmptyMovement.Kind.CORRECTION,
                -m.bottles_delta, reason, user,
                source_type="sale_cancel", source_id=str(source_id),
            )


def record_returns_for_sale(source_id, lines, user, *, source_type="sale", reason="Retour de vente"):
    if not source_id:
        raise EmptyError("`source_id` est obligatoire.")
    # Idempotence AVANT check_returns : un second appel identique ne lève pas.
    if EmptyMovement.objects.filter(
        source_type=source_type, source_id=str(source_id),
        kind=EmptyMovement.Kind.RETURN_FROM_CLIENT,
    ).exists():
        return
    check_returns(lines)
    with transaction.atomic():
        for product, format_code, quantity, returned in lines:
            if returned == 0:
                continue
            pc = ProductContainer.objects.filter(product=product).select_related("container_type").first()
            if pc is None:
                raise EmptyError(f"Aucun type de contenant pour {product.reference}.")
            _record(
                pc.container_type, EmptyMovement.Kind.RETURN_FROM_CLIENT,
                returned, reason, user,
                product=product, source_type=source_type, source_id=str(source_id),
            )
