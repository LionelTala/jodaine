"""Tests du module caisse (Mission 09 B1)."""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.models import AuditLog, UserPermission
from apps.cash import services
from apps.cash.models import CashMovement, CashSequence
from apps.cash.services import CashError
from apps.customers.models import Customer
from apps.catalog.models import Brand, Category
from apps.catalog.products import Product
from apps.orders import services as order_services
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
        self.super_admin = make_user("super1", User.Role.SUPER_ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp, code="cash.view")
        self.emp_manage = make_user("emp2", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp_manage, code="cash.view")
        UserPermission.objects.create(user=self.emp_manage, code="cash.manage")
        UserPermission.objects.create(user=self.emp_manage, code="cash.cancel")
        self.other_emp = make_user("emp3", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.other_emp, code="cash.view")
        UserPermission.objects.create(user=self.other_emp, code="cash.cancel")


# ---------- Modèles ----------

class CashMovementModelTests(SetupMixin, TestCase):
    def test_immutable_save(self):
        m = CashMovement.objects.create(
            reference="CAI-IN-2026-000001", direction="IN", amount="1000",
            payment_method="CASH", origin="MANUAL", created_by=self.admin,
        )
        m.description = "modif"
        with self.assertRaises(ValueError):
            m.save()

    def test_immutable_delete(self):
        m = CashMovement.objects.create(
            reference="CAI-IN-2026-000002", direction="IN", amount="1000",
            payment_method="CASH", origin="MANUAL",
        )
        with self.assertRaises(ValueError):
            m.delete()

    def test_amount_must_be_positive(self):
        from django.db import IntegrityError, transaction
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                CashMovement.objects.create(
                    reference="CAI-IN-X", direction="IN", amount="0",
                    payment_method="CASH", origin="MANUAL",
                )

    def test_expense_category_required_for_out_manual(self):
        from django.db import IntegrityError, transaction
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                CashMovement.objects.create(
                    reference="CAI-OUT-X", direction="OUT", amount="500",
                    payment_method="CASH", origin="MANUAL",
                )


class CashSequenceTests(SetupMixin, TestCase):
    def test_reference_increments(self):
        from django.db import transaction
        with transaction.atomic():
            r1 = services._next_reference(2026, "IN")
        with transaction.atomic():
            r2 = services._next_reference(2026, "IN")
        self.assertEqual(r1, "CAI-IN-2026-000001")
        self.assertEqual(r2, "CAI-IN-2026-000002")

    def test_in_and_out_have_separate_sequences(self):
        from django.db import transaction
        with transaction.atomic():
            r1 = services._next_reference(2026, "IN")
        with transaction.atomic():
            r2 = services._next_reference(2026, "OUT")
        self.assertEqual(r1, "CAI-IN-2026-000001")
        self.assertEqual(r2, "CAI-OUT-2026-000001")


# ---------- Services — création ----------

class CreateEntryTests(SetupMixin, TestCase):
    def test_ok(self):
        m = services.create_entry(
            amount="5000", payment_method="CASH", description="Apport",
            actor=self.admin,
        )
        self.assertEqual(m.direction, "IN")
        self.assertEqual(m.amount, Decimal("5000"))
        self.assertEqual(m.origin, "MANUAL")
        self.assertTrue(m.reference.startswith("CAI-IN-"))

    def test_amount_zero_refused(self):
        with self.assertRaises(CashError):
            services.create_entry(amount="0", payment_method="CASH",
                                  description="", actor=self.admin)

    def test_invalid_payment_method(self):
        with self.assertRaises(CashError):
            services.create_entry(amount="1000", payment_method="BITCOIN",
                                  description="", actor=self.admin)


class CreateExpenseTests(SetupMixin, TestCase):
    def test_ok(self):
        m = services.create_expense(
            amount="2500", payment_method="MTN_MOMO",
            expense_category="TRANSPORT", description="Taxi", actor=self.admin,
        )
        self.assertEqual(m.direction, "OUT")
        self.assertTrue(m.reference.startswith("CAI-OUT-"))
        self.assertEqual(m.expense_category, "TRANSPORT")

    def test_invalid_category(self):
        with self.assertRaises(CashError):
            services.create_expense(
                amount="1000", payment_method="CASH",
                expense_category="INVALID", description="", actor=self.admin,
            )


# ---------- Services — annulation ----------

