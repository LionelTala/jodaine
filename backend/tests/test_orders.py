"""Tests du module commandes (Mission 08 B1)."""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.models import AuditLog, UserPermission
from apps.catalog.models import Brand, Category
from apps.catalog.products import Product
from apps.customers.models import Customer
from apps.orders import services
from apps.orders.models import (
    Order, OrderLine, OrderLineEmptyReturn, OrderSequence,
)
from apps.orders.services import OrderError
from apps.stock.empties import (
    ContainerType, EmptyLevel, EmptyMovement, ProductContainer,
)
from apps.stock.models import StockLevel, StockMovement
from apps.stock import services as stock_services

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
        UserPermission.objects.create(user=self.emp, code="orders.view")
        self.emp_create = make_user("emp2", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp_create, code="orders.view")
        UserPermission.objects.create(user=self.emp_create, code="orders.create")
        self.bieres = Category.objects.get(code="BIE")
        self.brand = Brand.objects.create(name="Castel")
        self.container = ContainerType.objects.create(name="Bouteille 65")
        self.customer = Customer.objects.create(
            name="Bar Le Palmier", phone="690123456", city="Douala",
            customer_type="BAR", created_by=self.admin,
        )

    def _make_product(self, empty_return=True, units_per_pack=12, name="Castel",
                      packaging_type=None):
        from apps.catalog.models import Category as Cat
        pt = packaging_type or Cat.PackagingType.CRATE
        p = Product.objects.create(
            name=name, brand=self.brand, volume_cl=65, category=self.bieres,
            units_per_pack=units_per_pack, packaging_type=pt,
            purchase_price_pack=5000, sale_price_pack=6000,
            sale_price_half_pack=3000 if pt == Cat.PackagingType.CRATE else None,
            sale_price_unit=600, empty_return_required=empty_return, is_active=True,
        )
        if empty_return:
            # Un signal post_save sur Product peut déjà avoir créé le ProductContainer.
            ProductContainer.objects.update_or_create(
                product=p, defaults={"container_type": self.container},
            )
        return p

    def _stock(self, product, bottles):
        level, _ = StockLevel.objects.get_or_create(product=product, defaults={"bottles": 0})
        level.bottles = bottles
        level.save(update_fields=["bottles", "updated_at"])

    def _empties(self, bottles):
        level, _ = EmptyLevel.objects.get_or_create(
            container_type=self.container, defaults={"bottles": 0},
        )
        level.bottles = bottles
        level.save(update_fields=["bottles", "updated_at"])

    def _payload(self, product, quantity=2, fmt="PACK", applied_price="6000.00", customer=None):
        return {
            "customer": (customer or self.customer).pk,
            "notes": "",
            "lines": [{
                "product": product.pk, "format": fmt, "quantity": quantity,
                "applied_unit_price": applied_price,
            }],
        }


# ---------- Modèles ----------

class OrderModelTests(SetupMixin, TestCase):
    def test_immutable_save(self):
        p = self._make_product()
        self._stock(p, 100)
        order = services.create_order(self._payload(p), self.admin)
        order.notes = "modif"
        with self.assertRaises(ValueError):
            order.save()

    def test_immutable_delete(self):
        p = self._make_product()
        self._stock(p, 100)
        order = services.create_order(self._payload(p), self.admin)
        with self.assertRaises(ValueError):
            order.delete()

    def test_status_validated_only(self):
        from django.db import IntegrityError, transaction
        p = self._make_product()
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Order.objects.create(
                    reference="X", customer=self.customer,
                    status="BROUILLON", payment_status="PAID",
                    payment_recorded_at="2026-01-01T00:00:00Z",
                )


class OrderLineModelTests(SetupMixin, TestCase):
    def test_immutable_save(self):
        p = self._make_product()
        self._stock(p, 100)
        order = services.create_order(self._payload(p), self.admin)
        ol = order.lines.first()
        ol.quantity = 99
        with self.assertRaises(ValueError):
            ol.save()

    def test_immutable_delete(self):
        p = self._make_product()
        self._stock(p, 100)
        order = services.create_order(self._payload(p), self.admin)
        ol = order.lines.first()
        with self.assertRaises(ValueError):
            ol.delete()


