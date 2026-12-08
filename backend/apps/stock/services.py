"""Services du noyau de stock : niveaux, mouvements, conversions, alertes."""
from django.db import transaction
from django.db.models import F, Q

from apps.catalog.models import Category
from apps.stock.models import StockLevel, StockMovement


class StockError(Exception):
    """Erreur métier du stock, transformée en réponse 400 par la vue."""

    def __init__(self, message, field=None):
        self.message = message
        self.field = field
        super().__init__(message)


# ---------- Conversions et libellés ----------

def describe_stock(bottles, units_per_pack, packaging_type):
    """Décompose un stock en conditionnements + reliquat et produit un libellé."""
    bottles = max(int(bottles or 0), 0)
    units_per_pack = max(int(units_per_pack or 1), 1)
    packs = bottles // units_per_pack
    loose = bottles - packs * units_per_pack

    is_crate = packaging_type == Category.PackagingType.CRATE
    if is_crate:
        pack_sing = "casier"
        pack_plural = "casiers"
        half_label = "demi-casier"
    else:
        pack_sing = "carton"
        pack_plural = "cartons"
        half_label = None

    def _packs_text(n):
        if n == 0:
            return None
        if n == 1:
            return f"1 {pack_sing}"
        return f"{n} {pack_plural}"

    def _bottles_text(n):
        if n == 0:
            return None
        if n == 1:
            return "1 bouteille"
        return f"{n} bouteilles"

    parts = []
    packs_text = _packs_text(packs)
    bottles_text = _bottles_text(loose)

    if is_crate and half_label and packs == 0 and loose == units_per_pack // 2:
        label = f"1 {half_label}"
    elif is_crate and half_label and packs > 0 and loose == units_per_pack // 2:
        label = f"{packs_text} et demi"
    else:
        if packs_text:
            parts.append(packs_text)
        if bottles_text:
            parts.append(bottles_text)
        if not parts:
            label = "0"
        elif len(parts) == 1:
            label = parts[0]
        else:
            label = " et ".join(parts)

    return {
        "packs": packs,
        "loose_bottles": loose,
        "total_bottles": bottles,
        "label": label,
    }


_STATE_LABELS = {
    "RUPTURE": "Rupture",
    "NOT_CONFIGURED": "Non configuré",
    "CRITICAL": "Critique",
    "LOW": "Faible",
    "NORMAL": "Normal",
}


def stock_state(bottles, threshold_packs, units_per_pack):
    """Calcule l'état d'alerte d'un stock."""
    bottles = int(bottles or 0)
    if bottles == 0:
        return "RUPTURE", _STATE_LABELS["RUPTURE"]
    if not threshold_packs:
        return "NOT_CONFIGURED", _STATE_LABELS["NOT_CONFIGURED"]
    units_per_pack = max(int(units_per_pack or 1), 1)
    threshold_bottles = threshold_packs * units_per_pack
    if bottles * 2 <= threshold_bottles:
        return "CRITICAL", _STATE_LABELS["CRITICAL"]
    if bottles <= threshold_bottles:
        return "LOW", _STATE_LABELS["LOW"]
    return "NORMAL", _STATE_LABELS["NORMAL"]


# ---------- Accès au niveau de stock ----------

def get_or_create_level(product):
    """Retourne (level, created). Crée la ligne si absente, sous verrou."""
    level, created = StockLevel.objects.get_or_create(
        product=product, defaults={"bottles": 0},
    )
    return level, created


def _locked_level(product):
    """Retourne la ligne StockLevel verrouillée (crée si absente)."""
    get_or_create_level(product)
    return StockLevel.objects.select_for_update().get(product=product)


# ---------- Écriture d'un mouvement ----------

def _record_movement(
    product, kind, delta, reason, user,
    *, source_type="", source_id="", reverses=None, level=None,
):
    """Crée un mouvement et met à jour le niveau. Doit être appelé dans une transaction."""
    if delta == 0:
        raise StockError("La variation d'un mouvement ne peut pas être nulle.")
    if level is None:
        level = _locked_level(product)
    new_balance = level.bottles + delta
    if new_balance < 0:
        raise StockError("Le stock disponible est insuffisant.")
    level.bottles = new_balance
    level.save(update_fields=["bottles", "updated_at"])
    movement = StockMovement.objects.create(
        product=product,
        kind=kind,
        bottles_delta=delta,
        units_per_pack=product.units_per_pack,
        balance_after=new_balance,
        reason=reason or "",
        source_type=source_type or "",
        source_id=source_id or "",
        reverses=reverses,
        created_by=user if user and user.is_authenticated else None,
    )
    return movement


def _packs_to_bottles(product, packs, bottles):
    packs = int(packs or 0)
    bottles = int(bottles or 0)
    if packs < 0 or bottles < 0:
        raise StockError("Les quantités doivent être positives.")
    if packs == 0 and bottles == 0:
        raise StockError("La quantité doit être strictement positive.")
    if bottles >= product.units_per_pack:
        raise StockError(
            "Le reliquat en bouteilles doit être inférieur au nombre de bouteilles par conditionnement."
        )
    return packs * product.units_per_pack + bottles


