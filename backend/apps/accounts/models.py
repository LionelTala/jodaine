"""Modèle utilisateur personnalisé, permissions individuelles et journal d'audit."""
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower
from django.utils.translation import gettext_lazy as _

from .managers import UserManager
from .validators import UsernameNoAtValidator


class User(AbstractUser):
    """Modèle utilisateur avec rôles métier et règles d'identité."""

    class Role(models.TextChoices):
        SUPER_ADMIN = "SUPER_ADMIN", _("Super administrateur")
        ADMIN = "ADMIN", _("Administrateur")
        EMPLOYEE = "EMPLOYEE", _("Employé")

    role = models.CharField(
        _("rôle"), max_length=20, choices=Role.choices,
        default=Role.EMPLOYEE, db_index=True,
    )

    username = models.CharField(
        _("nom d'utilisateur"), max_length=150, unique=True,
        help_text=_("Requis. 150 caractères maximum. Lettres, chiffres et @/./+/-/_ uniquement."),
        validators=[UsernameNoAtValidator()],
        error_messages={"unique": _("Un utilisateur avec ce nom existe déjà.")},
    )

    email = models.EmailField(_("adresse e-mail"), blank=True, null=True)

    objects = UserManager()

    class Meta:
        verbose_name = "utilisateur"
        verbose_name_plural = "utilisateurs"
        constraints = [
            models.UniqueConstraint(Lower("username"), name="accounts_user_username_ci_unique"),
            models.UniqueConstraint(
                Lower("email"), condition=Q(email__isnull=False),
                name="accounts_user_email_ci_unique_when_not_null",
            ),
            models.UniqueConstraint(
                fields=["role"], condition=Q(role="SUPER_ADMIN"),
                name="accounts_user_single_super_admin",
            ),
        ]

    def clean(self):
        super().clean()
        if self.email is not None:
            self.email = self.email.strip() or None

    def save(self, *args, **kwargs):
        if self.email is not None:
            self.email = self.email.strip() or None
        super().save(*args, **kwargs)


class LoginAttempt(models.Model):
    """Tentative de connexion échouée, pour la limitation en base."""
    identifier_key = models.CharField(max_length=255, db_index=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "tentative de connexion"
        verbose_name_plural = "tentatives de connexion"
        indexes = [
            models.Index(fields=["identifier_key", "created_at"]),
            models.Index(fields=["ip_address", "created_at"]),
        ]


class PasswordChangeAttempt(models.Model):
    """Tentatives de changement de mot de passe échouées."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="pwd_change_attempts")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        indexes = [models.Index(fields=["user", "created_at"])]


class UserPermission(models.Model):
    """Permission supplémentaire accordée individuellement à un EMPLOYEE."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="extra_permissions")
    code = models.CharField(max_length=100, db_index=True)
    granted_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="granted_permissions",
    )
    granted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "permission individuelle"
        verbose_name_plural = "permissions individuelles"
        constraints = [
            models.UniqueConstraint(fields=["user", "code"], name="accounts_userpermission_unique"),
        ]


