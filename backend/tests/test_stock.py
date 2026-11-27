"""Tests du noyau de stock (Mission 06 S1)."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.models import UserPermission
from apps.catalog.models import Brand, Category
from apps.catalog.products import Product
from apps.stock.models import StockLevel, StockMovement
from apps.stock.services import (
    StockError, describe_stock, issue_for_sale, stock_state,
)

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


def payload_product(**over):
    base = {
        "name": "Castel 65", "brand": None, "volume_cl": 65, "category": None,
        "units_per_pack": 12, "purchase_price_pack": 5000, "sale_price_pack": 6000,
        "sale_price_half_pack": 3000, "sale_price_unit": 600,
        "is_active": True, "change_note": "",
    }
    base.update(over)
    return base


class DescribeStockTests(TestCase):
    def test_crate_plural(self):
        r = describe_stock(88, 12, "CRATE")
        self.assertEqual(r["packs"], 7)
        self.assertEqual(r["loose_bottles"], 4)
        self.assertIn("7 casiers", r["label"])
        self.assertIn("4 bouteilles", r["label"])

    def test_carton_plural(self):
        r = describe_stock(123, 12, "CARTON")
        self.assertEqual(r["label"], "10 cartons et 3 bouteilles")

    def test_half_crate(self):
        self.assertEqual(describe_stock(6, 12, "CRATE")["label"], "1 demi-casier")
        self.assertEqual(describe_stock(42, 12, "CRATE")["label"], "3 casiers et demi")

    def test_singular(self):
        self.assertEqual(describe_stock(12, 12, "CRATE")["label"], "1 casier")
        self.assertEqual(describe_stock(1, 12, "CRATE")["label"], "1 bouteille")

    def test_zero(self):
        self.assertEqual(describe_stock(0, 12, "CRATE")["label"], "0")


class StockStateTests(TestCase):
    def test_rupture_without_threshold(self):
        state, label = stock_state(0, None, 12)
        self.assertEqual(state, "RUPTURE")

    def test_not_configured(self):
        state, _ = stock_state(50, None, 12)
        self.assertEqual(state, "NOT_CONFIGURED")

    def test_normal(self):
        state, _ = stock_state(96, 3, 12)  # 8 casiers de 12
        self.assertEqual(state, "NORMAL")

    def test_low(self):
        state, _ = stock_state(36, 3, 12)  # 3 casiers
        self.assertEqual(state, "LOW")
        state, _ = stock_state(24, 3, 12)  # 2 casiers
        self.assertEqual(state, "LOW")

    def test_critical(self):
        state, _ = stock_state(18, 3, 12)
        self.assertEqual(state, "CRITICAL")


class SetupMixin:
    def setUp(self):
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        self.emp_receive = make_user("emp2", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp_receive, code="stock.receive")
        self.bieres = Category.objects.get(code="BIE")
        self.jus = Category.objects.get(code="JUS")
        self.brand = Brand.objects.create(name="Castel")

    def _create_product(self, **over):
        c = auth_client(self.admin)
        return c.post("/api/v1/catalog/products/", data=payload_product(
            brand=self.brand.pk, category=self.bieres.pk, **over),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()


class ServiceTests(SetupMixin, TestCase):
    def test_receive_creates_movement_and_level(self):
        p = self._create_product()
        product = Product.objects.get(pk=p["id"])
        mv = StockMovement.objects.create  # noqa
        from apps.stock import services
        movement = services.receive(product, 3, "BL-001", self.admin)
        self.assertEqual(movement.bottles_delta, 36)
        level = StockLevel.objects.get(product=product)
        self.assertEqual(level.bottles, 36)

    def test_receive_refuses_inactive_product(self):
        p = self._create_product(is_active=False)
        product = Product.objects.get(pk=p["id"])
        from apps.stock import services
        with self.assertRaises(StockError):
            services.receive(product, 1, "", self.admin)

    def test_issue_refuses_negative(self):
        p = self._create_product()
        product = Product.objects.get(pk=p["id"])
        from apps.stock import services
        services.receive(product, 1, "", self.admin)  # 12 bouteilles
        with self.assertRaises(StockError):
            services.issue(product, "BREAKAGE", 2, 0, "casse", self.admin)

    def test_opening_once(self):
        p = self._create_product()
        product = Product.objects.get(pk=p["id"])
        from apps.stock import services
        services.opening(product, 2, 0, self.admin)
        with self.assertRaises(StockError):
            services.opening(product, 1, 0, self.admin)

    def test_reverse_creates_inverse(self):
        p = self._create_product()
        product = Product.objects.get(pk=p["id"])
        from apps.stock import services
        mv = services.receive(product, 1, "", self.admin)
        services.reverse_movement(mv, "erreur", self.admin)
        level = StockLevel.objects.get(product=product)
        self.assertEqual(level.bottles, 0)
        with self.assertRaises(StockError):
            services.reverse_movement(mv, "encore", self.admin)

    def test_issue_for_sale_idempotent(self):
        p = self._create_product()
        product = Product.objects.get(pk=p["id"])
        from apps.stock import services
        services.receive(product, 5, "", self.admin)
        issue_for_sale("sale-1", [(product, 1, 0)], self.admin)
        issue_for_sale("sale-1", [(product, 1, 0)], self.admin)  # idempotent
        self.assertEqual(
            StockMovement.objects.filter(source_type="sale", source_id="sale-1").count(),
            1,
        )

    def test_has_stock_history_reflects_movements(self):
        p = self._create_product()
        product = Product.objects.get(pk=p["id"])
        self.assertFalse(product.has_stock_history)
        from apps.stock import services
        services.receive(product, 1, "", self.admin)
        product.refresh_from_db()
        self.assertTrue(product.has_stock_history)
        with self.assertRaises(ValueError):
            product.units_per_pack = 24
            product.save()


class ApiTests(SetupMixin, TestCase):
    def test_anonymous_401(self):
        self.assertEqual(Client().get("/api/v1/stock/levels/").status_code, 401)

    def test_employee_without_permission_403(self):
        c = auth_client(self.emp)
        r = c.post("/api/v1/stock/receipts/", data={
            "product": 1, "packs": 1,
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)

    def test_admin_complete_flow(self):
        p = self._create_product()
        c = auth_client(self.admin)
        token = csrf(c)
        # Receipt
        r = c.post("/api/v1/stock/receipts/", data={
            "product": p["id"], "packs": 2,
        }, content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201, r.content)
        # Levels
        r = c.get(f"/api/v1/stock/levels/{p['id']}/")
        self.assertEqual(r.json()["stock"]["total_bottles"], 24)
        self.assertEqual(r.json()["state"], "NOT_CONFIGURED")
        # Threshold
        r = c.put(f"/api/v1/stock/levels/{p['id']}/threshold/",
                  data={"threshold_packs": 3}, content_type="application/json",
                  HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 200)
        # Alerts (state = LOW ou CRITICAL maintenant)
        r = c.get("/api/v1/stock/alerts/")
        self.assertGreaterEqual(r.json()["count"], 1)
        # Summary
        r = c.get("/api/v1/stock/summary/")
        self.assertIn("NORMAL", r.json()["counts"])

    def test_movements_no_delete_patch(self):
        p = self._create_product()
        c = auth_client(self.admin)
        token = csrf(c)
        c.post("/api/v1/stock/receipts/", data={
            "product": p["id"], "packs": 1,
        }, content_type="application/json", HTTP_X_CSRFTOKEN=token)
        r = c.get("/api/v1/stock/movements/")
        mv_id = r.json()["results"][0]["id"]
        self.assertEqual(
            c.delete("/api/v1/stock/movements/", HTTP_X_CSRFTOKEN=token).status_code,
            405,
        )
        self.assertEqual(
            c.patch("/api/v1/stock/movements/", data={},
                    content_type="application/json",
                    HTTP_X_CSRFTOKEN=token).status_code,
            405,
        )
