"""Tests du conditionnement par produit (Mission 06 C1)."""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.models import UserPermission
from apps.catalog.models import Brand, Category, Subcategory
from apps.catalog.products import Product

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


def payload(**over):
    base = {
        "name": "Produit test",
        "brand": None,
        "volume_cl": 65,
        "category": None,
        "units_per_pack": 12,
        "purchase_price_pack": 5000,
        "sale_price_pack": 6000,
        "sale_price_half_pack": 3000,
        "sale_price_unit": 600,
        "is_active": True,
        "change_note": "",
    }
    base.update(over)
    return base


class SetupMixin:
    def setUp(self):
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        self.bieres = Category.objects.get(code="BIE")
        self.jus = Category.objects.get(code="JUS")
        self.eaux = Category.objects.get(code="EAU")
        self.jus.allow_mixed_packaging = True
        self.jus.save()
        self.brand = Brand.objects.create(name="Castel")


class MigrationDataTests(SetupMixin, TestCase):
    def test_jus_allows_mixed_packaging(self):
        self.assertTrue(self.jus.allow_mixed_packaging)

    def test_existing_products_migrated(self):
        # Un produit créé sans packaging_type prend celui de sa catégorie.
        c = auth_client(self.admin)
        r = c.post("/api/v1/catalog/products/", data=payload(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["packaging_type"], "CRATE")

    def test_existing_subcategories_have_packaging_type(self):
        # Au moins une sous-catégorie créée en B1 doit avoir un packaging_type.
        for sub in Subcategory.objects.all():
            self.assertIsNotNone(sub.packaging_type)


class ProductPackagingTests(SetupMixin, TestCase):
    def _post(self, data, user=None):
        c = auth_client(user or self.admin)
        return c.post("/api/v1/catalog/products/", data=data,
                      content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))

    def test_crate_in_jus(self):
        r = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CRATE"))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["packaging_type"], "CRATE")

    def test_carton_in_jus(self):
        r = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CARTON", sale_price_half_pack=None))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["packaging_type"], "CARTON")

    def test_crate_refused_in_eaux(self):
        r = self._post(payload(brand=self.brand.pk, category=self.eaux.pk,
                              packaging_type="CRATE"))
        self.assertEqual(r.status_code, 400)
        self.assertIn("packaging_type", r.json()["errors"])

    def test_carton_refused_in_bieres(self):
        r = self._post(payload(brand=self.brand.pk, category=self.bieres.pk,
                              packaging_type="CARTON", sale_price_half_pack=None))
        self.assertEqual(r.status_code, 400)
        self.assertIn("packaging_type", r.json()["errors"])

    def test_default_type_from_category(self):
        r = self._post(payload(brand=self.brand.pk, category=self.bieres.pk))
        self.assertEqual(r.json()["packaging_type"], "CRATE")

    def test_empty_return_default_crate(self):
        r = self._post(payload(brand=self.brand.pk, category=self.bieres.pk))
        self.assertTrue(r.json()["empty_return_required"])

    def test_empty_return_default_carton(self):
        r = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CARTON", sale_price_half_pack=None))
        self.assertFalse(r.json()["empty_return_required"])

    def test_packaging_type_immutable(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/catalog/products/", data=payload(
            brand=self.brand.pk, category=self.jus.pk, packaging_type="CRATE"),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        p = r.json()
        r2 = c.patch(f"/api/v1/catalog/products/{p['id']}/",
                     data={"packaging_type": "CARTON"},
                     content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r2.status_code, 400)
        self.assertIn("packaging_type", r2.json()["errors"])

    def test_crate_validations_for_jus_crate(self):
        # Casier dans un jus : demi obligatoire, pair
        r = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CRATE", sale_price_half_pack=None))
        self.assertEqual(r.status_code, 400)
        r = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CRATE", units_per_pack=11))
        self.assertEqual(r.status_code, 400)

    def test_carton_validations_for_jus_carton(self):
        r = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CARTON", sale_price_half_pack=3000))
        self.assertEqual(r.status_code, 400)

    def test_formats_crate(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/catalog/products/", data=payload(
            brand=self.brand.pk, category=self.jus.pk, packaging_type="CRATE"),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        formats = {f["code"]: f for f in r.json()["formats"]}
        self.assertIn("PACK", formats)
        self.assertIn("HALF", formats)
        self.assertIn("UNIT", formats)
        self.assertEqual(formats["PACK"]["bottles"], 12)
        self.assertEqual(formats["HALF"]["bottles"], 6)

    def test_formats_carton(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/catalog/products/", data=payload(
            brand=self.brand.pk, category=self.jus.pk, packaging_type="CARTON",
            sale_price_half_pack=None),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        formats = {f["code"]: f for f in r.json()["formats"]}
        self.assertIn("PACK", formats)
        self.assertNotIn("HALF", formats)
        self.assertIn("UNIT", formats)


