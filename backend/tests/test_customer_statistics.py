"""Tests des statistiques individuelles client (Mission 13)."""
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone

from apps.accounts.models import UserPermission
from apps.catalog.models import Brand, Category
from apps.catalog.products import Product
from apps.customers.models import Customer
from apps.orders.models import Order, OrderLine, OrderSequence

User = get_user_model()


def make_user(username, role):
    return User.objects.create_user(username=username, password="secret12", role=role)


def auth_client(user):
    c = Client(enforce_csrf_checks=True)
    c.get("/api/v1/auth/csrf/")
    c.force_login(user)
    return c


class SetupMixin:
    def setUp(self):
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp, code="customers.view")
        UserPermission.objects.create(user=self.emp, code="orders.view")
        self.emp_no_orders = make_user("emp_no_orders", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp_no_orders, code="customers.view")
        self.bieres = Category.objects.get(code="BIE")
        self.brand = Brand.objects.create(name="Castel")
        self.customer = Customer.objects.create(
            name="Bar Test", phone="690123456", city="Douala",
            customer_type="BAR", created_by=self.admin,
        )

    def _make_product(self, name="Castel 65", units=12, packaging_type="CRATE"):
        return Product.objects.create(
            name=name, brand=self.brand, volume_cl=65, category=self.bieres,
            units_per_pack=units, packaging_type=packaging_type,
            purchase_price_pack=5000, sale_price_pack=6000,
            sale_price_half_pack=3000 if packaging_type == "CRATE" else None,
            sale_price_unit=600, empty_return_required=False, is_active=True,
        )

    def _make_order(self, product, quantity=1, applied="6000.00",
                    days_ago=0, fmt="PACK", upc=12, pts="CRATE"):
        now = timezone.now() - timedelta(days=days_ago) if days_ago else timezone.now()
        year = now.year
        seq, _ = OrderSequence.objects.get_or_create(
            year=year, defaults={"last_value": 0},
        )
        seq.last_value += 1
        seq.save(update_fields=["last_value", "updated_at"])
        ref = f"CMD-{year}-{seq.last_value:06d}"
        total = Decimal(applied) * quantity
        order = Order.objects.create(
            reference=ref, customer=self.customer,
            status=Order.Status.VALIDATED, payment_status=Order.PaymentStatus.PAID,
            payment_recorded_at=now, payment_recorded_by=self.admin,
            total_catalogue=total, total_discount=Decimal("0.00"),
            total_paid=total, created_by=self.admin,
        )
        Order.objects.filter(pk=order.pk).update(created_at=now)
        OrderLine.objects.create(
            order=order, product=product, format=fmt, quantity=quantity,
            units_per_pack_snapshot=upc, packaging_type_snapshot=pts,
            catalogue_unit_price=Decimal(applied), applied_unit_price=Decimal(applied),
            unit_discount=Decimal("0.00"),
            line_catalogue_total=total, line_discount_total=Decimal("0.00"),
            line_total=total,
        )
        return order


# ---------- Summary ----------

class SummaryTests(SetupMixin, TestCase):
    def test_no_orders(self):
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/statistics/")
        self.assertEqual(r.status_code, 200)
        s = r.json()["summary"]
        self.assertEqual(s["total_orders"], 0)
        self.assertEqual(s["total_amount_fcfa"], "0.00")
        self.assertEqual(s["average_order_amount_fcfa"], "0.00")
        self.assertEqual(s["total_discount_fcfa"], "0.00")
        self.assertIsNone(s["last_order_at"])
        self.assertEqual(s["distinct_products_count"], 0)

    def test_three_orders(self):
        p = self._make_product()
        self._make_order(p, quantity=2, applied="6000.00")  # 12000
        self._make_order(p, quantity=1, applied="5000.00")  # 5000
        self._make_order(p, quantity=3, applied="6000.00")  # 18000
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/statistics/")
        s = r.json()["summary"]
        self.assertEqual(s["total_orders"], 3)
        self.assertEqual(s["total_amount_fcfa"], "35000.00")
        self.assertEqual(s["average_order_amount_fcfa"], "11666.67")

    def test_distinct_products(self):
        p1 = self._make_product(name="P1")
        p2 = self._make_product(name="P2")
        self._make_order(p1)
        self._make_order(p2)
        self._make_order(p1)
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/statistics/")
        self.assertEqual(r.json()["summary"]["distinct_products_count"], 2)


# ---------- Top produits ----------

