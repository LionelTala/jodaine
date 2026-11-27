
from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _


class AuditLog(models.Model):
    class Action(models.TextChoices):
        LOGIN_SUCCESS = "login_success", _("Connexion réussie")
        LOGIN_FAILURE = "login_failure", _("Échec de connexion")
        LOGIN_BLOCKED = "login_blocked", _("Tentative bloquée")
        LOGOUT = "logout", _("Déconnexion")
        PASSWORD_CHANGE_SUCCESS = "password_change_success", _("Changement de mot de passe réussi")
        PASSWORD_CHANGE_FAILURE = "password_change_failure", _("Changement de mot de passe échoué")
        PASSWORD_RESET_SUCCESS = "password_reset_success", _("Réinitialisation réussie")
        PASSWORD_RESET_DENIED = "password_reset_denied", _("Réinitialisation refusée")

    class Result(models.TextChoices):
        SUCCESS = "success", _("Succès")
        FAILURE = "failure", _("Échec")
        DENIED = "denied", _("Refusé")
        BLOCKED = "blocked", _("Bloqué")

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="audit_actions",
    )
    actor_label = models.CharField(max_length=150, blank=True, default="")
    target = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="audit_targets",
    )
    target_label = models.CharField(max_length=150, blank=True, default="")
    action = models.CharField(max_length=64, choices=Action.choices, db_index=True)
    result = models.CharField(max_length=16, choices=Result.choices)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=255, blank=True, default="")
    details = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "entrée d'audit"
        verbose_name_plural = "journal d'audit"
        ordering = ["-created_at"]