class SubcategoryPackagingTests(SetupMixin, TestCase):
    def _post(self, data):
        c = auth_client(self.admin)
        return c.post("/api/v1/catalog/products/", data=data,
                      content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))

    def test_same_price_two_packagings_two_subcategories(self):
        a = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CRATE")).json()
        b = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CARTON", sale_price_half_pack=None,
                              name="Autre")).json()
        self.assertNotEqual(a["subcategory"]["id"], b["subcategory"]["id"])

    def test_same_type_same_price_same_subcategory(self):
        a = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CRATE", name="A")).json()
        b = self._post(payload(brand=self.brand.pk, category=self.jus.pk,
                              packaging_type="CRATE", name="B")).json()
        self.assertEqual(a["subcategory"]["id"], b["subcategory"]["id"])

    def test_preview_accepts_packaging_type(self):
        c = auth_client(self.admin)
        r = c.get(
            f"/api/v1/catalog/subcategory-preview/?category={self.jus.pk}"
            f"&price=6000&packaging_type=CRATE"
        )
        self.assertEqual(r.status_code, 200)
        self.assertIn("Casier", r.json()["name"])

    def test_preview_invalid_packaging_type(self):
        c = auth_client(self.admin)
        r = c.get(
            f"/api/v1/catalog/subcategory-preview/?category={self.jus.pk}"
            f"&price=6000&packaging_type=INVALID"
        )
        self.assertEqual(r.status_code, 400)


class EmptyReturnTests(SetupMixin, TestCase):
    def _create(self, **over):
        c = auth_client(self.admin)
        return c.post("/api/v1/catalog/products/", data=payload(
            brand=self.brand.pk, category=self.bieres.pk, **over),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()

    def test_modifiable_when_no_history(self):
        p = self._create()
        self.assertTrue(p["empty_return_required"])
        c = auth_client(self.admin)
        r = c.patch(f"/api/v1/catalog/products/{p['id']}/",
                    data={"empty_return_required": False},
                    content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["empty_return_required"])

    def test_refused_when_stock_history(self):
        p = self._create()
        c = auth_client(self.admin)
        with patch.object(Product, "has_stock_history", return_value=True):
            r = c.patch(f"/api/v1/catalog/products/{p['id']}/",
                        data={"empty_return_required": False},
                        content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_units_per_pack_refused_when_stock_history(self):
        p = self._create()
        c = auth_client(self.admin)
        with patch.object(Product, "has_stock_history", return_value=True):
            r = c.patch(f"/api/v1/catalog/products/{p['id']}/",
                        data={"units_per_pack": 24},
                        content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)


class CategoryMixedPackagingTests(SetupMixin, TestCase):
    def test_allow_mixed_packaging_default_false(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/catalog/categories/", data={
            "name": "Nouvelle", "code": "NEW", "packaging_type": "CRATE",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201)
        self.assertFalse(r.json()["allow_mixed_packaging"])

    def test_allow_mixed_packaging_patch(self):
        c = auth_client(self.admin)
        r = c.patch(f"/api/v1/catalog/categories/{self.bieres.pk}/",
                    data={"allow_mixed_packaging": True},
                    content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["allow_mixed_packaging"])

    def test_categories_list_includes_field(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/catalog/categories/")
        for cat in r.json():
            self.assertIn("allow_mixed_packaging", cat)


class PermissionsTests(SetupMixin, TestCase):
    def test_employee_reads_but_cannot_write(self):
        c = auth_client(self.emp)
        r = c.get("/api/v1/catalog/products/")
        self.assertEqual(r.status_code, 200)
        r = c.post("/api/v1/catalog/products/", data=payload(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)
