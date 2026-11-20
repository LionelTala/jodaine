from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AbstractUser
from django.core.management import call_command
from django.test import TestCase


class UserModelTests(TestCase):
    def test_auth_user_model_setting(self):
        self.assertEqual(settings.AUTH_USER_MODEL, "accounts.User")

    def test_custom_user_extends_abstract_user(self):
        user_model = get_user_model()
        self.assertTrue(issubclass(user_model, AbstractUser))
        self.assertEqual(user_model._meta.app_label, "accounts")
        self.assertEqual(user_model._meta.db_table, "accounts_user")

    def test_user_can_be_created(self):
        user = get_user_model().objects.create_user(username="test", password="Mot-de-passe-test-123")
        self.assertIsNotNone(user.pk)
        self.assertTrue(user.check_password("Mot-de-passe-test-123"))


class MigrationsTests(TestCase):
    def test_no_missing_migrations(self):
        # Lève SystemExit si un modèle a changé sans migration correspondante.
        call_command("makemigrations", "--check", "--dry-run", verbosity=0)
