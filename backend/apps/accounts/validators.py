"""Validateurs personnalisés pour l'application accounts."""
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _


class UsernameNoAtValidator(UnicodeUsernameValidator):
    """Comme ``UnicodeUsernameValidator`` mais interdit le caractère ``@``.

    Le message d'erreur reste en français ; on ajoute une règle explicite
    sur ``@`` pour supprimer toute ambiguïté username / e-mail.
    """

    message = _(
        "Entrez un nom d'utilisateur valide. 150 caractères maximum. "
        "Lettres, chiffres et @/./+/-/_ uniquement."
    )
    at_message = _("Le caractère « @ » est interdit dans un nom d'utilisateur.")

    def __call__(self, value):
        super().__call__(value)
        if "@" in value:
            raise ValidationError(self.at_message, code="invalid", params={"value": value})