class OrderSequenceTests(SetupMixin, TestCase):
    def test_next_reference_increments(self):
        from django.db import transaction
        with transaction.atomic():
            r1 = services._next_reference(2026)
        with transaction.atomic():
            r2 = services._next_reference(2026)
        self.assertEqual(r1, "CMD-2026-000001")
        self.assertEqual(r2, "CMD-2026-000002")


# ---------- Services — validation ----------

class CreateOrderValidationTests(SetupMixin, TestCase):
    def test_customer_missing(self):
        p = self._make_product()
        self._stock(p, 100)
        payload = self._payload(p)
        payload["customer"] = 99999
        with self.assertRaises(OrderError):
            services.create_order(payload, self.admin)

    def test_customer_inactive(self):
        p = self._make_product()
        self._stock(p, 100)
        self.customer.is_active = False
        self.customer.save()
        with self.assertRaises(OrderError):
            services.create_order(self._payload(p), self.admin)

    def test_product_inactive(self):
        p = self._make_product()
        p.is_active = False
        p.save()
        with self.assertRaises(OrderError):
            services.create_order(self._payload(p), self.admin)

    def test_quantity_zero(self):
        p = self._make_product()
        self._stock(p, 100)
        with self.assertRaises(OrderError):
            services.create_order(self._payload(p, quantity=0), self.admin)

    def test_applied_price_zero(self):
        p = self._make_product()
        self._stock(p, 100)
        with self.assertRaises(OrderError):
            services.create_order(self._payload(p, applied_price="0.00"), self.admin)

    def test_half_on_carton_refused(self):
        p = self._make_product(packaging_type=Category.PackagingType.CARTON, empty_return=False)
        self._stock(p, 100)
        with self.assertRaises(OrderError):
            services.create_order(self._payload(p, fmt="HALF"), self.admin)


# ---------- Services — snapshots ----------

class CreateOrderSnapshotTests(SetupMixin, TestCase):
    def test_snapshots_correct(self):
        p = self._make_product(units_per_pack=12)
        self._stock(p, 100)
        order = services.create_order(
            self._payload(p, quantity=2, applied_price="5500.00"), self.admin,
        )
        ol = order.lines.first()
        self.assertEqual(ol.units_per_pack_snapshot, 12)
        self.assertEqual(ol.packaging_type_snapshot, "CRATE")
        self.assertEqual(ol.catalogue_unit_price, Decimal("6000.00"))
        self.assertEqual(ol.applied_unit_price, Decimal("5500.00"))
        self.assertEqual(ol.unit_discount, Decimal("500.00"))
        self.assertEqual(ol.line_catalogue_total, Decimal("12000.00"))
        self.assertEqual(ol.line_discount_total, Decimal("1000.00"))
        self.assertEqual(ol.line_total, Decimal("11000.00"))

    def test_totals_correct(self):
        p = self._make_product()
        self._stock(p, 100)
        order = services.create_order(
            self._payload(p, quantity=2, applied_price="5500.00"), self.admin,
        )
        self.assertEqual(order.total_catalogue, Decimal("12000.00"))
        self.assertEqual(order.total_discount, Decimal("1000.00"))
        self.assertEqual(order.total_paid, Decimal("11000.00"))

    def test_price_above_catalogue_no_negative_discount(self):
        p = self._make_product()
        self._stock(p, 100)
        order = services.create_order(
            self._payload(p, quantity=1, applied_price="7000.00"), self.admin,
        )
        ol = order.lines.first()
        self.assertEqual(ol.unit_discount, Decimal("0.00"))
        self.assertEqual(ol.line_discount_total, Decimal("0.00"))

    def test_empty_returns_created_for_crate(self):
        p = self._make_product(units_per_pack=12, empty_return=True)
        self._stock(p, 100)
        self._empties(0)
        order = services.create_order(self._payload(p, quantity=2), self.admin)
        ol = order.lines.first()
        returns = list(ol.empty_returns.all())
        self.assertEqual(len(returns), 1)
        self.assertEqual(returns[0].bottles_returned, 24)

    def test_no_empty_returns_for_plastic(self):
        p = self._make_product(empty_return=False, packaging_type=Category.PackagingType.CARTON)
        self._stock(p, 100)
        order = services.create_order(self._payload(p, quantity=2), self.admin)
        ol = order.lines.first()
        self.assertEqual(ol.empty_returns.count(), 0)


