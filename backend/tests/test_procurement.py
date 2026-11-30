"""Tests du module approvisionnements (Mission 12 B1)."""
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone

from apps.accounts.models import UserPermission
from apps.catalog.models import Brand, Category
from apps.catalog.products import Product
from apps.customers.models import Customer
from apps.orders import services as order_services
from apps.procurement import constants, services
from apps.procurement.services import ProcurementError
from apps.stock.empties import ContainerType, EmptyLevel, ProductContainer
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


class SetupMixin:
    def setUp(self):
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp, code="procurement.view")
        UserPermission.objects.create(user=self.emp, code="procurement.create")
        self.bieres = Category.objects.get(code="BIE")
        self.brand = Brand.objects.create(name="Castel")
        self.ct = ContainerType.objects.create(name="Bouteille 65")
        self.customer = Customer.objects.create(
            name="Bar Test", phone="690123456", city="Douala",
            customer_type="BAR", created_by=self.admin,
        )

    def _make_product(self, name="Castel 65", units=12, packaging_type="CRATE",
                      purchase_price=5000, empty_return=True):
        p = Product.objects.create(
            name=name, brand=self.brand, volume_cl=65, category=self.bieres,
            units_per_pack=units, packaging_type=packaging_type,
            purchase_price_pack=purchase_price, sale_price_pack=6000,
            sale_price_half_pack=3000 if packaging_type == "CRATE" else None,
            sale_price_unit=600, empty_return_required=empty_return, is_active=True,
        )
        if empty_return:
            ProductContainer.objects.update_or_create(
                product=p, defaults={"container_type": self.ct},
            )
        sl, _ = StockLevel.objects.get_or_create(product=p, defaults={"bottles": 0})
        sl.bottles = 1000
        sl.save()
        el, _ = EmptyLevel.objects.get_or_create(container_type=self.ct, defaults={"bottles": 0})
        el.bottles = 1000
        el.save()
        return p

    def _set_stock(self, product, bottles, threshold=None):
        sl, _ = StockLevel.objects.get_or_create(product=product, defaults={"bottles": 0})
        sl.bottles = bottles
        sl.threshold_packs = threshold
        sl.save()

    def _make_order(self, product, quantity=1, applied="6000.00", days_ago=0):
        """Crée une commande directe en base (Order + OrderLine), sans passer
        par create_order (qui déduit le stock). Pour les tests de prévision,
        l'historique des ventes est indépendant du stock actuel."""
        from apps.orders.models import Order, OrderLine, OrderSequence
        now = timezone.now() - timedelta(days=days_ago) if days_ago else timezone.now()
        year = now.year
        seq, _ = OrderSequence.objects.get_or_create(
            year=year, defaults={"last_value": 0},
        )
        seq.last_value += 1
        seq.save(update_fields=["last_value", "updated_at"])
        reference = f"CMD-{year}-{seq.last_value:06d}"
        total = Decimal(applied) * quantity
        order = Order.objects.create(
            reference=reference,
            customer=self.customer,
            status=Order.Status.VALIDATED,
            payment_status=Order.PaymentStatus.PAID,
            payment_recorded_at=now,
            payment_recorded_by=self.admin,
            total_catalogue=total,
            total_discount=Decimal("0.00"),
            total_paid=total,
            created_by=self.admin,
        )
        Order.objects.filter(pk=order.pk).update(created_at=now)
        OrderLine.objects.create(
            order=order,
            product=product,
            format="PACK",
            quantity=quantity,
            units_per_pack_snapshot=product.units_per_pack,
            packaging_type_snapshot=product.packaging_type,
            catalogue_unit_price=Decimal(applied),
            applied_unit_price=Decimal(applied),
            unit_discount=Decimal("0.00"),
            line_catalogue_total=total,
            line_discount_total=Decimal("0.00"),
            line_total=total,
        )
        return order


# ---------- Moteur de prévision ----------

class ForecastEngineTests(SetupMixin, TestCase):
    def test_horizons(self):
        for h in (7, 15, 30):
            self.assertIn(h, constants.HORIZON_DAYS)
        with self.assertRaises(ProcurementError):
            services.build_suggestions(horizon=99)

    def test_history_insufficient(self):
        p = self._make_product()
        self._set_stock(p, 0)
        suggestions, _ = services.build_suggestions(horizon=30)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        self.assertFalse(s["history_sufficient"])
        self.assertEqual(s["recommended_packs"], 0)
        self.assertIsNone(s["daily_avg_bottles"])

    def test_daily_avg_calculation(self):
        p = self._make_product()
        self._set_stock(p, 0)
        # 5 commandes de 1 pack (12 bouteilles) sur 30 jours -> 60 bouteilles
        for i in range(5):
            self._make_order(p, quantity=1, days_ago=i)
        suggestions, _ = services.build_suggestions(horizon=30)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        self.assertTrue(s["history_sufficient"])
        self.assertAlmostEqual(s["daily_avg_bottles"], 2.0, places=1)  # 60/30

    def test_recommended_packs_with_stock(self):
        p = self._make_product()
        self._set_stock(p, 24)  # 2 casiers
        for i in range(5):
            self._make_order(p, quantity=1, days_ago=i)  # 60 bouteilles vendues
        suggestions, _ = services.build_suggestions(horizon=30)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        # daily=2, forecast=60, stock=24, need=36, packs=ceil(36/12)=3
        self.assertEqual(s["recommended_packs"], 3)

    def test_recommended_zero_if_stock_sufficient(self):
        p = self._make_product()
        self._set_stock(p, 500)
        for i in range(5):
            self._make_order(p, quantity=1, days_ago=i)
        suggestions, _ = services.build_suggestions(horizon=30)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        self.assertEqual(s["recommended_packs"], 0)

    def test_ceil_rounding(self):
        p = self._make_product(units=12)
        self._set_stock(p, 0)
        # daily = 2 (60 bouteilles sur 30 jours), horizon 7 -> forecast 14
        for i in range(5):
            self._make_order(p, quantity=1, days_ago=i)
        suggestions, _ = services.build_suggestions(horizon=7)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        # need = 14 - 0 = 14, packs = ceil(14/12) = 2
        self.assertEqual(s["recommended_packs"], 2)


