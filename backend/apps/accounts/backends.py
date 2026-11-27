"""Backend d'authentification par username OU e-mail, insensible à la casse."""
import unicodedata

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.db.models import Q
from django.db.models.functions import Lower

User = get_user_model()

# Hachage factice pour égaliser le temps de réponse sur identifiant inconnu.
_DUMMY_HASH = make_password("__dummy__")


def _normalize_identifier(identifier):
    if identifier is None:
        return ""
    identifier = unicodedata.normalize("NFKC", identifier).strip()
    return identifier


class CaseInsensitiveBackend:
    """Authentifie par username OU e-mail (le @ désigne toujours un e-mail)."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        identifier = _normalize_identifier(username or kwargs.get("identifier") or "")
        if not identifier or password is None:
            return None

        lookup = Lower("email") if "@" in identifier else Lower("username")
        qs = User.objects.filter(**{f"{lookup}__exact": identifier.lower()})
        user = qs.first()

        if user is None:
            # Hachage factice : le temps de réponse ne doit pas révéler l'absence.
            from django.contrib.auth.hashers import check_password
            check_password(password, _DUMMY_HASH)
            return None

        if not user.is_active:
            # Même temps de réponse qu'un mot de passe incorrect.
            user.check_password(password)
            return None

        if user.check_password(password):
            return user
        return None

    def get_user(self, user_id):
        try:
            return User.objects.get(pk=user_id)
        except User.DoesNotExist:
            return None