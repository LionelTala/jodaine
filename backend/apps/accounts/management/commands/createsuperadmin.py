"""Commande de création du premier SUPER_ADMIN (interactive)."""
from getpass import getpass

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email

from apps.accounts.models import User


class Command(BaseCommand):
    help = "Crée le premier SUPER_ADMIN de manière interactive."

    def handle(self, *args, **options):
        if User.objects.filter(role=User.Role.SUPER_ADMIN).exists():
            raise CommandError(
                "Un SUPER_ADMIN existe déjà. Un seul est autorisé."
            )

        username = input("Nom d'utilisateur : ").strip()
        if not username:
            raise CommandError("Le nom d'utilisateur est obligatoire.")

        email = input("Adresse e-mail (facultatif) : ").strip() or None
        if email is not None:
            try:
                validate_email(email)
            except ValidationError:
                raise CommandError("Adresse e-mail invalide.")

        password = getpass("Mot de passe : ")
        confirm = getpass("Confirmez le mot de passe : ")
        if password != confirm:
            raise CommandError("Les mots de passe ne correspondent pas.")

        user = User(
            username=username,
            email=email,
            role=User.Role.SUPER_ADMIN,
            is_staff=False,
            is_superuser=False,
            is_active=True,
        )

        # Valide les champs du modèle (username, email, role…).
        # `password` est exclu : il est vide ici et sera validé séparément
        # par `validate_password` puis haché par `set_password`.
        try:
            user.full_clean(exclude=["password"])
        except ValidationError as exc:
            raise CommandError(f"Utilisateur invalide : {exc.messages}")

        # Validateur de mot de passe (MinimumLengthValidator min_length=6).
        try:
            validate_password(password, user=user)
        except ValidationError as exc:
            raise CommandError(f"Mot de passe invalide : {exc.messages}")

        user.set_password(password)
        user.save()

        self.stdout.write(
            self.style.SUCCESS(
                f"SUPER_ADMIN « {user.username} » créé avec succès."
            )
        )