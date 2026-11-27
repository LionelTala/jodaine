"""Tests du module clients (Mission 07 B1)."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from apps.accounts.models import AuditLog, UserPermission
from apps.customers import services
from apps.customers.models import Customer
from apps.customers.services import CustomerError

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


def payload_customer(**over):
    base = {
        "name": "Bar Le Palmier",
        "customer_type": "BAR",
        "contact_name": "Jean",
        "phone": "+237 6 90 12 34 56",
        "phone_secondary": "",
        "city": "Douala",
        "district": "Akwa",
        "address": "Rue 12, face marché",
        "notes": "Livrer le matin",
    }
    base.update(over)
    return base


class SetupMixin:
    def setUp(self):
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp, code="customers.view")
        self.emp_manage = make_user("emp2", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp_manage, code="customers.view")
        UserPermission.objects.create(user=self.emp_manage, code="customers.manage")


# ---------- Modèles ----------

class CustomerTypeTests(TestCase):
    def test_six_types(self):
        codes = {c[0] for c in Customer.CustomerType.choices}
        self.assertEqual(
            codes, {"BAR", "RESTAURANT", "BOUTIQUE", "HOTEL", "PARTICULIER", "AUTRE"},
        )


class CustomerModelTests(SetupMixin, TestCase):
    def test_str(self):
        c = Customer.objects.create(name="X", phone="690123456", city="Douala")
        self.assertEqual(str(c), "X")

    def test_text_normalized(self):
        c = Customer.objects.create(
            name="  Bar    Le   Palmier  ",
            phone=" 690 123 456 ",
            city="  Douala  ",
            district="  Akwa  ",
        )
        self.assertEqual(c.name, "Bar Le Palmier")
        self.assertEqual(c.phone, "690 123 456")
        self.assertEqual(c.city, "Douala")
        self.assertEqual(c.district, "Akwa")

    def test_valid_phones(self):
        for phone in ["690123456", "+237690123456", "+237 6 90 12 34 56", "6 90 12 34 56"]:
            c = Customer(name="X", phone=phone, city="Douala")
            c.save()
            self.assertEqual(c.phone, phone)

    def test_invalid_phone(self):
        for phone in ["abc", "12", "+", "1234567890123456789012345678901"]:
            with self.assertRaises(Exception):
                Customer.objects.create(name="X", phone=phone, city="Douala")

    def test_phone_secondary_optional(self):
        c = Customer.objects.create(name="X", phone="690123456", city="Douala")
        self.assertEqual(c.phone_secondary, "")

    def test_duplicate_phone_allowed(self):
        Customer.objects.create(name="A", phone="690123456", city="Douala")
        Customer.objects.create(name="B", phone="690123456", city="Douala")
        self.assertEqual(Customer.objects.filter(phone="690123456").count(), 2)


# ---------- Services ----------

class CreateCustomerTests(SetupMixin, TestCase):
    def test_ok(self):
        c = services.create_customer(payload_customer(), self.admin)
        self.assertEqual(c.name, "Bar Le Palmier")
        self.assertEqual(c.created_by, self.admin)
        self.assertTrue(c.is_active)

    def test_name_required(self):
        p = payload_customer()
        p["name"] = "   "
        with self.assertRaises(CustomerError):
            services.create_customer(p, self.admin)

    def test_phone_required(self):
        p = payload_customer()
        p["phone"] = ""
        with self.assertRaises(CustomerError):
            services.create_customer(p, self.admin)

    def test_city_required(self):
        p = payload_customer()
        p["city"] = ""
        with self.assertRaises(CustomerError):
            services.create_customer(p, self.admin)


class UpdateCustomerTests(SetupMixin, TestCase):
    def test_ok(self):
        c = services.create_customer(payload_customer(), self.admin)
        c = services.update_customer(c, {"name": "Bar Le Palmier 2"}, self.admin)
        self.assertEqual(c.name, "Bar Le Palmier 2")

    def test_does_not_touch_is_active(self):
        c = services.create_customer(payload_customer(), self.admin)
        services.update_customer(c, {"is_active": False}, self.admin)
        c.refresh_from_db()
        self.assertTrue(c.is_active)


class SetActiveTests(SetupMixin, TestCase):
    def test_deactivate(self):
        c = services.create_customer(payload_customer(), self.admin)
        services.set_active(c, False, self.admin)
        c.refresh_from_db()
        self.assertFalse(c.is_active)

    def test_reactivate(self):
        c = services.create_customer(payload_customer(), self.admin)
        services.set_active(c, False, self.admin)
        services.set_active(c, True, self.admin)
        c.refresh_from_db()
        self.assertTrue(c.is_active)

    def test_does_not_delete(self):
        c = services.create_customer(payload_customer(), self.admin)
        pk = c.pk
        services.set_active(c, False, self.admin)
        self.assertTrue(Customer.objects.filter(pk=pk).exists())


# ---------- API — permissions et CSRF ----------

class ApiPermissionTests(SetupMixin, TestCase):
    def test_anonymous_401(self):
        self.assertEqual(Client().get("/api/v1/customers/").status_code, 401)

    def test_employee_view_reads_but_cannot_write(self):
        c = auth_client(self.emp)
        self.assertEqual(c.get("/api/v1/customers/").status_code, 200)
        r = c.post("/api/v1/customers/", data=payload_customer(),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)

    def test_employee_manage_can_write(self):
        c = auth_client(self.emp_manage)
        r = c.post("/api/v1/customers/", data=payload_customer(),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)

    def test_admin_can_write(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/customers/", data=payload_customer(),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)

    def test_csrf_required_on_post(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/customers/", data=payload_customer(),
                   content_type="application/json")
        self.assertEqual(r.status_code, 403)

    def test_csrf_required_on_patch(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/customers/", data=payload_customer(),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        cid = r.json()["id"]
        r = c.patch(f"/api/v1/customers/{cid}/", data={"name": "X"},
                    content_type="application/json")
        self.assertEqual(r.status_code, 403)


# ---------- API — CRUD ----------

class ApiCrudTests(SetupMixin, TestCase):
    def _create(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/customers/", data=payload_customer(),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        return c, r.json()

    def test_create_payload(self):
        _, body = self._create()
        self.assertEqual(body["name"], "Bar Le Palmier")
        self.assertEqual(body["customer_type"], "BAR")
        self.assertEqual(body["customer_type_label"], "Bar")
        self.assertTrue(body["is_active"])
        self.assertIsNotNone(body["created_by"])
        self.assertIn("created_at", body)

    def test_create_missing_name(self):
        c = auth_client(self.admin)
        p = payload_customer()
        p["name"] = ""
        r = c.post("/api/v1/customers/", data=p,
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_create_invalid_phone(self):
        c = auth_client(self.admin)
        p = payload_customer(phone="abc")
        r = c.post("/api/v1/customers/", data=p,
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_get_detail(self):
        c, body = self._create()
        r = c.get(f"/api/v1/customers/{body['id']}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["id"], body["id"])

    def test_get_detail_404(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/customers/99999/")
        self.assertEqual(r.status_code, 404)
        self.assertEqual(r.json()["code"], "not_found")

    def test_patch(self):
        c, body = self._create()
        r = c.patch(f"/api/v1/customers/{body['id']}/", data={"name": "Nouveau"},
                    content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["name"], "Nouveau")

    def test_patch_deactivate(self):
        c, body = self._create()
        r = c.patch(f"/api/v1/customers/{body['id']}/", data={"is_active": False},
                    content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["is_active"])

    def test_patch_activate(self):
        c, body = self._create()
        c.patch(f"/api/v1/customers/{body['id']}/", data={"is_active": False},
                content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.patch(f"/api/v1/customers/{body['id']}/", data={"is_active": True},
                    content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.json()["is_active"])


# ---------- API — filtres ----------

class ApiFilterTests(SetupMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.c1 = Customer.objects.create(
            name="Bar Central", customer_type="BAR", phone="690000001",
            city="Douala", district="Akwa", created_by=self.admin,
        )
        self.c2 = Customer.objects.create(
            name="Resto Chez Paul", customer_type="RESTAURANT", phone="690000002",
            city="Yaoundé", district="Bastos", created_by=self.admin,
        )
        self.c3 = Customer.objects.create(
            name="Boutique du coin", customer_type="BOUTIQUE", phone="690000003",
            city="Douala", district="Bonapriso", is_active=False, created_by=self.admin,
        )

    def _client(self):
        return auth_client(self.admin)

    def test_search_name(self):
        r = self._client().get("/api/v1/customers/?search=Central")
        self.assertEqual(r.json()["count"], 1)
        self.assertEqual(r.json()["results"][0]["id"], self.c1.pk)

    def test_search_phone(self):
        r = self._client().get("/api/v1/customers/?search=690000002")
        self.assertEqual(r.json()["count"], 1)
        self.assertEqual(r.json()["results"][0]["id"], self.c2.pk)

    def test_search_city(self):
        r = self._client().get("/api/v1/customers/?search=Douala")
        self.assertEqual(r.json()["count"], 2)

    def test_filter_customer_type(self):
        r = self._client().get("/api/v1/customers/?customer_type=RESTAURANT")
        self.assertEqual(r.json()["count"], 1)
        self.assertEqual(r.json()["results"][0]["id"], self.c2.pk)

    def test_filter_city(self):
        r = self._client().get("/api/v1/customers/?city=Yaoundé")
        self.assertEqual(r.json()["count"], 1)

    def test_filter_is_active_true(self):
        r = self._client().get("/api/v1/customers/?is_active=true")
        self.assertEqual(r.json()["count"], 2)

    def test_filter_is_active_false(self):
        r = self._client().get("/api/v1/customers/?is_active=false")
        self.assertEqual(r.json()["count"], 1)
        self.assertEqual(r.json()["results"][0]["id"], self.c3.pk)

    def test_ordering_invalid_fallback(self):
        r = self._client().get("/api/v1/customers/?ordering=evil")
        self.assertEqual(r.status_code, 200)

    def test_ordering_name_asc(self):
        r = self._client().get("/api/v1/customers/?ordering=name")
        names = [x["name"] for x in r.json()["results"]]
        self.assertEqual(names, sorted(names))

    def test_page_size_capped(self):
        r = self._client().get("/api/v1/customers/?page_size=9999")
        self.assertLessEqual(r.json()["page_size"], 100)


# ---------- API — historique ----------

class ApiHistoryTests(SetupMixin, TestCase):
    def _create(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/customers/", data=payload_customer(),
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        return c, r.json()

    def test_create_logs_one_entry(self):
        c, body = self._create()
        r = c.get(f"/api/v1/customers/{body['id']}/history/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 1)
        self.assertEqual(r.json()["results"][0]["action"], AuditLog.Action.CUSTOMER_CREATED)

    def test_patch_logs_update(self):
        c, body = self._create()
        c.patch(f"/api/v1/customers/{body['id']}/", data={"name": "Nouveau"},
                content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.get(f"/api/v1/customers/{body['id']}/history/")
        self.assertEqual(r.json()["count"], 2)
        actions = {x["action"] for x in r.json()["results"]}
        self.assertIn(AuditLog.Action.CUSTOMER_UPDATED, actions)

    def test_deactivate_logs(self):
        c, body = self._create()
        c.patch(f"/api/v1/customers/{body['id']}/", data={"is_active": False},
                content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.get(f"/api/v1/customers/{body['id']}/history/")
        actions = {x["action"] for x in r.json()["results"]}
        self.assertIn(AuditLog.Action.CUSTOMER_DEACTIVATED, actions)

    def test_activate_logs(self):
        c, body = self._create()
        c.patch(f"/api/v1/customers/{body['id']}/", data={"is_active": False},
                content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        c.patch(f"/api/v1/customers/{body['id']}/", data={"is_active": True},
                content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        r = c.get(f"/api/v1/customers/{body['id']}/history/")
        actions = {x["action"] for x in r.json()["results"]}
        self.assertIn(AuditLog.Action.CUSTOMER_ACTIVATED, actions)

    def test_history_404(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/customers/99999/history/")
        self.assertEqual(r.status_code, 404)

    def test_history_paginated(self):
        c, body = self._create()
        r = c.get(f"/api/v1/customers/{body['id']}/history/?page_size=1")
        self.assertEqual(r.json()["page_size"], 1)
        self.assertEqual(r.json()["count"], 1)
