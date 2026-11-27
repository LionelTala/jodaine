"""Tests d'identité : rôle, username, e-mail, mot de passe, createsuperadmin."""
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management import CommandError, call_command
from django.db import IntegrityError, transaction
from django.test import TestCase

User = get_user_model()


class RoleDefaultTests(TestCase):
    def test_role_defaults_to_employee(self):
        user = User.objects.create_user(username="alice", password="secret12")
        self.assertEqual(user.role, User.Role.EMPLOYEE)


class UsernameCaseInsensitiveTests(TestCase):
    def test_username_case_insensitive_integrity(self):
        User.objects.create_user(username="Alice", password="secret12")
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                User.objects.create_user(username="alice", password="secret12")

    def test_username_case_insensitive_full_clean(self):
        User.objects.create_user(username="Alice", password="secret12")
        duplicate = User(username="alice")
        with self.assertRaises(ValidationError):
            duplicate.full_clean()


class UsernameAtCharacterTests(TestCase):
    def test_username_with_at_is_rejected(self):
        user = User(username="alice@example.com")
        with self.assertRaises(ValidationError):
            user.full_clean()


class EmailCaseInsensitiveTests(TestCase):
    def test_email_case_insensitive_integrity(self):
        User.objects.create_user(username="u1", email="Alice@Example.com", password="secret12")
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                User.objects.create_user(username="u2", email="alice@example.com", password="secret12")

    def test_email_case_insensitive_full_clean(self):
        User.objects.create_user(username="u1", email="Alice@Example.com", password="secret12")
        dup = User(username="u2", email="alice@example.com")
        with self.assertRaises(ValidationError):
            dup.full_clean()


class EmailNullTests(TestCase):
    def test_multiple_users_without_email(self):
        u1 = User.objects.create_user(username="u1", password="secret12")
        u2 = User.objects.create_user(username="u2", password="secret12")
        u3 = User.objects.create_user(username="u3", password="secret12")
        self.assertIsNone(u1.email)
        self.assertIsNone(u2.email)
        self.assertIsNone(u3.email)

    def test_empty_and_whitespace_email_normalized_to_none(self):
        u1 = User.objects.create_user(username="u1", email="", password="secret12")
        u2 = User.objects.create_user(username="u2", email="   ", password="secret12")
        u1.refresh_from_db()
        u2.refresh_from_db()
        self.assertIsNone(u1.email)
        self.assertIsNone(u2.email)

    def test_save_normalizes_email(self):
        user = User(username="u1", email="   ")
        user.set_password("secret12")
        user.save()
        user.refresh_from_db()
        self.assertIsNone(user.email)


class SuperAdminUniquenessTests(TestCase):
    def test_second_super_admin_rejected(self):
        User.objects.create_user(
            username="root", password="secret12", role=User.Role.SUPER_ADMIN
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                User.objects.create_user(
                    username="root2", password="secret12", role=User.Role.SUPER_ADMIN
                )

    def test_multiple_admins_and_employees(self):
        User.objects.create_user(username="a1", password="secret12", role=User.Role.ADMIN)
        User.objects.create_user(username="a2", password="secret12", role=User.Role.ADMIN)
        User.objects.create_user(username="e1", password="secret12", role=User.Role.EMPLOYEE)
        User.objects.create_user(username="e2", password="secret12", role=User.Role.EMPLOYEE)
        self.assertEqual(User.objects.filter(role=User.Role.ADMIN).count(), 2)
        self.assertEqual(User.objects.filter(role=User.Role.EMPLOYEE).count(), 2)


class RoleIndependenceTests(TestCase):
    def test_role_does_not_touch_staff_or_superuser(self):
        user = User.objects.create_user(
            username="admin1", password="secret12", role=User.Role.ADMIN
        )
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)

        user2 = User.objects.create_user(
            username="root", password="secret12", role=User.Role.SUPER_ADMIN
        )
        self.assertFalse(user2.is_staff)
        self.assertFalse(user2.is_superuser)


class PasswordValidationTests(TestCase):
    def test_password_too_short_rejected(self):
        with self.assertRaises(ValidationError):
            validate_password("abcde")

    def test_password_six_chars_accepted(self):
        # Ne doit pas lever.
        validate_password("abcdef")


class PasswordHashingTests(TestCase):
    def test_password_is_hashed(self):
        user = User.objects.create_user(username="hashme", password="secret12")
        self.assertNotEqual(user.password, "secret12")
        self.assertTrue(user.check_password("secret12"))


class CreateSuperAdminCommandTests(TestCase):
    def _run(self, inputs, passwords):
        out = StringIO()
        with patch("builtins.input", side_effect=inputs), patch(
            "apps.accounts.management.commands.createsuperadmin.getpass",
            side_effect=passwords,
        ):
            call_command("createsuperadmin", stdout=out)
        return out.getvalue()

    def test_creates_super_admin(self):
        self._run(["root", ""], ["secret12", "secret12"])
        user = User.objects.get(username="root")
        self.assertEqual(user.role, User.Role.SUPER_ADMIN)
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertTrue(user.is_active)
        self.assertIsNone(user.email)
        self.assertTrue(user.check_password("secret12"))

    def test_rejects_short_password(self):
        with self.assertRaises(CommandError):
            self._run(["root", ""], ["abc", "abc"])
        self.assertFalse(User.objects.filter(username="root").exists())

    def test_refuses_second_super_admin(self):
        User.objects.create_user(
            username="root", password="secret12", role=User.Role.SUPER_ADMIN
        )
        with self.assertRaises(CommandError):
            self._run(["root2", ""], ["secret12", "secret12"])
        self.assertFalse(User.objects.filter(username="root2").exists())

    def test_password_not_accepted_as_argument(self):
        # La commande ne définit aucun argument : --password doit échouer.
        with self.assertRaises((CommandError, TypeError)):
            call_command("createsuperadmin", "--password", "secret12")


class NoMissingMigrationsTests(TestCase):
    def test_no_missing_migrations(self):
        call_command("makemigrations", "--check", "--dry-run", verbosity=0)