from django.contrib.auth.models import AbstractUser


class User(AbstractUser):
    """Modèle utilisateur personnalisé.

    Volontairement vide pour la Mission 01 : il sert uniquement à poser
    AUTH_USER_MODEL avant les premières migrations. Les champs métier
    (rôles, téléphone, etc.) seront ajoutés dans une mission ultérieure.
    """

    class Meta:
        verbose_name = "utilisateur"
        verbose_name_plural = "utilisateurs"
