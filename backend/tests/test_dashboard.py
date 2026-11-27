"""Tests du tableau de bord (Mission 11 Partie C + D + E)."""
from datetime import date, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone

from apps.accounts.models import UserPermission
from apps.cash import services as cash_services
from apps.banking import services as banking_services
from apps.customers.models import Customer
from apps.dashboard import services as dash_services
from apps.orders import services as order_services
from apps.catalog.models import Brand, Category
from apps.catalog.products import Product
from apps.stock.empties import ContainerType, EmptyLevel, ProductContainer
from apps.stock.models import StockLevel, StockMovement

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
        self.super_admin = make_user("super1", User.Role.SUPER_ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)

    def _url(self, **params):
        q = "&".join(f"{k}={v}" for k, v in params.items())
        return f"/api/v1/dashboard/summary/?{q}" if q else "/api/v1/dashboard/summary/"


# ---------- Rôles et permissions ----------

class DashboardRoleTests(SetupMixin, TestCase):
    def test_anonymous_401(self):
        self.assertEqual(Client().get(self._url()).status_code, 401)

    def test_employee_no_permission_all_null(self):
        c = auth_client(self.emp)
        r = c.get(self._url())
        self.assertEqual(r.status_code, 200)
        for key in ("sales", "customers", "stock", "cash", "banking"):
            self.assertIsNone(r.json()["modules"][key])

    def test_employee_stock_only(self):
        UserPermission.objects.create(user=self.emp, code="stock.view")
        c = auth_client(self.emp)
        r = c.get(self._url())
        self.assertIsNotNone(r.json()["modules"]["stock"])
        self.assertIsNone(r.json()["modules"]["sales"])
        self.assertIsNone(r.json()["modules"]["banking"])

    def test_employee_stock_and_customers(self):
        UserPermission.objects.create(user=self.emp, code="stock.view")
        UserPermission.objects.create(user=self.emp, code="customers.view")
        c = auth_client(self.emp)
        r = c.get(self._url())
        self.assertIsNotNone(r.json()["modules"]["stock"])
        self.assertIsNotNone(r.json()["modules"]["customers"])
        self.assertIsNone(r.json()["modules"]["banking"])

    def test_employee_with_banking_permission_still_no_banking(self):
        # Défense en profondeur : même avec UserPermission(banking.view),
        # un EMPLOYEE ne voit pas le module banque.
        UserPermission.objects.create(user=self.emp, code="banking.view")
        c = auth_client(self.emp)
        r = c.get(self._url())
        self.assertIsNone(r.json()["modules"]["banking"])

    def test_admin_all_modules(self):
        c = auth_client(self.admin)
        r = c.get(self._url())
        for key in ("sales", "customers", "stock", "cash", "banking"):
            self.assertIsNotNone(r.json()["modules"][key], f"module {key} absent")

    def test_super_admin_all_modules(self):
        c = auth_client(self.super_admin)
        r = c.get(self._url())
        for key in ("sales", "customers", "stock", "cash", "banking"):
            self.assertIsNotNone(r.json()["modules"][key])


# ---------- Périodes ----------

class DashboardPeriodTests(SetupMixin, TestCase):
    def _client(self):
        return auth_client(self.admin)

    def _assert_period(self, response, label_contains, df, dt):
        p = response.json()["period"]
        self.assertIn(label_contains, p["label"])
        self.assertEqual(p["date_from"], df.isoformat())
        self.assertEqual(p["date_to"], dt.isoformat())

    def test_today(self):
        today = timezone.localdate()
        r = self._client().get(self._url(period="today"))
        self._assert_period(r, "Aujourd", today, today)

    def test_yesterday(self):
        y = timezone.localdate() - timedelta(days=1)
        r = self._client().get(self._url(period="yesterday"))
        self._assert_period(r, "Hier", y, y)

    def test_this_week(self):
        today = timezone.localdate()
        start = today - timedelta(days=today.weekday())
        r = self._client().get(self._url(period="this_week"))
        self._assert_period(r, "semaine", start, today)

    def test_this_month(self):
        today = timezone.localdate()
        start = today.replace(day=1)
        r = self._client().get(self._url(period="this_month"))
        self._assert_period(r, "Ce mois", start, today)

    def test_last_month(self):
        today = timezone.localdate()
        first_this = today.replace(day=1)
        last_prev = first_this - timedelta(days=1)
        start = last_prev.replace(day=1)
        r = self._client().get(self._url(period="last_month"))
        self._assert_period(r, "Mois pr", start, last_prev)

    def test_this_year(self):
        today = timezone.localdate()
        start = today.replace(month=1, day=1)
        r = self._client().get(self._url(period="this_year"))
        self._assert_period(r, "ann", start, today)

    def test_custom(self):
        r = self._client().get(self._url(
            period="custom", date_from="2026-11-01", date_to="2026-11-15",
        ))
        p = r.json()["period"]
        self.assertEqual(p["date_from"], "2026-11-01")
        self.assertEqual(p["date_to"], "2026-11-15")

    def test_custom_inverted_dates_normalized(self):
        r = self._client().get(self._url(
            period="custom", date_from="2026-11-15", date_to="2026-11-01",
        ))
        p = r.json()["period"]
        self.assertLessEqual(p["date_from"], p["date_to"])