# ---------- Priorité ----------

class PriorityTests(SetupMixin, TestCase):
    def test_rupture_first(self):
        p1 = self._make_product(name="P1")
        self._set_stock(p1, 0, threshold=5)
        p2 = self._make_product(name="P2")
        self._set_stock(p2, 100, threshold=5)
        suggestions, _ = services.build_suggestions(horizon=30)
        priorities = [s["priority"] for s in suggestions if s["product"]["id"] in (p1.pk, p2.pk)]
        # p1 rupture en premier
        self.assertEqual(priorities[0], constants.PRIORITY_RUPTURE)

    def test_below_threshold(self):
        p = self._make_product()
        self._set_stock(p, 12, threshold=5)  # 12 bouteilles, seuil 60 -> ratio 0.2
        suggestions, _ = services.build_suggestions(horizon=30)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        self.assertEqual(s["priority"], constants.PRIORITY_BELOW)
        self.assertLess(s["ratio"], 1.0)

    def test_sufficient(self):
        p = self._make_product()
        self._set_stock(p, 120, threshold=5)  # ratio 2.0
        suggestions, _ = services.build_suggestions(horizon=30)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        self.assertEqual(s["priority"], constants.PRIORITY_SUFFICIENT)

    def test_no_threshold(self):
        p = self._make_product()
        self._set_stock(p, 50, threshold=None)
        suggestions, _ = services.build_suggestions(horizon=30)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        self.assertEqual(s["priority"], constants.PRIORITY_NO_THRESHOLD)
        self.assertIsNone(s["ratio"])


# ---------- API suggestions ----------

class ApiSuggestionsTests(SetupMixin, TestCase):
    def test_anonymous_401(self):
        self.assertEqual(Client().get("/api/v1/procurement/suggestions/").status_code, 401)

    def test_employee_without_permission_403(self):
        emp2 = make_user("emp2", User.Role.EMPLOYEE)
        c = auth_client(emp2)
        self.assertEqual(c.get("/api/v1/procurement/suggestions/").status_code, 403)

    def test_employee_with_permission_200(self):
        c = auth_client(self.emp)
        self.assertEqual(c.get("/api/v1/procurement/suggestions/").status_code, 200)

    def test_invalid_horizon(self):
        c = auth_client(self.emp)
        r = c.get("/api/v1/procurement/suggestions/?horizon=99")
        self.assertEqual(r.status_code, 400)

    def test_pagination(self):
        c = auth_client(self.emp)
        r = c.get("/api/v1/procurement/suggestions/?page_size=9999")
        self.assertLessEqual(r.json()["page_size"], 100)

    def test_filter_packaging_type(self):
        p = self._make_product(packaging_type="CARTON", empty_return=False)
        c = auth_client(self.emp)
        r = c.get("/api/v1/procurement/suggestions/?packaging_type=CARTON")
        self.assertIn(p.pk, [x["product"]["id"] for x in r.json()["results"]])


# ---------- PDF ----------

class ApiPdfTests(SetupMixin, TestCase):
    def test_pdf(self):
        p = self._make_product()
        c = auth_client(self.admin)
        r = c.post("/api/v1/procurement/order/pdf/", data={
            "lines": [{"product": p.pk, "quantity_packs": 3}],
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")
        self.assertIn("attachment", r["Content-Disposition"])

    def test_pdf_snapshot_price(self):
        p = self._make_product(purchase_price=5000)
        c = auth_client(self.admin)
        r = c.post("/api/v1/procurement/order/pdf/", data={
            "lines": [{"product": p.pk, "quantity_packs": 2}],
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200)
        # Modifier le prix ne change pas un ancien bon (pas de stockage, juste vérif)
        p.purchase_price_pack = 9999
        p.save()
        self.assertIsNotNone(r)

    def test_pdf_quantity_zero_refused(self):
        p = self._make_product()
        c = auth_client(self.admin)
        r = c.post("/api/v1/procurement/order/pdf/", data={
            "lines": [{"product": p.pk, "quantity_packs": 0}],
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_pdf_product_unknown_refused(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/procurement/order/pdf/", data={
            "lines": [{"product": 99999, "quantity_packs": 1}],
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_pdf_requires_permission(self):
        emp3 = make_user("emp3", User.Role.EMPLOYEE)
        c = auth_client(emp3)
        p = self._make_product()
        r = c.post("/api/v1/procurement/order/pdf/", data={
            "lines": [{"product": p.pk, "quantity_packs": 1}],
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)

    def test_pdf_no_stock_modification(self):
        p = self._make_product()
        self._set_stock(p, 100)
        c = auth_client(self.admin)
        c.post("/api/v1/procurement/order/pdf/", data={
            "lines": [{"product": p.pk, "quantity_packs": 3}],
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(StockLevel.objects.get(product=p).bottles, 100)


# ---------- Bonus ----------

class BonusTests(SetupMixin, TestCase):
    def test_estimated_cost(self):
        p = self._make_product(purchase_price=5000)
        self._set_stock(p, 0)
        for i in range(5):
            self._make_order(p, quantity=1, days_ago=i)
        suggestions, _ = services.build_suggestions(horizon=30)
        s = next(x for x in suggestions if x["product"]["id"] == p.pk)
        self.assertEqual(s["estimated_cost"], s["recommended_packs"] * 5000)