class TopProductsTests(SetupMixin, TestCase):
    def test_max_10(self):
        for i in range(15):
            p = self._make_product(name=f"P{i}")
            self._make_order(p, quantity=i + 1)
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/statistics/")
        self.assertEqual(len(r.json()["top_products"]), 10)

    def test_format_distinction(self):
        p = self._make_product()
        self._make_order(p, quantity=2, fmt="PACK", pts="CRATE")
        self._make_order(p, quantity=3, fmt="HALF", pts="CRATE")
        self._make_order(p, quantity=5, fmt="UNIT", pts="CRATE")
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/statistics/")
        formats = {x["format"]: x for x in r.json()["top_products"]}
        self.assertIn("PACK", formats)
        self.assertIn("HALF", formats)
        self.assertIn("UNIT", formats)
        self.assertEqual(formats["PACK"]["format_label"], "Casier")
        self.assertEqual(formats["HALF"]["format_label"], "Demi-casier")
        self.assertEqual(formats["UNIT"]["format_label"], "Bouteille")

    def test_order_count_distinct(self):
        p = self._make_product()
        self._make_order(p, quantity=1)
        self._make_order(p, quantity=1)
        self._make_order(p, quantity=1)
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/statistics/")
        tp = r.json()["top_products"][0]
        self.assertEqual(tp["order_count"], 3)


# ---------- Filtres temporels ----------

class DateFilterTests(SetupMixin, TestCase):
    def test_date_from_only(self):
        p = self._make_product()
        self._make_order(p, quantity=1, days_ago=60)
        self._make_order(p, quantity=1, days_ago=2)
        from datetime import date
        df = (timezone.localdate() - timedelta(days=10)).isoformat()
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/statistics/?date_from={df}")
        self.assertEqual(r.json()["summary"]["total_orders"], 1)

    def test_date_range(self):
        p = self._make_product()
        self._make_order(p, quantity=1, days_ago=30)
        self._make_order(p, quantity=1, days_ago=5)
        self._make_order(p, quantity=1, days_ago=1)
        df = (timezone.localdate() - timedelta(days=10)).isoformat()
        dt = timezone.localdate().isoformat()
        c = auth_client(self.admin)
        r = c.get(
            f"/api/v1/customers/{self.customer.pk}/statistics/?date_from={df}&date_to={dt}"
        )
        self.assertEqual(r.json()["summary"]["total_orders"], 2)

    def test_invalid_range(self):
        c = auth_client(self.admin)
        r = c.get(
            f"/api/v1/customers/{self.customer.pk}/statistics/?date_from=2026-12-01&date_to=2026-11-01"
        )
        self.assertEqual(r.status_code, 400)
        self.assertIn("date_from", r.json()["errors"])

    def test_invalid_date_format(self):
        c = auth_client(self.admin)
        r = c.get(
            f"/api/v1/customers/{self.customer.pk}/statistics/?date_from=not-a-date"
        )
        self.assertEqual(r.status_code, 400)


# ---------- Historique ----------

class HistoryTests(SetupMixin, TestCase):
    def test_paginated(self):
        p = self._make_product()
        for i in range(5):
            self._make_order(p)
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/orders/?page_size=2")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 5)
        self.assertEqual(len(r.json()["results"]), 2)

    def test_ordering(self):
        p = self._make_product()
        self._make_order(p, quantity=1, applied="1000.00")
        self._make_order(p, quantity=1, applied="5000.00")
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/orders/?ordering=total_paid")
        results = r.json()["results"]
        self.assertLessEqual(
            Decimal(results[0]["total_paid"]), Decimal(results[1]["total_paid"]),
        )

    def test_invalid_ordering_fallback(self):
        p = self._make_product()
        self._make_order(p)
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/orders/?ordering=evil")
        self.assertEqual(r.status_code, 200)

    def test_detail_url(self):
        p = self._make_product()
        order = self._make_order(p)
        c = auth_client(self.admin)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/orders/")
        self.assertEqual(r.json()["results"][0]["detail_url"], f"/api/v1/orders/{order.pk}/")


# ---------- Sécurité ----------

class SecurityTests(SetupMixin, TestCase):
    def test_anonymous_401(self):
        self.assertEqual(
            Client().get(f"/api/v1/customers/{self.customer.pk}/statistics/").status_code,
            401,
        )

    def test_employee_no_orders_permission_403(self):
        c = auth_client(self.emp_no_orders)
        r = c.get(f"/api/v1/customers/{self.customer.pk}/statistics/")
        self.assertEqual(r.status_code, 403)

    def test_customer_404(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/customers/99999/statistics/")
        self.assertEqual(r.status_code, 404)


# ---------- Performance ----------

class PerformanceTests(SetupMixin, TestCase):
    def test_statistics_queries_bounded(self):
        p = self._make_product()
        for _ in range(5):
            self._make_order(p)
        c = auth_client(self.admin)
        from django.test.utils import CaptureQueriesContext
        from django.db import connection
        with CaptureQueriesContext(connection) as ctx:
            c.get(f"/api/v1/customers/{self.customer.pk}/statistics/")
        # Filtrer les requêtes du middleware (session, savepoints, transactions)
        app_queries = [
            q for q in ctx.captured_queries
            if not any(k in q["sql"].upper() for k in (
                "SAVEPOINT", "RELEASE SAVEPOINT", "ROLLBACK TO SAVEPOINT",
                "DJANGO_SESSION", "DJANGO_ADMIN_LOG",
            ))
        ]
        # Requêtes applicatives : customer + aggregate + distinct + top = 4
        self.assertLessEqual(len(app_queries), 5)
