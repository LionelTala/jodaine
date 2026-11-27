"""Validations du module caisse."""
from django.core.exceptions import ValidationError

MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024  # 5 Mo
ALLOWED_MIME_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
}


def validate_attachment(file):
    """Valide le type MIME et la taille d'une pièce jointe."""
    if file is None:
        return
    content_type = getattr(file, "content_type", "")
    if content_type not in ALLOWED_MIME_TYPES:
        raise ValidationError(
            "Type de fichier non autorisé (PDF, JPG, JPEG, PNG uniquement)."
        )
    if file.size > MAX_ATTACHMENT_SIZE:
        raise ValidationError("Fichier trop volumineux (5 Mo maximum).")
