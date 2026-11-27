"""Modèles du module caisse."""
from django.db import models
from django.utils.translation import gettext_lazy as _


class CashSequence(models.Model):
    """Compteur annuel pour les références de mouvement de caisse."""

    class Direction(models.TextChoices):
        IN = "IN", _("Entrée")
        OUT = "OUT", _("Sortie")

    year = models.PositiveIntegerField(_("année"))
    direction = models.CharField(max_length=3, choices=Direction.choices)
    last_value = models.PositiveIntegerField(_("dernière valeur"), default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "séquence de caisse"
        verbose_name_plural = "séquences de caisse"
        constraints = [
            models.UniqueConstraint(
                fields=["year", "direction"],
                name="cash_sequence_unique_per_year_direction",
            ),
        ]

    def __str__(self):
        return f"{self.year}/{self.direction} — {self.last_value}"


class CashMovement(models.Model):
    """Mouvement de caisse (entrée ou sortie), immuable une fois créé."""

    class Direction(models.TextChoices):
        IN = "IN", _("Entrée")
        OUT = "OUT", _("Sortie")

    class PaymentMethod(models.TextChoices):
        CASH = "CASH", _("Espèces")
        MTN_MOMO = "MTN_MOMO", _("MTN Mobile Money")
        ORANGE_MONEY = "ORANGE_MONEY", _("Orange Money")
        TRANSFER = "TRANSFER", _("Virement")
        OTHER = "OTHER", _("Autre")

    class ExpenseCategory(models.TextChoices):
        TRANSPORT = "TRANSPORT", _("Transport")
        ELECTRICITE_EAU = "ELECTRICITE_EAU", _("Électricité / Eau")
        ENTRETIEN = "ENTRETIEN", _("Entretien")
        PERSONNEL = "PERSONNEL", _("Personnel")
        FOURNITURES = "FOURNITURES", _("Fournitures")
        FRAIS_DIVERS = "FRAIS_DIVERS", _("Frais divers")
        AUTRES_DEPENSES = "AUTRES_DEPENSES", _("Autres dépenses")

    class Origin(models.TextChoices):
        ORDER = "ORDER", _("Commande")
        MANUAL = "MANUAL", _("Opération manuelle")

    reference = models.CharField(
        _("référence"), max_length=30, unique=True, db_index=True,
    )
    direction = models.CharField(
        _("sens"), max_length=3, choices=Direction.choices, db_index=True,
    )
    amount = models.DecimalField(_("montant (FCFA)"), max_digits=12, decimal_places=2)
    payment_method = models.CharField(
        _("moyen de paiement"), max_length=20,
        choices=PaymentMethod.choices, db_index=True,
    )
    expense_category = models.CharField(
        _("catégorie de dépense"), max_length=20,
        choices=ExpenseCategory.choices, null=True, blank=True,
    )
    description = models.CharField(_("description"), max_length=255, blank=True, default="")
    origin = models.CharField(
        _("origine"), max_length=10, choices=Origin.choices, db_index=True,
    )
    order = models.ForeignKey(
        "orders.Order", null=True, blank=True, on_delete=models.PROTECT,
        related_name="cash_movements",
    )
    reverses = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT,
        related_name="reversed_by",
    )
    cancel_reason = models.CharField(
        _("motif d'annulation"), max_length=255, blank=True, default="",
    )
    attachment = models.FileField(
        _("justificatif"), upload_to="cash/attachments/%Y/%m/",
        null=True, blank=True,
    )
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="cash_movements_created",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "mouvement de caisse"
        verbose_name_plural = "mouvements de caisse"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["-created_at"]),
            models.Index(fields=["direction", "-created_at"]),
            models.Index(fields=["payment_method", "-created_at"]),
            models.Index(fields=["origin", "-created_at"]),
        ]
        constraints = [
            models.CheckConstraint(
                check=models.Q(amount__gt=0),
                name="cash_movement_amount_positive",
            ),
            models.CheckConstraint(
                check=(
                    models.Q(origin="ORDER", order__isnull=False)
                    | models.Q(origin="MANUAL", order__isnull=True)
                ),
                name="cash_movement_order_consistency",
            ),
            models.CheckConstraint(
                check=~(
                    models.Q(
                        direction="OUT", origin="MANUAL",
                        expense_category__isnull=True,
                        reverses__isnull=True,
                    )
                ),
                name="cash_movement_expense_category_required",
            ),
            models.UniqueConstraint(
                fields=["order"],
                condition=models.Q(origin="ORDER"),
                name="cash_movement_single_entry_per_order",
            ),
            models.UniqueConstraint(
                fields=["reverses"],
                condition=models.Q(reverses__isnull=False),
                name="cash_movement_single_counter_per_movement",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Un mouvement de caisse ne peut pas être modifié.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Un mouvement de caisse ne peut pas être supprimé.")

    @property
    def is_cancelled(self):
        """Vrai si une contre-opération existe pour ce mouvement."""
        return self.reversed_by.exists()

    @property
    def is_counter_operation(self):
        """Vrai si ce mouvement est lui-même une contre-opération."""
        return self.reverses_id is not None

    def __str__(self):
        return f"{self.reference} — {self.get_direction_display()} {self.amount} FCFA"