# ---------- Agrégations ----------

class DashboardAggregationTests(SetupMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.bieres = Category.objects.get(code="BIE")
        self.brand = Brand.objects.create(name="Castel")
        self.ct = ContainerType.objects.create(name="Bouteille 65")
        self.customer = Customer.objects.create(
            name="Bar Test", phone="690123456", city="Douala",
            customer_type="BAR", created_by=self.admin,
        )

    def _make_product(self, name="Castel 65", units=12):
        p = Product.objects.create(
            name=name, brand=self.brand, volume_cl=65, category=self.bieres,
            units_per_pack=units, packaging_type="CRATE",
            purchase_price_pack=5000, sale_price_pack=6000,
            sale_price_half_pack=3000, sale_price_unit=600,
            empty_return_required=True, is_active=True,
        )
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

    def _make_order(self, product, quantity=1, applied="6000.00"):
        payload = {
            "customer": self.customer.pk,
            "lines": [{
                "product": product.pk, "format": "PACK",
                "quantity": quantity, "applied_unit_price": applied,
            }],
        }
        return order_services.create_order(payload, self.admin)

    def test_sales_revenue(self):
        p = self._make_product()
        self._make_order(p, quantity=2, applied="6000.00")  # 12000
        self._make_order(p, quantity=1, applied="5000.00")  # 5000
        r = auth_client(self.admin).get(self._url(period="this_month"))
        self.assertEqual(r.json()["modules"]["sales"]["revenue"], "17000.00")
        self.assertEqual(r.json()["modules"]["sales"]["orders_count"], 2)

    def test_top_products_max_5(self):
        products = [self._make_product(name=f"P{i}", units=12) for i in range(6)]
        for i, p in enumerate(products):
            self._make_order(p, quantity=i + 1)  # 1,2,3,4,5,6
        r = auth_client(self.admin).get(self._url(period="this_month"))
        top = r.json()["modules"]["sales"]["top_products"]
        self.assertEqual(len(top), 5)
        # Triés par quantité décroissante
        quantities = [t["quantity"] for t in top]
        self.assertEqual(quantities, sorted(quantities, reverse=True))

    def test_stock_rupture(self):
        p = self._make_product()
        sl = StockLevel.objects.get(product=p)
        sl.bottles = 0
        sl.save()
        r = auth_client(self.admin).get(self._url(period="this_month"))
        self.assertGreaterEqual(r.json()["modules"]["stock"]["products_in_rupture"], 1)

    def test_stock_alert_with_threshold(self):
        p = self._make_product()
        sl = StockLevel.objects.get(product=p)
        sl.bottles = 10
        sl.threshold_packs = 2
        sl.save()
        # 10 <= 2*12 = 24 -> alerte
        r = auth_client(self.admin).get(self._url(period="this_month"))
        self.assertGreaterEqual(r.json()["modules"]["stock"]["products_in_alert"], 1)

    def test_stock_alert_no_threshold_ignored(self):
        p = self._make_product()
        sl = StockLevel.objects.get(product=p)
        sl.bottles = 10
        sl.threshold_packs = None
        sl.save()
        # Pas de seuil -> pas d'alerte
        r = auth_client(self.admin).get(self._url(period="this_month"))
        self.assertEqual(r.json()["modules"]["stock"]["products_in_alert"], 0)

    def test_cash_summary(self):
        cash_services.create_entry("10000", "CASH", "", self.admin)
        cash_services.create_expense("3000", "CASH", "TRANSPORT", "", self.admin)
        r = auth_client(self.admin).get(self._url(period="this_month"))
        cash = r.json()["modules"]["cash"]
        self.assertEqual(cash["total_in"], "10000.00")
        self.assertEqual(cash["total_out"], "3000.00")
        self.assertEqual(cash["balance"], "7000.00")
        self.assertEqual(cash["balance_all_time"], "7000.00")

    def test_banking_summary(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        def pdf():
            return SimpleUploadedFile("j.pdf", b"%PDF-1.4\n", content_type="application/pdf")
        banking_services.create_deposit("50000", "", "", pdf(), self.admin)
        banking_services.create_withdrawal("20000", "", "", pdf(), self.admin)
        r = auth_client(self.admin).get(self._url(period="this_month"))
        bank = r.json()["modules"]["banking"]
        self.assertEqual(bank["deposits_in_period"], "50000.00")
        self.assertEqual(bank["withdrawals_in_period"], "20000.00")
        self.assertEqual(bank["balance_all_time"], "30000.00")
        self.assertEqual(bank["deposits_count"], 1)


# ---------- Sécurité ----------

class DashboardSecurityTests(SetupMixin, TestCase):
    def test_employee_does_not_leak_banking(self):
        UserPermission.objects.create(user=self.emp, code="stock.view")
        UserPermission.objects.create(user=self.emp, code="banking.view")
        c = auth_client(self.emp)
        r = c.get(self._url())
        self.assertIsNone(r.json()["modules"]["banking"])
        # Aucune clé bancaire ne doit apparaître
        body = r.json()["modules"]
        self.assertNotIn("deposits_in_period", str(body.get("sales") or ""))
        self.assertNotIn("deposits_in_period", str(body.get("stock") or ""))
