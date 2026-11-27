"""Services métier du module banque."""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.banking.models import BankAccount, BankSequence, BankTransaction


class BankError(Exception):
    """Erreur métier banque, transformée en réponse 400 par la vue."""

    def __init__(self, message, field=None):
        self.message = message
        self.field = field
        super().__init__(message)


# ---------- Référence ----------

def _next_reference(year, direction):
    """Génère BQ-{DEP|WIT}-YYYY-NNNNNN de façon atomique."""
    seq, _ = BankSequence.objects.select_for_update().get_or_create(
        year=year, direction=direction, defaults={"last_value": 0},
    )
    seq.last_value += 1
    seq.save(update_fields=["last_value", "updated_at"])
    suffix = "DEP" if direction == "DEPOSIT" else "WIT"
    return f"BQ-{suffix}-{year}-{seq.last_value:06d}"


# ---------- Solde ----------

def current_balance():
    """Solde bancaire = Sum(DEPOSIT) - Sum(WITHDRAWAL), toutes transactions confondues."""
    from django.db.models import Sum
    deposits = BankTransaction.objects.filter(
        direction="DEPOSIT",
    ).aggregate(s=Sum("amount"))["s"] or Decimal("0")
    withdrawals = BankTransaction.objects.filter(
        direction="WITHDRAWAL",
    ).aggregate(s=Sum("amount"))["s"] or Decimal("0")
    return deposits - withdrawals


# ---------- Compte ----------

_ACCOUNT_FIELDS = ("bank_name", "account_holder", "account_number", "extra_info", "is_active")


def update_account(data, actor):
    """Met à jour le compte unique (mode partiel)."""
    account = BankAccount.get_solo()
    for field in _ACCOUNT_FIELDS:
        if field in data:
            setattr(account, field, data[field])
    account.save()
    return account


# ---------- Dépôt / Retrait ----------

def create_deposit(amount, description, external_reference, attachment, actor):
    """Crée un dépôt bancaire (augmente le solde)."""
    if amount is None or Decimal(amount) <= 0:
        raise BankError("Le montant doit être strictement positif.", field="amount")
    if not attachment:
        raise BankError("Le justificatif est obligatoire.", field="attachment")

    now = timezone.now()
    with transaction.atomic():
        reference = _next_reference(now.year, "DEPOSIT")
        return BankTransaction.objects.create(
            reference=reference,
            direction=BankTransaction.Direction.DEPOSIT,
            amount=Decimal(amount),
            description=(description or "").strip(),
            external_reference=(external_reference or "").strip(),
            attachment=attachment,
            created_by=actor if actor and actor.is_authenticated else None,
        )


def cancel_transaction(bank_transaction, reason, attachment, actor):
    """Annule une transaction bancaire en créant une contre-opération.

    Règles :
    - Un EMPLOYEE ne peut annuler que ses propres transactions.
    - ADMIN/SUPER_ADMIN peuvent annuler toutes les transactions.
    - Une contre-opération ne peut pas être annulée.
    - Une transaction déjà annulée ne peut pas être ré-annulée.
    - Le motif est obligatoire, stocké sur la contre-opération.
    - Le justificatif est obligatoire pour la contre-opération.
    - La contre-opération n''est PAS soumise à la vérification de solde.
    """
    from apps.accounts.models import User

    if not reason or not reason.strip():
        raise BankError("Le motif d''annulation est obligatoire.", field="reason")
    if not attachment:
        raise BankError("Le justificatif est obligatoire.", field="attachment")
    if bank_transaction.reverses_id is not None:
        raise BankError(
            "Une contre-opération ne peut pas être annulée.", field="detail",
        )
    if bank_transaction.reversed_by.exists():
        raise BankError(
            "Cette transaction a déjà été annulée.", field="detail",
        )

    is_admin = actor.role in (User.Role.ADMIN, User.Role.SUPER_ADMIN)
    if not is_admin and bank_transaction.created_by_id != getattr(actor, "pk", None):
        raise BankError(
            "Vous ne pouvez annuler que vos propres transactions.", field="detail",
        )

    now = timezone.now()
    opposite = (
        BankTransaction.Direction.WITHDRAWAL
        if bank_transaction.direction == BankTransaction.Direction.DEPOSIT
        else BankTransaction.Direction.DEPOSIT
    )
    with transaction.atomic():
        reference = _next_reference(now.year, opposite)
        counter = BankTransaction.objects.create(
            reference=reference,
            direction=opposite,
            amount=bank_transaction.amount,
            description=f"Annulation de {bank_transaction.reference}",
            external_reference="",
            attachment=attachment,
            reverses=bank_transaction,
            cancel_reason=reason.strip(),
            created_by=actor if actor and actor.is_authenticated else None,
        )
    return counter


def create_withdrawal(amount, description, external_reference, attachment, actor):
    """Crée un retrait bancaire (diminue le solde). Refuse si solde insuffisant."""
    if amount is None or Decimal(amount) <= 0:
        raise BankError("Le montant doit être strictement positif.", field="amount")
    if not attachment:
        raise BankError("Le justificatif est obligatoire.", field="attachment")

    amount_dec = Decimal(amount)
    with transaction.atomic():
        balance = current_balance()
        if amount_dec > balance:
            raise BankError(
                f"Solde insuffisant ({balance} FCFA disponibles).",
                field="amount",
            )
        now = timezone.now()
        reference = _next_reference(now.year, "WITHDRAWAL")
        return BankTransaction.objects.create(
            reference=reference,
            direction=BankTransaction.Direction.WITHDRAWAL,
            amount=amount_dec,
            description=(description or "").strip(),
            external_reference=(external_reference or "").strip(),
            attachment=attachment,
            created_by=actor if actor and actor.is_authenticated else None,
        )