class CancelMovementTests(SetupMixin, TestCase):
    def _entry(self, actor=None):
        return services.create_entry(
            amount="1000", payment_method="CASH", description="",
            actor=actor or self.admin,
        )

    def test_ok_creates_counter_operation(self):
        m = self._entry()
        counter = services.cancel_movement(m, "erreur", self.admin)
        self.assertEqual(counter.direction, "OUT")
        self.assertEqual(counter.reverses_id, m.pk)
        self.assertEqual(counter.cancel_reason, "erreur")
        self.assertEqual(m.reversed_by.first().pk, counter.pk)

    def test_reason_required(self):
        m = self._entry()
        with self.assertRaises(CashError):
            services.cancel_movement(m, "", self.admin)

    def test_cannot_cancel_counter(self):
        m = self._entry()
        counter = services.cancel_movement(m, "erreur", self.admin)
        with self.assertRaises(CashError):
            services.cancel_movement(counter, "encore", self.admin)

    def test_cannot_cancel_twice(self):
        m = self._entry()
        services.cancel_movement(m, "erreur", self.admin)
        with self.assertRaises(CashError):
            services.cancel_movement(m, "erreur2", self.admin)

    def test_employee_can_cancel_own(self):
        m = self._entry(actor=self.emp_manage)
        counter = services.cancel_movement(m, "oups", self.emp_manage)
        self.assertEqual(counter.direction, "OUT")

    def test_employee_cannot_cancel_other(self):
        m = self._entry(actor=self.other_emp)
        with self.assertRaises(CashError):
            services.cancel_movement(m, "oups", self.emp_manage)

    def test_admin_can_cancel_any(self):
        m = self._entry(actor=self.emp_manage)
        counter = services.cancel_movement(m, "erreur admin", self.admin)
        self.assertEqual(counter.direction, "OUT")


# ---------- API — permissions ----------