# ---------- Opérations métier ----------

def receive(product, packs, reason, user):
    """Entrée en conditionnements complets."""
    if not product.is_active:
        raise StockError("Le produit est inactif : aucune entrée n'est possible.")
    packs = int(packs or 0)
    if packs < 1:
        raise StockError("Une entrée doit porter sur au moins un conditionnement complet.")
    delta = packs * product.units_per_pack
    with transaction.atomic():
        return _record_movement(
            product, StockMovement.Kind.RECEIPT, delta, reason or "", user,
        )


def issue(product, kind, packs, bottles, reason, user):
    """Sortie (casse, endommagé, perte, autre)."""
    if kind not in (
        StockMovement.Kind.BREAKAGE, StockMovement.Kind.DAMAGED,
        StockMovement.Kind.LOSS, StockMovement.Kind.OTHER_OUT,
    ):
        raise StockError("Nature de sortie invalide.")
    if not reason:
        raise StockError("Le motif est obligatoire pour une sortie.", field="reason")
    qty = _packs_to_bottles(product, packs, bottles)
    with transaction.atomic():
        return _record_movement(
            product, kind, -qty, reason, user,
        )


def opening(product, packs, bottles, user):
    """Stock d'ouverture (une seule fois, stock actuel nul)."""
    with transaction.atomic():
        level = _locked_level(product)
        if level.bottles != 0:
            raise StockError("Le stock d'ouverture n'est possible que si le stock actuel est nul.")
        if StockMovement.objects.filter(
            product=product, kind=StockMovement.Kind.OPENING,
        ).exists():
            raise StockError("Le stock d'ouverture a déjà été enregistré pour ce produit.")
        qty = _packs_to_bottles(product, packs, bottles)
        return _record_movement(
            product, StockMovement.Kind.OPENING, qty, "Stock d'ouverture", user,
            level=level,
        )


def adjust(product, direction, packs, bottles, reason, user):
    """Ajustement manuel."""
    if direction not in ("IN", "OUT"):
        raise StockError("Direction d'ajustement invalide.")
    if not reason:
        raise StockError("Le motif est obligatoire pour un ajustement.", field="reason")
    qty = _packs_to_bottles(product, packs, bottles)
    kind = (
        StockMovement.Kind.ADJUSTMENT_IN
        if direction == "IN" else StockMovement.Kind.ADJUSTMENT_OUT
    )
    delta = qty if direction == "IN" else -qty
    with transaction.atomic():
        return _record_movement(product, kind, delta, reason, user)


def reverse_movement(movement, reason, user):
    """Corrige un mouvement en créant l'inverse."""
    if not reason:
        raise StockError("Le motif est obligatoire pour une correction.", field="reason")
    if movement.kind == StockMovement.Kind.CORRECTION:
        raise StockError("Un mouvement de correction ne peut pas être corrigé.")
    if StockMovement.objects.filter(
        reverses=movement, kind=StockMovement.Kind.CORRECTION,
    ).exists():
        raise StockError("Ce mouvement a déjà été corrigé.")
    with transaction.atomic():
        level = _locked_level(movement.product)
        return _record_movement(
            movement.product, StockMovement.Kind.CORRECTION,
            -movement.bottles_delta, reason, user,
            reverses=movement, level=level,
        )


def reverse_sale(source_id, lines, reason, user):
    """Annule une sortie de vente en réintégrant le stock (idempotent)."""
    if StockMovement.objects.filter(
        source_type="sale_cancel", source_id=str(source_id)
    ).exists():
        return
    with transaction.atomic():
        for product, packs, bottles in lines:
            qty = _packs_to_bottles(product, packs, bottles)
            _record_movement(
                product, StockMovement.Kind.CORRECTION, qty, reason, user,
                source_type="sale_cancel", source_id=str(source_id),
            )


def issue_for_sale(source_id, lines, user):
    """Sortie de stock pour une vente (réservé au futur module de vente).

    Idempotent : un second appel avec le même `source_id` ne crée rien et ne
    lève pas d'erreur. Le stock ne bouge qu'à la validation de la vente.
    """
    if not source_id:
        raise StockError("`source_id` est obligatoire.")
    if StockMovement.objects.filter(
        source_type="sale", source_id=str(source_id), kind=StockMovement.Kind.SALE,
    ).exists():
        return
    with transaction.atomic():
        for product, packs, bottles in lines:
            qty = _packs_to_bottles(product, packs, bottles)
            _record_movement(
                product, StockMovement.Kind.SALE, -qty, "Vente", user,
                source_type="sale", source_id=str(source_id),
            )


def has_any_movement(product):
    return StockMovement.objects.filter(product=product).exists()
