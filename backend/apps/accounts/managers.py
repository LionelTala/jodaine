"""Gestionnaires personnalisés pour le modèle User."""
from django.contrib.auth.models import UserManager as DjangoUserManager


class UserManager(DjangoUserManager):
    """Gestionnaire qui normalise les e-mails vides en ``None``.

    Le ``UserManager`` de Django convertit ``None`` en ``""`` dans
    ``create_user`` / ``create_superuser``. On rétablit la règle métier :
    un e-mail absent doit être stocké ``NULL`` en base, jamais ``""``.
    """

    @staticmethod
    def _normalize_email(email):
        if email is None:
            return None
        email = email.strip()
        return email or None

    def _create_user(self, username, email, password, **extra_fields):
        email = self._normalize_email(email)
        return super()._create_user(username, email, password, **extra_fields)

    def create_user(self, username, email=None, password=None, **extra_fields):
        email = self._normalize_email(email)
        return super().create_user(username, email, password, **extra_fields)

    def create_superuser(self, username, email=None, password=None, **extra_fields):
        email = self._normalize_email(email)
        return super().create_superuser(username, email, password, **extra_fields)