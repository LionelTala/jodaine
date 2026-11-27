"""Tests des produits, prix et historique tarifaire (Mission 05 B2)."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.models import AuditLog, UserPermission
from apps.catalog.models import Brand, Category
from apps.catalog.products import ProductPriceVersion, format_volume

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


def payload_crate(**over):
    base = {
        "name": "Castel 65", "brand": None, "volume_cl": 65, "category": None,
        "units_per_pack": 12, "purchase_price_pack": 5000, "sale_price_pack": 6000,
        "sale_price_half_pack": 3000, "sale_price_unit": 600,
        "is_active": True, "change_note": "",
    }
    base.update(over)
    return base


def payload_carton(**over):
    base = {
        "name": "Jus d'orange", "brand": None, "volume_cl": 100, "category": None,
        "units_per_pack": 12, "purchase_price_pack": 5000, "sale_price_pack": 6000,
        "sale_price_half_pack": None, "sale_price_unit": 600,
        "is_active": True, "change_note": "",
    }
    base.update(over)
    return base


class FormatTests(TestCase):
    def test_format_volume(self):
        self.assertEqual(format_volume(65), "65 cl")
        self.assertEqual(format_volume(100), "1 L")
        self.assertEqual(format_volume(150), "1,5 L")
        self.assertEqual(format_volume(125), "1,25 L")
        self.assertEqual(format_volume(500), "5 L")


class SetupMixin:
    def setUp(self):
        self.root = make_user("root", User.Role.SUPER_ADMIN)
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        self.emp_mgr = make_user("emp2", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp_mgr, code="products.manage")
        self.bieres = Category.objects.get(code="BIE")
        self.jus = Category.objects.get(code="JUS")
        self.brand = Brand.objects.create(name="Castel")


class ProductCreateTests(SetupMixin, TestCase):
    def _post(self, user, data):
        c = auth_client(user)
        return c.post("/api/v1/catalog/products/", data=data,
                      content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))

    def test_create_crate(self):
        r = self._post(self.admin, payload_crate(brand=self.brand.pk, category=self.bieres.pk))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertTrue(r.json()["reference"].startswith("BIE-"))

    def test_create_carton(self):
        r = self._post(self.admin, payload_carton(brand=self.brand.pk, category=self.jus.pk))
        self.assertEqual(r.status_code, 201, r.content)

    def test_half_required_for_crate(self):
        r = self._post(self.admin, payload_crate(
            brand=self.brand.pk, category=self.bieres.pk, sale_price_half_pack=None))
        self.assertEqual(r.status_code, 400)

    def test_half_forbidden_for_carton(self):
        r = self._post(self.admin, payload_carton(
            brand=self.brand.pk, category=self.jus.pk, sale_price_half_pack=3000))
        self.assertEqual(r.status_code, 400)

    def test_units_must_be_even_for_crate(self):
        r = self._post(self.admin, payload_crate(
            brand=self.brand.pk, category=self.bieres.pk, units_per_pack=11))
        self.assertEqual(r.status_code, 400)

    def test_inactive_brand_rejected(self):
        self.brand.is_active = False
        self.brand.save()
        r = self._post(self.admin, payload_crate(brand=self.brand.pk, category=self.bieres.pk))
        self.assertEqual(r.status_code, 400)

    def test_inactive_category_rejected(self):
        self.bieres.is_active = False
        self.bieres.save()
        r = self._post(self.admin, payload_crate(brand=self.brand.pk, category=self.bieres.pk))
        self.assertEqual(r.status_code, 400)

    def test_duplicate_signature(self):
        self._post(self.admin, payload_crate(brand=self.brand.pk, category=self.bieres.pk))
        r = self._post(self.admin, payload_crate(brand=self.brand.pk, category=self.bieres.pk))
        self.assertEqual(r.status_code, 400)

    def test_reference_sequence(self):
        r1 = self._post(self.admin, payload_crate(
            brand=self.brand.pk, category=self.bieres.pk, name="A"))
        r2 = self._post(self.admin, payload_crate(
            brand=self.brand.pk, category=self.bieres.pk, name="B"))
        self.assertEqual(r1.json()["reference"], "BIE-0001")
        self.assertEqual(r2.json()["reference"], "BIE-0002")

    def test_employee_without_manage_403(self):
        r = self._post(self.emp, payload_crate(brand=self.brand.pk, category=self.bieres.pk))
        self.assertEqual(r.status_code, 403)


class SubcategoryRulesTests(SetupMixin, TestCase):
    def _create(self, **over):
        c = auth_client(self.admin)
        return c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk, **over),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()

    def test_same_price_same_subcategory(self):
        a = self._create(name="A", sale_price_pack=6000)
        b = self._create(name="B", sale_price_pack=6000)
        self.assertEqual(a["subcategory"]["id"], b["subcategory"]["id"])

    def test_other_price_creates_subcategory(self):
        a = self._create(name="A", sale_price_pack=6000)
        b = self._create(name="B", sale_price_pack=7000)
        self.assertNotEqual(a["subcategory"]["id"], b["subcategory"]["id"])


class ProductPermissionsTests(SetupMixin, TestCase):
    def test_anonymous_401(self):
        self.assertEqual(Client().get("/api/v1/catalog/products/").status_code, 401)

    def test_employee_reads_without_purchase_price(self):
        c = auth_client(self.admin)
        c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        c2 = auth_client(self.emp)
        r = c2.get("/api/v1/catalog/products/")
        self.assertEqual(r.status_code, 200)
        for item in r.json()["results"]:
            self.assertIsNone(item["purchase_price_pack"])

    def test_admin_sees_purchase_price(self):
        c = auth_client(self.admin)
        c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.get("/api/v1/catalog/products/")
        self.assertIsNotNone(r.json()["results"][0]["purchase_price_pack"])


class ProductUpdateTests(SetupMixin, TestCase):
    def _create(self):
        c = auth_client(self.admin)
        return c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()

    def test_category_immutable(self):
        p = self._create()
        c = auth_client(self.admin)
        r = c.patch(f"/api/v1/catalog/products/{p['id']}/",
                    data={"category": self.jus.pk}, content_type="application/json",
                    HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_price_change_creates_version(self):
        p = self._create()
        c = auth_client(self.admin)
        r = c.patch(f"/api/v1/catalog/products/{p['id']}/",
                    data={"sale_price_pack": 7000}, content_type="application/json",
                    HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200)
        self.assertIsNotNone(r.json()["subcategory_changed"])
        self.assertEqual(ProductPriceVersion.objects.filter(product_id=p["id"]).count(), 2)

    def test_name_change_does_not_create_version(self):
        p = self._create()
        c = auth_client(self.admin)
        c.patch(f"/api/v1/catalog/products/{p['id']}/",
                data={"name": "Autre"}, content_type="application/json",
                HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(ProductPriceVersion.objects.filter(product_id=p["id"]).count(), 1)


class PriceHistoryTests(SetupMixin, TestCase):
    def _create(self):
        c = auth_client(self.admin)
        return c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()

    def test_history_returns_initial(self):
        p = self._create()
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/catalog/products/{p['id']}/price-history/")
        self.assertEqual(r.status_code, 200)
        versions = r.json()["results"]
        self.assertEqual(len(versions), 1)
        self.assertTrue(versions[0]["is_initial"])


class VersionImmutabilityTests(SetupMixin, TestCase):
    def test_version_cannot_be_updated(self):
        c = auth_client(self.admin)
        p = c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()
        v = ProductPriceVersion.objects.filter(product_id=p["id"]).first()
        v.sale_price_pack = 9999
        with self.assertRaises(ValueError):
            v.save()

    def test_version_cannot_be_deleted(self):
        c = auth_client(self.admin)
        p = c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()
        v = ProductPriceVersion.objects.filter(product_id=p["id"]).first()
        with self.assertRaises(ValueError):
            v.delete()


class DeleteTests(SetupMixin, TestCase):
    def test_delete_405(self):
        c = auth_client(self.admin)
        p = c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()
        r = c.delete(f"/api/v1/catalog/products/{p['id']}/",
                     HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 405)


class AuditTests(SetupMixin, TestCase):
    def test_product_actions_logged(self):
        c = auth_client(self.admin)
        c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertTrue(AuditLog.objects.filter(action="product_created").exists())

    def test_account_audit_hides_product_actions(self):
        c = auth_client(self.admin)
        c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.get("/api/v1/audit/")
        actions = [e["action"] for e in r.json()["results"]]
        self.assertNotIn("product_created", actions)


class CountersTests(SetupMixin, TestCase):
    def test_brand_product_count(self):
        c = auth_client(self.admin)
        c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.get("/api/v1/catalog/brands/")
        item = next(b for b in r.json()["results"] if b["id"] == self.brand.pk)
        self.assertEqual(item["product_count"], 1)

    def test_category_counts(self):
        c = auth_client(self.admin)
        c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.get("/api/v1/catalog/categories/")
        bieres = next(x for x in r.json() if x["id"] == self.bieres.pk)
        self.assertEqual(bieres["product_count"], 1)
        self.assertEqual(bieres["subcategory_count"], 1)

    def test_subcategory_has_products_filter(self):
        c = auth_client(self.admin)
        p = c.post("/api/v1/catalog/products/", data=payload_crate(
            brand=self.brand.pk, category=self.bieres.pk),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()
        # Change le prix pour créer une 2e sous-catégorie sans produit
        c.patch(f"/api/v1/catalog/products/{p['id']}/",
                data={"sale_price_pack": 7000}, content_type="application/json",
                HTTP_X_CSRFTOKEN=csrf(c))
        r = c.get(f"/api/v1/catalog/subcategories/?category={self.bieres.pk}&has_products=true")
        codes = [s["reference_price"] for s in r.json()]
        self.assertEqual(codes, [7000])