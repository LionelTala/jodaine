"""Validations du module clients."""
import re

from django.core.exceptions import ValidationError

# Format souple : chiffres, "+" initial, espaces et tirets.
# 6 à 30 caractères. Volontairement permissif : la mission demande de ne pas
# bloquer inutilement plusieurs clients partageant un même numéro.
_PHONE_RE = re.compile(r"^\+?[0-9][0-9\s\-]{4,28}[0-9]$")


def normalize_phone(value):
    """Normalise un numéro : espaces multiples réduits, trim."""
    if not value:
        return ""
    return " ".join(str(value).split())


def validate_phone(value):
    """Valide un numéro de téléphone au format souple.

    Ne lève pas d'erreur sur un numéro vide (le champ est obligatoire côté
    serializer, pas côté validateur).
    """
    v = normalize_phone(value)
    if not v:
        return ""
    if not _PHONE_RE.match(v):
        raise ValidationError("Numéro de téléphone invalide.")
    return v
