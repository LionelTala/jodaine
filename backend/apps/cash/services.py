"""Services métier du module caisse."""
from decimal import Decimal

from django.db import transaction

from apps.cash.models import CashMovement, CashSequence


class CashError(Exception):
    """Erreur métier caisse, transformée en réponse 400 par la vue."""

    def __init__(self, message, field=None):
        self.message = message
        self.field = field
        super().__init__(message)


def _next_reference(year, direction):
    """Génère une référence CAI-{IN|OUT}-YYYY-NNNNNN de façon atomique."""
    seq, _ = CashSequence.objects.select_for_update().get_or_create(
        year=year, direction=direction, defaults={"last_value": 0},
    )
    seq.last_value += 1
    seq.save(update_fields=["last_value", "updated_at"])
    return f"CAI-{direction}-{year}-{seq.last_value:06d}"


def create_entry(amount, payment_method, description, actor, attachment=None):
    """Crée une entrée de caisse manuelle (origin=MANUAL, direction=IN)."""
    from django.utils import timezone

    if amount is None or Decimal(amount) <= 0:
        raise CashError("Le montant doit être strictement positif.", field="amount")
    if payment_method not in CashMovement.PaymentMethod.values:
        raise CashError("Moyen de paiement invalide.", field="payment_method")

    now = timezone.now()
    with transaction.atomic():
        reference = _next_reference(now.year, "IN")
        return CashMovement.objects.create(
            reference=reference,
            direction=CashMovement.Direction.IN,
            amount=Decimal(amount),
            payment_method=payment_method,
            description=(description or "").strip(),
            origin=CashMovement.Origin.MANUAL,
            order=None,
            attachment=attachment,
            created_by=actor if actor and actor.is_authenticated else None,
        )


def create_expense(amount, payment_method, expense_category, description, actor,
                   attachment=None):
    """Crée une dépense (origin=MANUAL, direction=OUT)."""
    from django.utils import timezone

    if amount is None or Decimal(amount) <= 0:
        raise CashError("Le montant doit être strictement positif.", field="amount")
    if payment_method not in CashMovement.PaymentMethod.values:
        raise CashError("Moyen de paiement invalide.", field="payment_method")
    if expense_category not in CashMovement.ExpenseCategory.values:
        raise CashError("Catégorie de dépense invalide.", field="expense_category")

    now = timezone.now()
    with transaction.atomic():
        reference = _next_reference(now.year, "OUT")
        return CashMovement.objects.create(
            reference=reference,
            direction=CashMovement.Direction.OUT,
            amount=Decimal(amount),
            payment_method=payment_method,
            expense_category=expense_category,
            description=(description or "").strip(),
            origin=CashMovement.Origin.MANUAL,
            order=None,
            attachment=attachment,
            created_by=actor if actor and actor.is_authenticated else None,
        )


def cancel_movement(movement, reason, actor):
    """Annule un mouvement de caisse en créant une contre-opération.

    Règles :
    - Un EMPLOYEE ne peut annuler que ses propres mouvements.
    - ADMIN/SUPER_ADMIN peuvent annuler tous les mouvements.
    - Un mouvement origin=ORDER ne peut pas être annulé depuis la caisse ;
      il doit être régularisé via l'annulation de commande.
    - Un mouvement déjà annulé (reversed_by.exists()) ne peut pas être
      annulé une seconde fois.
    - Le motif est obligatoire et stocké sur la contre-opération.
    """
    from django.utils import timezone

    from apps.accounts.models import User

    if not reason or not reason.strip():
        raise CashError("Le motif d''annulation est obligatoire.", field="reason")
    if movement.reverses_id is not None:
        raise CashError(
            "Une contre-opération ne peut pas être annulée.",
            field="detail",
        )
    if movement.reversed_by.exists():
        raise CashError(
            "Ce mouvement a déjà été annulé.", field="detail",
        )
    if movement.origin == CashMovement.Origin.ORDER:
        raise CashError(
            "Ce mouvement est lié à une commande : utilisez l''annulation de "
            "commande pour le régulariser.",
            field="detail",
        )

    is_admin = actor.role in (User.Role.ADMIN, User.Role.SUPER_ADMIN)
    if not is_admin and movement.created_by_id != getattr(actor, "pk", None):
        raise CashError(
            "Vous ne pouvez annuler que vos propres opérations.",
            field="detail",
        )

    now = timezone.now()
    opposite = (
        CashMovement.Direction.OUT
        if movement.direction == CashMovement.Direction.IN
        else CashMovement.Direction.IN
    )
    with transaction.atomic():
        reference = _next_reference(now.year, opposite)
        counter = CashMovement.objects.create(
            reference=reference,
            direction=opposite,
            amount=movement.amount,
            payment_method=movement.payment_method,
            expense_category=None,
            description=f"Annulation de {movement.reference}",
            origin=CashMovement.Origin.MANUAL,
            order=None,
            reverses=movement,
            cancel_reason=reason.strip(),
            created_by=actor if actor and actor.is_authenticated else None,
        )
    return counter


def create_cancel_entry(order, reason, actor):
    """Crée une dépense compensatoire (direction=OUT) pour annuler l'entrée de vente."""
    from django.utils import timezone
    
    existing = CashMovement.objects.filter(
        origin=CashMovement.Origin.MANUAL, 
        description__icontains=f"Annulation commande {order.reference}"
    ).first()
    if existing:
        return existing

    now = timezone.now()
    reference = _next_reference(now.year, "OUT")
    return CashMovement.objects.create(
        reference=reference,
        direction=CashMovement.Direction.OUT,
        amount=order.total_paid,
        payment_method=CashMovement.PaymentMethod.CASH,
        expense_category=CashMovement.ExpenseCategory.AUTRES_DEPENSES,
        description=f"Annulation commande {order.reference} - {reason}",
        origin=CashMovement.Origin.MANUAL,
        order=None,
        created_by=actor if actor and actor.is_authenticated else None,
    )


def create_order_entry(order, actor):
    """Crée l'entrée de caisse automatique liée à une commande.

    Appelé depuis orders.services.create_order dans la même transaction.
    Idempotent : si une entrée existe déjà pour cette commande, retourne
    l'existante (la contrainte d'unicité le garantit de toute façon).
    """
    from django.utils import timezone

    existing = CashMovement.objects.filter(
        origin=CashMovement.Origin.ORDER, order=order,
    ).first()
    if existing is not None:
        return existing

    now = timezone.now()
    reference = _next_reference(now.year, "IN")
    return CashMovement.objects.create(
        reference=reference,
        direction=CashMovement.Direction.IN,
        amount=order.total_paid,
        payment_method=CashMovement.PaymentMethod.CASH,
        description=f"Règlement commande {order.reference}",
        origin=CashMovement.Origin.ORDER,
        order=order,
        created_by=actor if actor and actor.is_authenticated else None,
    )