class ApiPermissionTests(SetupMixin, TestCase):
    def test_anonymous_401(self):
        self.assertEqual(Client().get("/api/v1/cash/movements/").status_code, 401)

    def test_employee_view_can_read_not_write(self):
        c = auth_client(self.emp)
        self.assertEqual(c.get("/api/v1/cash/movements/").status_code, 200)
        r = c.post("/api/v1/cash/movements/in/", data={
            "amount": "1000", "payment_method": "CASH",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)

    def test_employee_manage_can_write(self):
        c = auth_client(self.emp_manage)
        r = c.post("/api/v1/cash/movements/in/", data={
            "amount": "1000", "payment_method": "CASH",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)


# ---------- API — entrées/sorties ----------

class ApiEntryTests(SetupMixin, TestCase):
    def test_entry(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/cash/movements/in/", data={
            "amount": "5000", "payment_method": "CASH", "description": "Apport",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["direction"], "IN")
        self.assertTrue(r.json()["reference"].startswith("CAI-IN-"))

    def test_expense(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/cash/movements/out/", data={
            "amount": "2500", "payment_method": "MTN_MOMO",
            "expense_category": "TRANSPORT", "description": "Taxi",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["direction"], "OUT")

    def test_csrf_required(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/cash/movements/in/", data={
            "amount": "1000", "payment_method": "CASH",
        }, content_type="application/json")
        self.assertEqual(r.status_code, 403)


# ---------- API — liste et filtres ----------

class ApiFilterTests(SetupMixin, TestCase):
    def setUp(self):
        super().setUp()
        services.create_entry("1000", "CASH", "a", self.admin)
        services.create_entry("2000", "MTN_MOMO", "b", self.admin)
        services.create_expense("500", "CASH", "TRANSPORT", "c", self.admin)

    def _client(self):
        return auth_client(self.admin)

    def test_list(self):
        r = self._client().get("/api/v1/cash/movements/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 3)

    def test_filter_direction_in(self):
        r = self._client().get("/api/v1/cash/movements/?direction=IN")
        self.assertEqual(r.json()["count"], 2)

    def test_filter_direction_out(self):
        r = self._client().get("/api/v1/cash/movements/?direction=OUT")
        self.assertEqual(r.json()["count"], 1)

    def test_filter_payment_method(self):
        r = self._client().get("/api/v1/cash/movements/?payment_method=MTN_MOMO")
        self.assertEqual(r.json()["count"], 1)

    def test_filter_expense_category(self):
        r = self._client().get("/api/v1/cash/movements/?expense_category=TRANSPORT")
        self.assertEqual(r.json()["count"], 1)

    def test_page_size_capped(self):
        r = self._client().get("/api/v1/cash/movements/?page_size=9999")
        self.assertLessEqual(r.json()["page_size"], 100)


# ---------- API — annulation ----------

class ApiCancelTests(SetupMixin, TestCase):
    def _entry(self, actor=None):
        return services.create_entry("1000", "CASH", "", actor=actor or self.admin)

    def test_cancel_by_admin(self):
        m = self._entry()
        c = auth_client(self.admin)
        r = c.post(f"/api/v1/cash/movements/{m.pk}/cancel/",
                   data={"reason": "erreur"}, content_type="application/json",
                   HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["reverses"], m.pk)

    def test_cancel_without_reason(self):
        m = self._entry()
        c = auth_client(self.admin)
        r = c.post(f"/api/v1/cash/movements/{m.pk}/cancel/",
                   data={}, content_type="application/json",
                   HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_cancel_other_by_employee_refused(self):
        m = self._entry(actor=self.admin)
        c = auth_client(self.emp_manage)
        r = c.post(f"/api/v1/cash/movements/{m.pk}/cancel/",
                   data={"reason": "erreur"}, content_type="application/json",
                   HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)


# ---------- API — summary ----------

class ApiSummaryTests(SetupMixin, TestCase):
    def test_summary(self):
        services.create_entry("10000", "CASH", "", self.admin)
        services.create_expense("3000", "CASH", "TRANSPORT", "", self.admin)
        c = auth_client(self.admin)
        r = c.get("/api/v1/cash/summary/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["total_in"], "10000.00")
        self.assertEqual(r.json()["total_out"], "3000.00")
        self.assertEqual(r.json()["balance"], "7000.00")
        self.assertEqual(r.json()["count_in"], 1)
        self.assertEqual(r.json()["count_out"], 1)


# ---------- API — rapport PDF ----------

class ApiReportTests(SetupMixin, TestCase):
    def setUp(self):
        super().setUp()
        services.create_entry("5000", "CASH", "", self.admin)
        services.create_expense("1000", "CASH", "TRANSPORT", "", self.admin)

    def test_pdf(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/cash/report/pdf/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")

    def test_pdf_with_filters(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/cash/report/pdf/?direction=IN")
        self.assertEqual(r.status_code, 200)

    def test_pdf_requires_view(self):
        c = auth_client(self.emp)
        r = c.get("/api/v1/cash/report/pdf/")
        self.assertEqual(r.status_code, 200)  # emp a cash.view


# ---------- API — entrée automatique à la commande ----------

class ApiOrderEntryTests(SetupMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.bieres = Category.objects.get(code="BIE")
        self.brand = Brand.objects.create(name="Castel")
        self.ct = ContainerType.objects.create(name="Castel")
        self.customer = Customer.objects.create(
            name="Bar", phone="690123456", city="Douala",
            customer_type="BAR", created_by=self.admin,
        )
        self.product = Product.objects.create(
            name="Castel", brand=self.brand, volume_cl=65, category=self.bieres,
            units_per_pack=12, packaging_type="CRATE",
            purchase_price_pack=5000, sale_price_pack=6000,
            sale_price_half_pack=3000, sale_price_unit=600,
            empty_return_required=True, is_active=True,
        )
        ProductContainer.objects.update_or_create(
            product=self.product, defaults={"container_type": self.ct},
        )
        sl, _ = StockLevel.objects.get_or_create(product=self.product, defaults={"bottles": 0})
        sl.bottles = 100
        sl.save()
        el, _ = EmptyLevel.objects.get_or_create(container_type=self.ct, defaults={"bottles": 0})
        el.bottles = 100
        el.save()

    def test_order_creates_cash_entry(self):
        payload = {
            "customer": self.customer.pk,
            "lines": [{
                "product": self.product.pk, "format": "PACK",
                "quantity": 1, "applied_unit_price": "6000.00",
            }],
        }
        order = order_services.create_order(payload, self.admin)
        entry = CashMovement.objects.filter(origin="ORDER", order=order).first()
        self.assertIsNotNone(entry)
        self.assertEqual(entry.direction, "IN")
        self.assertEqual(entry.amount, order.total_paid)
        self.assertEqual(entry.payment_method, "CASH")
