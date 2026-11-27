"""Tests du catalogue (Mission 05 — B1)."""
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase

from apps.accounts.models import AuditLog, UserPermission
from apps.catalog.models import (
    Brand, Category, Subcategory, format_fcfa,
)

User = get_user_model()
NBSP = "\u00a0"


def make_user(username, role):
    return User.objects.create_user(username=username, password="secret12", role=role)


class SeedCategoriesTests(TestCase):
    def test_three_categories_seeded(self):
        names = set(Category.objects.values_list("name", flat=True))
        self.assertEqual(names, {"Bières", "Jus", "Eaux"})

    def test_packaging_types(self):
        self.assertEqual(Category.objects.get(code="BIE").packaging_type, "CRATE")
        self.assertEqual(Category.objects.get(code="JUS").packaging_type, "CARTON")
        self.assertEqual(Category.objects.get(code="EAU").packaging_type, "CARTON")


class FormatFcfaTests(TestCase):
    def test_format(self):
        self.assertEqual(format_fcfa(6000), "6" + NBSP + "000" + NBSP + "FCFA")
        self.assertEqual(format_fcfa(1500), "1" + NBSP + "500" + NBSP + "FCFA")

    def test_zero_and_none(self):
        self.assertEqual(format_fcfa(0), "0" + NBSP + "FCFA")
        self.assertEqual(format_fcfa(None), "")


class SubcategoryForPriceTests(TestCase):
    def setUp(self):
        self.bieres = Category.objects.get(code="BIE")

    def test_create(self):
        sub = Subcategory.for_price(self.bieres, 6000)
        self.assertEqual(sub.reference_price, 6000)
        self.assertEqual(sub.name, "Casier à 6" + NBSP + "000" + NBSP + "FCFA")

    def test_reuse(self):
        s1 = Subcategory.for_price(self.bieres, 6000)
        s2 = Subcategory.for_price(self.bieres, 6000)
        self.assertEqual(s1.pk, s2.pk)
        self.assertEqual(Subcategory.objects.count(), 1)

    def test_invalid_price(self):
        with self.assertRaises(ValueError):
            Subcategory.for_price(self.bieres, 0)
        with self.assertRaises(ValueError):
            Subcategory.for_price(self.bieres, -10)

    def test_unique_per_category_and_price(self):
        s1 = Subcategory.for_price(self.bieres, 6000)
        eaux = Category.objects.get(code="EAU")
        s2 = Subcategory.for_price(eaux, 6000)
        self.assertNotEqual(s1.pk, s2.pk)


