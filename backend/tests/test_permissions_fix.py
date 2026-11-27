"""Tests des corrections permissions (Mission 11 Partie A + B)."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.models import UserPermission
from apps.accounts.registry import catalogue, user_has_permission

User = get_user_model()


def make_user(username, role):
    return User.objects.create_user(username=username, password="secret12", role=role)


def auth_client(user):
    c = Client(enforce_csrf_checks=True)
    c.get("/api/v1/auth/csrf/")
    c.force_login(user)
    return c


def csrf(c):
    return c.cookies["csrftoken"].value


class SetupMixin:
    def setUp(self):
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.super_admin = make_user("super1", User.Role.SUPER_ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)


# ---------- Partie A — attribution des permissions ----------

class UserPermissionsEndpointTests(SetupMixin, TestCase):
    def test_unknown_code_ignored(self):
        """Un code inconnu (ex. inventory.adjust) est ignoré, pas de 400."""
        c = auth_client(self.admin)
        r = c.put(
            f"/api/v1/users/{self.emp.pk}/permissions/",
            data={"permissions": ["inventory.adjust"]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf(c),
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse(
            UserPermission.objects.filter(user=self.emp, code="inventory.adjust").exists()
        )

    def test_base_permission_ignored(self):
        """Une permission base=True (ex. stock.view) est ignorée silencieusement."""
        c = auth_client(self.admin)
        r = c.put(
            f"/api/v1/users/{self.emp.pk}/permissions/",
            data={"permissions": ["stock.view"]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf(c),
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse(
            UserPermission.objects.filter(user=self.emp, code="stock.view").exists()
        )

    def test_valid_extra_permission_saved(self):
        """Une permission base=False valide est enregistrée."""
        c = auth_client(self.admin)
        r = c.put(
            f"/api/v1/users/{self.emp.pk}/permissions/",
            data={"permissions": ["stock.receive"]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf(c),
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(
            UserPermission.objects.filter(user=self.emp, code="stock.receive").exists()
        )

    def test_duplicates_ignored(self):
        """Les doublons sont dédupliqués."""
        c = auth_client(self.admin)
        r = c.put(
            f"/api/v1/users/{self.emp.pk}/permissions/",
            data={"permissions": ["stock.receive", "stock.receive"]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf(c),
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(
            UserPermission.objects.filter(user=self.emp, code="stock.receive").count(),
            1,
        )

    def test_super_admin_cannot_manage_admin_permissions(self):
        """Un SUPER_ADMIN ne peut pas gérer les permissions d'un ADMIN (403).

        C'est cohérent avec la règle métier : un ADMIN a déjà toutes les
        permissions implicitement, attribuer des UserPermission est un no-op.
        """
        target_admin = make_user("admin2", User.Role.ADMIN)
        c = auth_client(self.super_admin)
        r = c.put(
            f"/api/v1/users/{target_admin.pk}/permissions/",
            data={"permissions": ["stock.receive"]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf(c),
        )
        self.assertEqual(r.status_code, 403)
        self.assertEqual(UserPermission.objects.filter(user=target_admin).count(), 0)

    def test_admin_cannot_manage_other_admin(self):
        """Un ADMIN ne peut pas gérer les permissions d'un autre ADMIN (403)."""
        target_admin = make_user("admin2", User.Role.ADMIN)
        c = auth_client(self.admin)
        r = c.put(
            f"/api/v1/users/{target_admin.pk}/permissions/",
            data={"permissions": ["stock.receive"]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf(c),
        )
        self.assertEqual(r.status_code, 403)

    def test_other_permissions_preserved_on_update(self):
        """Modifier les permissions ne supprime pas les autres."""
        UserPermission.objects.create(user=self.emp, code="stock.receive")
        UserPermission.objects.create(user=self.emp, code="stock.issue")
        c = auth_client(self.admin)
        r = c.put(
            f"/api/v1/users/{self.emp.pk}/permissions/",
            data={"permissions": ["stock.receive"]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf(c),
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(
            UserPermission.objects.filter(user=self.emp, code="stock.receive").exists()
        )
        self.assertFalse(
            UserPermission.objects.filter(user=self.emp, code="stock.issue").exists()
        )


# ---------- Partie B — restriction bancaire ----------

class BankingPermissionsTests(SetupMixin, TestCase):
    def test_banking_view_is_not_base(self):
        """banking.view n'est plus une permission de base."""
        entry = catalogue.get("banking.view")
        self.assertIsNotNone(entry)
        self.assertFalse(entry["base"])

    def test_employee_cannot_have_banking_permission(self):
        """Attribuer banking.* à un EMPLOYEE renvoie 400."""
        c = auth_client(self.admin)
        r = c.put(
            f"/api/v1/users/{self.emp.pk}/permissions/",
            data={"permissions": ["banking.view"]},
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf(c),
        )
        self.assertEqual(r.status_code, 400)
        self.assertIn("banking.view", str(r.json()["errors"]["permissions"]))

    def test_employee_has_no_banking_access_after_migration(self):
        """Même avec un UserPermission bancaire en base, l'accès est refusé."""
        UserPermission.objects.create(user=self.emp, code="banking.view")
        self.assertFalse(user_has_permission(self.emp, "banking.view"))

    def test_admin_has_banking_access(self):
        """ADMIN a implicitement toutes les permissions bancaires."""
        self.assertTrue(user_has_permission(self.admin, "banking.view"))
        self.assertTrue(user_has_permission(self.admin, "banking.create"))
        self.assertTrue(user_has_permission(self.admin, "banking.cancel"))

    def test_super_admin_has_banking_access(self):
        self.assertTrue(user_has_permission(self.super_admin, "banking.view"))

    def test_employee_cannot_reach_banking_endpoint(self):
        """Un EMPLOYEE authentifié reçoit 403 sur /banking/."""
        UserPermission.objects.create(user=self.emp, code="banking.view")
        c = auth_client(self.emp)
        r = c.get("/api/v1/banking/transactions/")
        self.assertEqual(r.status_code, 403)

    def test_admin_reaches_banking_endpoint(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/banking/transactions/")
        self.assertEqual(r.status_code, 200)