# ---------- Services — stock ----------

class CreateOrderStockTests(SetupMixin, TestCase):
    def test_stock_decremented(self):
        p = self._make_product(units_per_pack=12)
        self._stock(p, 100)
        self._empties(100)
        services.create_order(self._payload(p, quantity=2, fmt="PACK"), self.admin)
        level = StockLevel.objects.get(product=p)
        self.assertEqual(level.bottles, 76)  # 100 - 24

    def test_stock_insufficient_rollback(self):
        p = self._make_product(units_per_pack=12)
        self._stock(p, 10)  # 10 bouteilles, besoin 24
        self._empties(100)
        with self.assertRaises(OrderError):
            services.create_order(self._payload(p, quantity=2), self.admin)
        self.assertEqual(Order.objects.count(), 0)
        self.assertEqual(StockMovement.objects.filter(product=p).count(), 0)
        self.assertEqual(EmptyMovement.objects.count(), 0)
        self.assertEqual(StockLevel.objects.get(product=p).bottles, 10)

    def test_source_type_order(self):
        p = self._make_product()
        self._stock(p, 100)
        self._empties(100)
        services.create_order(self._payload(p, quantity=1), self.admin)
        mv = StockMovement.objects.filter(product=p, kind=StockMovement.Kind.SALE).first()
        self.assertIsNotNone(mv)
        self.assertEqual(mv.source_type, "sale")  # issue_for_sale utilise "sale"

    def test_idempotent_replay_no_double_deduction(self):
        p = self._make_product()
        self._stock(p, 100)
        self._empties(100)
        order = services.create_order(self._payload(p, quantity=1), self.admin)
        before = StockLevel.objects.get(product=p).bottles
        # Rejouer issue_for_sale avec le même source_id ne doit rien changer
        stock_services.issue_for_sale(
            source_id=str(order.pk), lines=[(p, 1, 0)], user=self.admin,
        )
        after = StockLevel.objects.get(product=p).bottles
        self.assertEqual(before, after)


# ---------- Services — emballages ----------

class CreateOrderEmptiesTests(SetupMixin, TestCase):
    def test_empties_incremented(self):
        p = self._make_product(units_per_pack=12)
        self._stock(p, 100)
        self._empties(0)
        services.create_order(self._payload(p, quantity=2), self.admin)
        self.assertEqual(EmptyLevel.objects.get(container_type=self.container).bottles, 24)

    def test_empties_insufficient_rollback(self):
        p = self._make_product(units_per_pack=12)
        self._stock(p, 100)
        # Emballages insuffisants ne bloque PAS (retour client = entrée d'emballages)
        # En réalité record_returns_for_sale fait +24, donc pas de risque.
        # On vérifie juste que ça passe même avec 0 vides en stock.
        services.create_order(self._payload(p, quantity=2), self.admin)
        self.assertEqual(EmptyLevel.objects.get(container_type=self.container).bottles, 24)

    def test_audit_order_created(self):
        p = self._make_product()
        self._stock(p, 100)
        self._empties(100)
        order = services.create_order(self._payload(p, quantity=1), self.admin)
        log = AuditLog.objects.filter(action=AuditLog.Action.ORDER_CREATED).first()
        self.assertIsNotNone(log)
        self.assertEqual(log.target_label, f"order:{order.pk}")
        self.assertEqual(log.details["order_id"], order.pk)


# ---------- API — permissions ----------