class BrandTests(TestCase):
    def setUp(self):
        self.root = make_user("root", User.Role.SUPER_ADMIN)

    def _client(self):
        from django.test import Client
        c = Client(enforce_csrf_checks=True)
        c.get("/api/v1/auth/csrf/")
        c.force_login(self.root)
        return c

    def _post(self, c, url, data):
        return c.post(url, data=data, content_type="application/json",
                      HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)

    def test_create(self):
        r = self._post(self._client(), "/api/v1/catalog/brands/", {"name": "Castel"})
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["name"], "Castel")

    def test_duplicate_ci(self):
        c = self._client()
        self._post(c, "/api/v1/catalog/brands/", {"name": "Castel"})
        r = self._post(c, "/api/v1/catalog/brands/", {"name": "CASTEL"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("name", r.json()["errors"])

    def test_update_and_deactivate(self):
        b = Brand.objects.create(name="Castel")
        c = self._client()
        r = c.patch(f"/api/v1/catalog/brands/{b.pk}/",
                    data={"is_active": False}, content_type="application/json",
                    HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 200)
        b.refresh_from_db()
        self.assertFalse(b.is_active)

    def test_list_search_filter_pagination(self):
        Brand.objects.create(name="Alpha")
        Brand.objects.create(name="Beta", is_active=False)
        c = self._client()
        r = c.get("/api/v1/catalog/brands/?search=al&page=1&page_size=10")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 1)
        r = c.get("/api/v1/catalog/brands/?is_active=false")
        self.assertEqual(r.json()["count"], 1)


class CategoryTests(TestCase):
    def setUp(self):
        self.root = make_user("root", User.Role.SUPER_ADMIN)

    def _client(self):
        from django.test import Client
        c = Client(enforce_csrf_checks=True)
        c.get("/api/v1/auth/csrf/")
        c.force_login(self.root)
        return c

    def _post(self, c, data):
        return c.post("/api/v1/catalog/categories/", data=data,
                      content_type="application/json",
                      HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)

    def test_create_valid(self):
        r = self._post(self._client(), {
            "name": "Sodas", "code": "SOD", "packaging_type": "CRATE",
        })
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual(body["pack_label"], "Casier")
        self.assertTrue(body["sells_half_pack"])

    def test_invalid_code(self):
        r = self._post(self._client(), {
            "name": "X", "code": "x", "packaging_type": "CRATE",
        })
        self.assertEqual(r.status_code, 400)

    def test_code_immutable(self):
        cat = Category.objects.create(name="X", code="XXX", packaging_type="CRATE")
        c = self._client()
        r = c.patch(f"/api/v1/catalog/categories/{cat.pk}/",
                    data={"code": "YYY"}, content_type="application/json",
                    HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 400)
        self.assertIn("code", r.json()["errors"])

    def test_packaging_immutable(self):
        cat = Category.objects.create(name="X", code="XXX", packaging_type="CRATE")
        c = self._client()
        r = c.patch(f"/api/v1/catalog/categories/{cat.pk}/",
                    data={"packaging_type": "CARTON"}, content_type="application/json",
                    HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 400)

    def test_rename_and_deactivate(self):
        cat = Category.objects.create(name="X", code="XXX", packaging_type="CRATE")
        c = self._client()
        r = c.patch(f"/api/v1/catalog/categories/{cat.pk}/",
                    data={"name": "Y", "is_active": False},
                    content_type="application/json",
                    HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 200)
        cat.refresh_from_db()
        self.assertEqual(cat.name, "Y")
        self.assertFalse(cat.is_active)


class PreviewTests(TestCase):
    def setUp(self):
        self.root = make_user("root", User.Role.SUPER_ADMIN)

    def _client(self):
        from django.test import Client
        c = Client()
        c.force_login(self.root)
        return c

    def test_preview_not_exists_does_not_create(self):
        cat = Category.objects.get(code="BIE")
        before = Subcategory.objects.count()
        r = self._client().get(f"/api/v1/catalog/subcategory-preview/?category={cat.pk}&price=6000")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["exists"])
        self.assertIsNone(r.json()["id"])
        self.assertEqual(Subcategory.objects.count(), before)

    def test_preview_exists(self):
        cat = Category.objects.get(code="BIE")
        sub = Subcategory.for_price(cat, 6000)
        r = self._client().get(f"/api/v1/catalog/subcategory-preview/?category={cat.pk}&price=6000")
        self.assertTrue(r.json()["exists"])
        self.assertEqual(r.json()["id"], sub.pk)

    def test_invalid_input(self):
        c = self._client()
        self.assertEqual(c.get("/api/v1/catalog/subcategory-preview/?category=999999&price=6000").status_code, 400)
        cat = Category.objects.get(code="BIE")
        self.assertEqual(c.get(f"/api/v1/catalog/subcategory-preview/?category={cat.pk}&price=abc").status_code, 400)
        self.assertEqual(c.get(f"/api/v1/catalog/subcategory-preview/?category={cat.pk}&price=-1").status_code, 400)


class PermissionsTests(TestCase):
    def setUp(self):
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        self.emp_manage = make_user("emp2", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp_manage, code="products.manage")
        self.admin = make_user("admin1", User.Role.ADMIN)

    def _client(self, user):
        from django.test import Client
        c = Client(enforce_csrf_checks=True)
        c.get("/api/v1/auth/csrf/")
        c.force_login(user)
        return c

    def test_anonymous_401(self):
        from django.test import Client
        self.assertEqual(Client().get("/api/v1/catalog/brands/").status_code, 401)

    def test_employee_reads_but_cannot_write(self):
        c = self._client(self.emp)
        self.assertEqual(c.get("/api/v1/catalog/brands/").status_code, 200)
        r = c.post("/api/v1/catalog/brands/", data={"name": "X"},
                   content_type="application/json",
                   HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 403)

    def test_employee_with_extra_can_write(self):
        c = self._client(self.emp_manage)
        r = c.post("/api/v1/catalog/brands/", data={"name": "X"},
                   content_type="application/json",
                   HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 201)

    def test_admin_can_do_everything(self):
        c = self._client(self.admin)
        r = c.post("/api/v1/catalog/brands/", data={"name": "X"},
                   content_type="application/json",
                   HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value)
        self.assertEqual(r.status_code, 201)
        self.assertEqual(c.get("/api/v1/catalog/brands/").status_code, 200)

    def test_products_view_is_base(self):
        from apps.accounts.registry import effective_permissions
        perms = effective_permissions(self.emp)
        self.assertIn("products.view", perms)
        self.assertNotIn("products.manage", perms)


class NoDeleteTests(TestCase):
    def test_delete_405(self):
        root = make_user("root", User.Role.SUPER_ADMIN)
        from django.test import Client
        c = Client()
        c.force_login(root)
        b = Brand.objects.create(name="X")
        self.assertEqual(c.delete(f"/api/v1/catalog/brands/{b.pk}/").status_code, 405)


class AuditIsolationTests(TestCase):
    def test_account_audit_does_not_show_catalog(self):
        root = make_user("root", User.Role.SUPER_ADMIN)
        from django.test import Client
        c = Client()
        c.force_login(root)
        r = c.get("/api/v1/audit/")
        self.assertEqual(r.status_code, 200)
        actions = {entry["action"] for entry in r.json()["results"]}
        for forbidden in ("brand_created", "brand_updated", "category_created", "category_updated"):
            self.assertNotIn(forbidden, actions)
