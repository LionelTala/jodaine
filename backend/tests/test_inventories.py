"""Tests des inventaires (Mission 06 S3)."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.models import UserPermission
from apps.catalog.models import Brand, Category
from apps.catalog.products import Product
from apps.stock import services
from apps.stock.inventories import Inventory, InventoryLine
from apps.stock.models import StockLevel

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


class SetupMixin(TestCase):
    def setUp(self):
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp, code="stock.inventory_start")
        self.bieres = Category.objects.get(code="BIE")
        self.brand = Brand.objects.create(name="Castel")
        self.products = []
        for i in range(2):
            self.products.append(self._create_product(name=f"Prod{i}"))


    def _create_product(self, name="Test"):
        c = auth_client(self.admin)
        r = c.post("/api/v1/catalog/products/", data={
            "name": name, "brand": self.brand.pk, "volume_cl": 65,
            "category": self.bieres.pk, "units_per_pack": 12,
            "purchase_price_pack": 5000, "sale_price_pack": 6000,
            "sale_price_half_pack": 3000, "sale_price_unit": 600,
            "is_active": True, "change_note": "",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        return Product.objects.get(pk=r.json()["id"])


class CreationTests(SetupMixin):
    def test_create_all_active(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/stock/inventories/", data={},
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["status"], "DRAFT")
        self.assertTrue(r.json()["reference"].startswith("INV-"))
        inv = Inventory.objects.get(pk=r.json()["id"])
        self.assertEqual(inv.lines.count(), 2)

    def test_create_by_category(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/stock/inventories/", data={"category": self.bieres.pk},
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.json()["category"]["id"], self.bieres.pk)

    def test_create_refused_if_open_inventory(self):
        c = auth_client(self.admin)
        c.post("/api/v1/stock/inventories/", data={},
               content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.post("/api/v1/stock/inventories/", data={},
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)


class CountTests(SetupMixin):
    def _create_and_start(self):
        c = auth_client(self.admin)
        inv = c.post("/api/v1/stock/inventories/", data={},
                     content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()
        c.post(f"/api/v1/stock/inventories/{inv['id']}/start/",
               content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        return c, inv

    def test_count_sets_theoretical_and_variance(self):
        # Stock théorique = 10 casiers + 5 bouteilles = 125
        product = self.products[0]
        services.receive(product, 10, "", self.admin)
        services.adjust(product, "IN", 0, 5, "init", self.admin)
        c, inv = self._create_and_start()
        line = c.get(f"/api/v1/stock/inventories/{inv['id']}/lines/").json()["results"]
        line = next(l for l in line if l["product"]["id"] == product.pk)
        r = c.put(f"/api/v1/stock/inventories/{inv['id']}/lines/{line['id']}/count/",
                  data={"packs": 9, "bottles": 8},
                  content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["theoretical"]["total_bottles"], 125)
        self.assertEqual(r.json()["counted_stock"]["total_bottles"], 116)
        self.assertEqual(r.json()["variance"]["bottles"], -9)
        self.assertIn("en moins", r.json()["variance"]["label"])

    def test_count_refused_if_not_in_progress(self):
        c = auth_client(self.admin)
        inv = c.post("/api/v1/stock/inventories/", data={},
                     content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()
        line = c.get(f"/api/v1/stock/inventories/{inv['id']}/lines/").json()["results"][0]
        r = c.put(f"/api/v1/stock/inventories/{inv['id']}/lines/{line['id']}/count/",
                  data={"packs": 1, "bottles": 0},
                  content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_count_refused_if_bottles_ge_units(self):
        c, inv = self._create_and_start()
        line = c.get(f"/api/v1/stock/inventories/{inv['id']}/lines/").json()["results"][0]
        r = c.put(f"/api/v1/stock/inventories/{inv['id']}/lines/{line['id']}/count/",
                  data={"packs": 0, "bottles": 12},
                  content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)


class ValidationTests(SetupMixin):
    def _prepare_submitted(self):
        for p in self.products:
            services.receive(p, 2, "", self.admin)
        c = auth_client(self.admin)
        inv = c.post("/api/v1/stock/inventories/", data={},
                     content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()
        c.post(f"/api/v1/stock/inventories/{inv['id']}/start/",
               content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        lines = c.get(f"/api/v1/stock/inventories/{inv['id']}/lines/").json()["results"]
        for line in lines:
            c.put(f"/api/v1/stock/inventories/{inv['id']}/lines/{line['id']}/count/",
                  data={"packs": 1, "bottles": 0, "justification": "casse"},
                  content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        c.post(f"/api/v1/stock/inventories/{inv['id']}/submit/",
               content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        return c, inv

    def test_validate_creates_movements(self):
        c, inv = self._prepare_submitted()
        r = c.post(f"/api/v1/stock/inventories/{inv['id']}/validate/",
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["status"], "VALIDATED")
        for p in self.products:
            self.assertEqual(StockLevel.objects.get(product=p).bottles, 12)

    def test_validate_idempotent(self):
        c, inv = self._prepare_submitted()
        c.post(f"/api/v1/stock/inventories/{inv['id']}/validate/",
               content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.post(f"/api/v1/stock/inventories/{inv['id']}/validate/",
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)


class CancelTests(SetupMixin):
    def test_cancel_refused_from_validated(self):
        self.products[0]
        c = auth_client(self.admin)
        inv = c.post("/api/v1/stock/inventories/", data={},
                     content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()
        # Force status VALIDATED sans passer par le service (test direct)
        Inventory.objects.filter(pk=inv["id"]).update(status="VALIDATED")
        r = c.post(f"/api/v1/stock/inventories/{inv['id']}/cancel/",
                   data={"reason": "erreur"}, content_type="application/json",
                   HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)
