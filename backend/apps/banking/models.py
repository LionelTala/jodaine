"""Modèles du module banque."""
from django.db import models
from django.utils.translation import gettext_lazy as _


class BankAccount(models.Model):
    """Compte bancaire unique de Jodaine Africa (singleton)."""

    SINGLETON_ID = 1

    bank_name = models.CharField(_("nom de la banque"), max_length=150)
    account_holder = models.CharField(_("intitulé du compte"), max_length=200)
    account_number = models.CharField(_("numéro / référence du compte"), max_length=100)
    extra_info = models.TextField(_("informations complémentaires"), blank=True, default="")
    is_active = models.BooleanField(_("actif"), default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "compte bancaire"
        verbose_name_plural = "compte bancaire"

    def save(self, *args, **kwargs):
        self.pk = self.SINGLETON_ID
        super().save(*args, **kwargs)

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(
            pk=cls.SINGLETON_ID,
            defaults={
                "bank_name": "",
                "account_holder": "",
                "account_number": "",
            },
        )
        return obj

    def __str__(self):
        return f"{self.bank_name} — {self.account_number}" if self.bank_name else "Compte bancaire"


class BankSequence(models.Model):
    """Compteur annuel pour les références de transaction bancaire."""

    class Direction(models.TextChoices):
        DEPOSIT = "DEPOSIT", _("Dépôt")
        WITHDRAWAL = "WITHDRAWAL", _("Retrait")

    year = models.PositiveIntegerField(_("année"))
    direction = models.CharField(max_length=10, choices=Direction.choices)
    last_value = models.PositiveIntegerField(_("dernière valeur"), default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "séquence bancaire"
        verbose_name_plural = "séquences bancaires"
        constraints = [
            models.UniqueConstraint(
                fields=["year", "direction"],
                name="bank_sequence_unique_per_year_direction",
            ),
        ]

    def __str__(self):
        return f"{self.year}/{self.direction} — {self.last_value}"


class BankTransaction(models.Model):
    """Transaction bancaire (dépôt ou retrait), immuable une fois créée."""

    class Direction(models.TextChoices):
        DEPOSIT = "DEPOSIT", _("Dépôt")
        WITHDRAWAL = "WITHDRAWAL", _("Retrait")

    reference = models.CharField(
        _("référence"), max_length=30, unique=True, db_index=True,
    )
    direction = models.CharField(
        _("sens"), max_length=10, choices=Direction.choices, db_index=True,
    )
    amount = models.DecimalField(_("montant (FCFA)"), max_digits=12, decimal_places=2)
    description = models.CharField(_("motif"), max_length=255, blank=True, default="")
    external_reference = models.CharField(
        _("référence externe"), max_length=100, blank=True, default="",
    )
    attachment = models.FileField(
        _("justificatif"), upload_to="banking/attachments/%Y/%m/",
    )
    reverses = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT,
        related_name="reversed_by",
    )
    cancel_reason = models.CharField(
        _("motif d'annulation"), max_length=255, blank=True, default="",
    )
    created_by = models.ForeignKey(
        "accounts.User", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="bank_transactions_created",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "transaction bancaire"
        verbose_name_plural = "transactions bancaires"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["-created_at"]),
            models.Index(fields=["direction", "-created_at"]),
        ]
        constraints = [
            models.CheckConstraint(
                check=models.Q(amount__gt=0),
                name="bank_transaction_amount_positive",
            ),
            models.UniqueConstraint(
                fields=["reverses"],
                condition=models.Q(reverses__isnull=False),
                name="bank_transaction_single_counter_per_transaction",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValueError("Une transaction bancaire ne peut pas être modifiée.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Une transaction bancaire ne peut pas être supprimée.")

    @property
    def is_cancelled(self):
        """Vrai si une contre-opération existe pour cette transaction."""
        return self.reversed_by.exists()

    @property
    def is_counter_operation(self):
        """Vrai si cette transaction est elle-même une contre-opération."""
        return self.reverses_id is not None

    def __str__(self):
        return f"{self.reference} — {self.get_direction_display()} {self.amount} FCFA"
