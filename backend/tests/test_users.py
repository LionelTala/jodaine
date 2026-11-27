"""Tests de la gestion des utilisateurs et permissions (Mission 03)."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.auth import can_manage
from apps.accounts.models import AuditLog, UserPermission
from apps.accounts.registry import (
    catalogue, effective_permissions, get_catalogue, register, user_has_permission,
)

User = get_user_model()


def make_client(user=None):
    c = Client()
    c.get("/api/v1/auth/csrf/")
    if user is not None:
        c.force_login(user)
    return c


def csrf(c):
    return c.cookies["csrftoken"].value


def api_post(c, url, data=None):
    return c.post(url, data=data or {}, content_type="application/json",
                  HTTP_X_CSRFTOKEN=csrf(c))


def api_patch(c, url, data):
    return c.patch(url, data=data, content_type="application/json",
                   HTTP_X_CSRFTOKEN=csrf(c))


def api_put(c, url, data):
    return c.put(url, data=data, content_type="application/json",
                 HTTP_X_CSRFTOKEN=csrf(c))


class CatalogueTests(TestCase):
    def test_register_rejects_invalid_code(self):
        with self.assertRaises(Exception):
            register("BadCode", "x", module="m", module_label="M")

    def test_register_rejects_duplicate(self):
        with self.assertRaises(Exception):
            register("stock.adjust", "x", module="m", module_label="M")

    def test_catalogue_contains_core_provisional(self):
        codes = {c["code"] for g in get_catalogue() for c in g["permissions"]}
        self.assertIn("stock.adjust", codes)
        self.assertIn("reports.view", codes)


class EffectivePermissionsTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username="a", password="secret12", role=User.Role.ADMIN)
        self.emp = User.objects.create_user(username="e", password="secret12", role=User.Role.EMPLOYEE)

    def test_employee_base_plus_extras(self):
        UserPermission.objects.create(user=self.emp, code="stock.adjust")
        perms = effective_permissions(self.emp)
        self.assertIn("stock.adjust", perms)

    def test_admin_has_all(self):
        self.assertEqual(set(effective_permissions(self.admin)), set(catalogue.all().keys()))

    def test_inactive_returns_empty(self):
        self.emp.is_active = False
        self.emp.save()
        self.assertEqual(effective_permissions(self.emp), [])

    def test_orphan_code_ignored(self):
        UserPermission.objects.create(user=self.emp, code="unknown.code")
        self.assertNotIn("unknown.code", effective_permissions(self.emp))

    def test_has_permission_refuses_unknown(self):
        self.assertFalse(user_has_permission(self.admin, "unknown.code"))
        self.assertFalse(user_has_permission(self.emp, "stock.adjust"))
        UserPermission.objects.create(user=self.emp, code="stock.adjust")
        self.assertTrue(user_has_permission(self.emp, "stock.adjust"))


class CanManageTests(TestCase):
    def _u(self, username, role, pk):
        return User(username=username, role=role, pk=pk)

    def test_full_matrix(self):
        root = self._u("r", User.Role.SUPER_ADMIN, 1)
        adm = self._u("a", User.Role.ADMIN, 2)
        emp = self._u("e", User.Role.EMPLOYEE, 3)
        actions = ["view", "edit", "toggle_active", "change_role", "reset_password", "manage_permissions"]

        # SUPER_ADMIN sur SUPER_ADMIN : view seule
        for a in actions:
            self.assertEqual(can_manage(root, root, a), a == "view")
        # SUPER_ADMIN sur ADMIN
        for a in actions:
            self.assertEqual(can_manage(root, adm, a), a in {
                "view", "edit", "toggle_active", "change_role", "reset_password"})
        # SUPER_ADMIN sur EMPLOYEE : tout
        for a in actions:
            self.assertTrue(can_manage(root, emp, a))
        # ADMIN sur ADMIN : view seule (y compris soi-même)
        for a in actions:
            self.assertEqual(can_manage(adm, adm, a), a == "view")
        # ADMIN sur SUPER_ADMIN : view seule
        for a in actions:
            self.assertEqual(can_manage(adm, root, a), a == "view")
        # ADMIN sur EMPLOYEE
        for a in actions:
            self.assertEqual(can_manage(adm, emp, a),
                             a in {"view", "edit", "toggle_active", "reset_password", "manage_permissions"})
        # EMPLOYEE : rien
        for a in actions:
            self.assertFalse(can_manage(emp, root, a))
            self.assertFalse(can_manage(emp, adm, a))
            self.assertFalse(can_manage(emp, emp, a))


class _BaseUsers(TestCase):
    def setUp(self):
        self.root = User.objects.create_user(
            username="root", password="secret12", role=User.Role.SUPER_ADMIN,
        )
        self.admin = User.objects.create_user(
            username="admin1", password="secret12", role=User.Role.ADMIN,
        )
        self.emp = User.objects.create_user(
            username="emp1", password="secret12", role=User.Role.EMPLOYEE,
        )


class AccessTests(_BaseUsers):
    def test_anonymous_401(self):
        c = make_client()
        r = c.get("/api/v1/users/")
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.json()["code"], "not_authenticated")

    def test_employee_403(self):
        c = make_client(self.emp)
        r = c.get("/api/v1/users/")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["code"], "permission_denied")


class ListTests(_BaseUsers):
    def test_list_and_can_field(self):
        c = make_client(self.root)
        r = c.get("/api/v1/users/")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIn("count", body)
        self.assertIn("results", body)
        usernames = [u["username"] for u in body["results"]]
        self.assertIn("emp1", usernames)
        for u in body["results"]:
            self.assertIn("can", u)

    def test_search_multi_words(self):
        self.emp.first_name = "Jean"
        self.emp.last_name = "Dupont"
        self.emp.save()
        c = make_client(self.root)
        r = c.get("/api/v1/users/?search=jean dupont")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 1)

    def test_filters_and_pagination(self):
        c = make_client(self.root)
        r = c.get("/api/v1/users/?role=ADMIN&page=1&page_size=1")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["page_size"], 1)


class CreateTests(_BaseUsers):
    def _payload(self, **over):
        base = {
            "username": "new_emp", "first_name": "A", "last_name": "B",
            "email": "", "role": "EMPLOYEE",
            "password": "abcdef", "password_confirm": "abcdef",
        }
        base.update(over)
        return base

    def test_admin_creates_employee(self):
        c = make_client(self.admin)
        r = api_post(c, "/api/v1/users/", self._payload())
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["role"], "EMPLOYEE")

    def test_super_admin_creates_admin(self):
        c = make_client(self.root)
        r = api_post(c, "/api/v1/users/", self._payload(username="new_adm", role="ADMIN"))
        self.assertEqual(r.status_code, 201, r.content)

    def test_cannot_create_super_admin(self):
        c = make_client(self.root)
        r = api_post(c, "/api/v1/users/", self._payload(username="x", role="SUPER_ADMIN"))
        self.assertEqual(r.status_code, 400)
        self.assertIn("role", r.json()["errors"])

    def test_password_mismatch(self):
        c = make_client(self.root)
        r = api_post(c, "/api/v1/users/", self._payload(password="abcdef", password_confirm="xyzabc"))
        self.assertEqual(r.status_code, 400)
        self.assertIn("password_confirm", r.json()["errors"])

    def test_short_password(self):
        c = make_client(self.root)
        r = api_post(c, "/api/v1/users/", self._payload(password="abc", password_confirm="abc"))
        self.assertEqual(r.status_code, 400)
        self.assertIn("password", r.json()["errors"])

    def test_username_uniqueness(self):
        c = make_client(self.root)
        r = api_post(c, "/api/v1/users/", self._payload(username="admin1"))
        self.assertEqual(r.status_code, 400)


class EditTests(_BaseUsers):
    def test_admin_cannot_edit_admin(self):
        c = make_client(self.admin)
        r = api_patch(c, f"/api/v1/users/{self.admin.pk}/", {"first_name": "X"})
        self.assertEqual(r.status_code, 403)

    def test_super_admin_edits_admin(self):
        c = make_client(self.root)
        r = api_patch(c, f"/api/v1/users/{self.admin.pk}/", {"first_name": "X"})
        self.assertEqual(r.status_code, 200)

    def test_username_immutable(self):
        c = make_client(self.root)
        r = api_patch(c, f"/api/v1/users/{self.emp.pk}/", {"username": "other"})
        self.assertEqual(r.status_code, 400)

    def test_role_change_requires_change_role(self):
        c = make_client(self.admin)
        r = api_patch(c, f"/api/v1/users/{self.emp.pk}/", {"role": "ADMIN"})
        self.assertEqual(r.status_code, 403)

    def test_role_change_by_super_admin_clears_extras(self):
        UserPermission.objects.create(user=self.emp, code="stock.adjust")
        c = make_client(self.root)
        r = api_patch(c, f"/api/v1/users/{self.emp.pk}/", {"role": "ADMIN"})
        self.assertEqual(r.status_code, 200)
        self.assertFalse(UserPermission.objects.filter(user=self.emp).exists())


class ToggleActiveTests(_BaseUsers):
    def test_deactivate_invalidates_sessions(self):
        c_target = make_client()
        r = c_target.post("/api/v1/auth/login/", data={
            "identifier": "emp1", "password": "secret12",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c_target))
        self.assertEqual(r.status_code, 200)

        c_admin = make_client(self.admin)
        r = api_post(c_admin, f"/api/v1/users/{self.emp.pk}/deactivate/")
        self.assertEqual(r.status_code, 200)

        r = c_target.get("/api/v1/auth/me/")
        self.assertEqual(r.status_code, 401)

    def test_reactivate_allows_login(self):
        self.emp.is_active = False
        self.emp.save()
        c_admin = make_client(self.admin)
        r = api_post(c_admin, f"/api/v1/users/{self.emp.pk}/activate/")
        self.assertEqual(r.status_code, 200)
        self.emp.refresh_from_db()
        self.assertTrue(self.emp.is_active)


class PermissionsTests(_BaseUsers):
    def test_replace_atomically(self):
        UserPermission.objects.create(user=self.emp, code="reports.view")
        c = make_client(self.admin)
        r = api_put(c, f"/api/v1/users/{self.emp.pk}/permissions/",
                    {"permissions": ["stock.adjust"]})
        self.assertEqual(r.status_code, 200)
        codes = set(UserPermission.objects.filter(user=self.emp).values_list("code", flat=True))
        self.assertEqual(codes, {"stock.adjust"})

    def test_unknown_code_rejected(self):
        c = make_client(self.admin)
        r = api_put(c, f"/api/v1/users/{self.emp.pk}/permissions/",
                    {"permissions": ["unknown.code"]})
        self.assertEqual(r.status_code, 400)

    def test_base_code_rejected(self):
        try:
            register("dummy.base", "Base", module="dummy", module_label="Dummy", base=True)
        except Exception:
            pass
        c = make_client(self.admin)
        r = api_put(c, f"/api/v1/users/{self.emp.pk}/permissions/",
                    {"permissions": ["dummy.base"]})
        self.assertEqual(r.status_code, 400)

    def test_cannot_target_admin(self):
        c = make_client(self.root)
        r = api_put(c, f"/api/v1/users/{self.admin.pk}/permissions/",
                    {"permissions": []})
        self.assertEqual(r.status_code, 403)


class NoDeleteTests(_BaseUsers):
    def test_delete_405(self):
        c = make_client(self.root)
        r = c.delete(f"/api/v1/users/{self.emp.pk}/")
        self.assertEqual(r.status_code, 405)


class AuditTests(_BaseUsers):
    def test_admin_actions_logged(self):
        c = make_client(self.root)
        api_patch(c, f"/api/v1/users/{self.emp.pk}/", {"first_name": "Z"})
        self.assertTrue(AuditLog.objects.filter(action=AuditLog.Action.USER_EDIT).exists())

    def test_logins_not_in_audit_endpoint(self):
        c = make_client(self.root)
        r = c.get("/api/v1/audit/")
        actions = [e["action"] for e in r.json()["results"]]
        self.assertNotIn("login_success", actions)
        self.assertNotIn("logout", actions)

    def test_no_password_in_audit(self):
        c = make_client(self.root)
        api_post(c, "/api/v1/users/", {
            "username": "new_x", "first_name": "A", "last_name": "B",
            "email": "", "role": "EMPLOYEE",
            "password": "abcdef", "password_confirm": "abcdef",
        })
        for entry in AuditLog.objects.all():
            self.assertNotIn("abcdef", str(entry.details))


class CatalogueApiTests(_BaseUsers):
    def test_permissions_endpoint(self):
        c = make_client(self.root)
        r = c.get("/api/v1/permissions/")
        self.assertEqual(r.status_code, 200)
        self.assertIsInstance(r.json(), list)


class MeEffectivePermissionsTests(_BaseUsers):
    def test_me_returns_effective_permissions(self):
        c = make_client(self.admin)
        r = c.get("/api/v1/auth/me/")
        self.assertEqual(r.status_code, 200)
        perms = r.json()["user"]["permissions"]
        self.assertIn("stock.adjust", perms)