class ApiPermissionTests(SetupMixin, TestCase):
    def test_anonymous_401(self):
        self.assertEqual(Client().get("/api/v1/orders/").status_code, 401)

    def test_employee_view_cannot_create(self):
        c = auth_client(self.emp)
        self.assertEqual(c.get("/api/v1/orders/").status_code, 200)
        r = c.post("/api/v1/orders/", data={}, content_type="application/json",
                   HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)

    def test_employee_create_can_post(self):
        p = self._make_product()
        self._stock(p, 100)
        self._empties(100)
        c = auth_client(self.emp_create)
        r = c.post("/api/v1/orders/", data=self._payload(p),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)

    def test_csrf_required_on_post(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/orders/", data={}, content_type="application/json")
        self.assertEqual(r.status_code, 403)


# ---------- API — CRUD ----------

class ApiCrudTests(SetupMixin, TestCase):
    def _create(self, **kw):
        p = self._make_product()
        self._stock(p, 100)
        self._empties(100)
        c = auth_client(self.admin)
        r = c.post("/api/v1/orders/", data=self._payload(p, **kw),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        return c, p, r.json()

    def test_create_payload(self):
        _, _, body = self._create(quantity=2, applied_price="5500.00")
        self.assertEqual(body["status"], "VALIDATED")
        self.assertEqual(body["payment_status"], "PAID")
        self.assertEqual(body["total_paid"], "11000.00")
        self.assertEqual(len(body["lines"]), 1)
        line = body["lines"][0]
        self.assertEqual(line["format"], "PACK")
        self.assertEqual(line["quantity"], 2)
        self.assertEqual(line["applied_unit_price"], "5500.00")
        self.assertEqual(len(line["empty_returns"]), 1)

    def test_get_detail(self):
        c, _, body = self._create()
        r = c.get(f"/api/v1/orders/{body['id']}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["id"], body["id"])
        self.assertIn("lines", r.json())

    def test_get_detail_404(self):
        c = auth_client(self.admin)
        self.assertEqual(c.get("/api/v1/orders/99999/").status_code, 404)

    def test_list_paginated(self):
        c, _, _ = self._create()
        r = c.get("/api/v1/orders/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("count", r.json())
        self.assertIn("results", r.json())

    def test_filter_customer(self):
        c, _, body = self._create()
        r = c.get(f"/api/v1/orders/?customer={self.customer.pk}")
        self.assertEqual(r.json()["count"], 1)

    def test_filter_search_reference(self):
        c, _, body = self._create()
        r = c.get(f"/api/v1/orders/?search={body['reference']}")
        self.assertEqual(r.json()["count"], 1)

    def test_filter_date_range(self):
        c, _, _ = self._create()
        r = c.get("/api/v1/orders/?date_from=2000-01-01&date_to=2100-01-01")
        self.assertEqual(r.json()["count"], 1)

    def test_ordering_invalid_fallback(self):
        c, _, _ = self._create()
        r = c.get("/api/v1/orders/?ordering=evil")
        self.assertEqual(r.status_code, 200)

    def test_page_size_capped(self):
        c, _, _ = self._create()
        r = c.get("/api/v1/orders/?page_size=9999")
        self.assertLessEqual(r.json()["page_size"], 100)

    def test_by_customer(self):
        c, _, _ = self._create()
        r = c.get(f"/api/v1/orders/by-customer/{self.customer.pk}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 1)

    def test_history(self):
        c, _, body = self._create()
        r = c.get(f"/api/v1/orders/{body['id']}/history/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 1)
        self.assertEqual(r.json()["results"][0]["action"], AuditLog.Action.ORDER_CREATED)

    def test_history_404(self):
        c = auth_client(self.admin)
        self.assertEqual(c.get("/api/v1/orders/99999/history/").status_code, 404)


# ---------- API — PDF ----------

class ApiPdfTests(SetupMixin, TestCase):
    def _create(self):
        p = self._make_product()
        self._stock(p, 100)
        self._empties(100)
        c = auth_client(self.admin)
        r = c.post("/api/v1/orders/", data=self._payload(p),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        return c, r.json()

    def test_pdf_order(self):
        c, body = self._create()
        r = c.get(f"/api/v1/orders/{body['id']}/pdf/order/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")
        self.assertIn("attachment", r["Content-Disposition"])

    def test_pdf_invoice(self):
        c, body = self._create()
        r = c.get(f"/api/v1/orders/{body['id']}/pdf/invoice/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")

    def test_pdf_receipt(self):
        c, body = self._create()
        r = c.get(f"/api/v1/orders/{body['id']}/pdf/receipt/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")

    def test_pdf_invalid_type(self):
        c, body = self._create()
        r = c.get(f"/api/v1/orders/{body['id']}/pdf/invalid/")
        self.assertEqual(r.status_code, 404)

    def test_pdf_order_404(self):
        c = auth_client(self.admin)
        self.assertEqual(c.get("/api/v1/orders/99999/pdf/order/").status_code, 404)