class AuditLog(models.Model):
    """Journal d'audit en ajout seul."""

    class Action(models.TextChoices):
        LOGIN_SUCCESS = "login_success", _("Connexion réussie")
        LOGIN_FAILURE = "login_failure", _("Échec de connexion")
        LOGIN_BLOCKED = "login_blocked", _("Tentative bloquée")
        LOGOUT = "logout", _("Déconnexion")
        PASSWORD_CHANGE_SUCCESS = "password_change_success", _("Changement réussi")
        PASSWORD_CHANGE_FAILURE = "password_change_failure", _("Changement échoué")
        PASSWORD_RESET_SUCCESS = "password_reset_success", _("Réinitialisation réussie")
        PASSWORD_RESET_DENIED = "password_reset_denied", _("Réinitialisation refusée")
        # Nouvelles actions administratives (Mission 03)
        USER_CREATE = "user_create", _("Création de compte")
        USER_EDIT = "user_edit", _("Modification de compte")
        USER_ROLE_CHANGE = "user_role_change", _("Changement de type de compte")
        USER_ACTIVATE = "user_activate", _("Activation de compte")
        USER_DEACTIVATE = "user_deactivate", _("Désactivation de compte")
        USER_PERMISSIONS_CHANGE = "user_permissions_change", _("Changement de permissions")
        BRAND_CREATED = "brand_created", _("Création de marque")
        BRAND_UPDATED = "brand_updated", _("Modification de marque")
        CATEGORY_CREATED = "category_created", _("Création de catégorie")
        CATEGORY_UPDATED = "category_updated", _("Modification de catégorie")
        PRODUCT_CREATED = "product_created", _("Création de produit")
        PRODUCT_UPDATED = "product_updated", _("Modification de produit")
        # Actions inventaire (Mission 06 S3)
        INVENTORY_CREATED = "inventory_created", _("Création d'inventaire")
        INVENTORY_STARTED = "inventory_started", _("Démarrage d'inventaire")
        INVENTORY_SUBMITTED = "inventory_submitted", _("Soumission d'inventaire")
        INVENTORY_REOPENED = "inventory_reopened", _("Retour en comptage")
        INVENTORY_VALIDATED = "inventory_validated", _("Validation d'inventaire")
        INVENTORY_CANCELLED = "inventory_cancelled", _("Annulation d'inventaire")
        # Actions emballages vides (Mission 06 S5)
        CONTAINER_TYPE_CREATED = "container_type_created", _("Création de type de contenant")
        CONTAINER_TYPE_UPDATED = "container_type_updated", _("Modification de type de contenant")
        CONTAINER_ASSIGNED = "container_assigned", _("Affectation de produits")
        EMPTY_COUNT_WITH_VARIANCE = "empty_count_with_variance", _("Comptage avec écart")
        # Actions clients (Mission 07 B1)
        CUSTOMER_CREATED = "customer_created", _("Création de client")
        CUSTOMER_UPDATED = "customer_updated", _("Modification de client")
        CUSTOMER_ACTIVATED = "customer_activated", _("Activation de client")
        CUSTOMER_DEACTIVATED = "customer_deactivated", _("Désactivation de client")
        # Actions commandes (Mission 08 B1)
        ORDER_CREATED = "order_created", _("Création de commande")
        ORDER_CANCELLED = "order_cancelled", _("Annulation de commande")
        # Actions caisse (Mission 09 B1)
        CASH_ENTRY_CREATED = "cash_entry_created", _("Création d''entrée de caisse")
        CASH_EXPENSE_CREATED = "cash_expense_created", _("Création de dépense")
        CASH_CANCELLED = "cash_cancelled", _("Annulation de mouvement de caisse")
        CASH_COUNTER_OPERATION = "cash_counter_operation", _("Contre-opération de caisse")
        # Actions banque (Mission 10 B1)
        BANK_ACCOUNT_UPDATED = "bank_account_updated", _("Modification du compte bancaire")
        BANK_DEPOSIT_CREATED = "bank_deposit_created", _("Création de dépôt bancaire")
        BANK_WITHDRAWAL_CREATED = "bank_withdrawal_created", _("Création de retrait bancaire")
        BANK_TRANSACTION_CANCELLED = "bank_transaction_cancelled", _("Annulation de transaction bancaire")
        BANK_COUNTER_OPERATION = "bank_counter_operation", _("Contre-opération bancaire")
        # Actions approvisionnements (Mission 12 B1)
        PROCUREMENT_PDF_GENERATED = "procurement_pdf_generated", _("Génération de bon d'approvisionnement")
    action = models.CharField(max_length=64, choices=Action.choices, db_index=True)
    actor = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="audit_actions",
    )
    actor_label = models.CharField(max_length=150, blank=True, default="")
    target = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="audit_targets",
    )
    target_label = models.CharField(max_length=150, blank=True, default="")
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=255, blank=True, default="")
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "entrée d'audit"
        verbose_name_plural = "journal d'audit"
        ordering = ["-created_at"]
