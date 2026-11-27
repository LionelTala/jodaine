"""Tests du module banque (Mission 10 B1)."""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase

from apps.accounts.models import AuditLog, UserPermission
from apps.banking import services
from apps.banking.models import BankAccount, BankSequence, BankTransaction
from apps.banking.services import BankError
from apps.cash.models import CashMovement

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


def fake_pdf(name="justif.pdf"):
    return SimpleUploadedFile(name, b"%PDF-1.4\nfake\n", content_type="application/pdf")


def fake_png(name="justif.png"):
    return SimpleUploadedFile(name, b"\x89PNG\r\n\x1a\nfake", content_type="image/png")


class SetupMixin:
    def setUp(self):
        self.admin = make_user("admin1", User.Role.ADMIN)
        self.super_admin = make_user("super1", User.Role.SUPER_ADMIN)
        self.emp = make_user("emp1", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp, code="banking.view")
        self.emp_manage = make_user("emp2", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.emp_manage, code="banking.view")
        UserPermission.objects.create(user=self.emp_manage, code="banking.create")
        UserPermission.objects.create(user=self.emp_manage, code="banking.cancel")
        self.other_emp = make_user("emp3", User.Role.EMPLOYEE)
        UserPermission.objects.create(user=self.other_emp, code="banking.view")
        UserPermission.objects.create(user=self.other_emp, code="banking.cancel")


# ---------- Modèles ----------

class BankAccountModelTests(SetupMixin, TestCase):
    def test_singleton_get_solo(self):
        a1 = BankAccount.get_solo()
        a2 = BankAccount.get_solo()
        self.assertEqual(a1.pk, a2.pk)
        self.assertEqual(a1.pk, 1)

    def test_singleton_forced_pk(self):
        a = BankAccount(bank_name="X")
        a.save()
        self.assertEqual(a.pk, 1)


class BankTransactionModelTests(SetupMixin, TestCase):
    def test_immutable_save(self):
        t = BankTransaction.objects.create(
            reference="BQ-DEP-X", direction="DEPOSIT", amount="1000",
            attachment=fake_pdf(), created_by=self.admin,
        )
        t.description = "modif"
        with self.assertRaises(ValueError):
            t.save()

    def test_immutable_delete(self):
        t = BankTransaction.objects.create(
            reference="BQ-DEP-X", direction="DEPOSIT", amount="1000",
            attachment=fake_pdf(),
        )
        with self.assertRaises(ValueError):
            t.delete()

    def test_amount_positive(self):
        from django.db import IntegrityError, transaction
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                BankTransaction.objects.create(
                    reference="BQ-DEP-X", direction="DEPOSIT", amount="0",
                    attachment=fake_pdf(),
                )


class BankSequenceTests(SetupMixin, TestCase):
    def test_reference_increments(self):
        from django.db import transaction
        with transaction.atomic():
            r1 = services._next_reference(2026, "DEPOSIT")
        with transaction.atomic():
            r2 = services._next_reference(2026, "DEPOSIT")
        self.assertEqual(r1, "BQ-DEP-2026-000001")
        self.assertEqual(r2, "BQ-DEP-2026-000002")

    def test_separate_sequences(self):
        from django.db import transaction
        with transaction.atomic():
            r1 = services._next_reference(2026, "DEPOSIT")
        with transaction.atomic():
            r2 = services._next_reference(2026, "WITHDRAWAL")
        self.assertEqual(r1, "BQ-DEP-2026-000001")
        self.assertEqual(r2, "BQ-WIT-2026-000001")


# ---------- Services — création ----------

class CreateDepositTests(SetupMixin, TestCase):
    def test_ok(self):
        t = services.create_deposit(
            amount="10000", description="Dépôt", external_reference="VIR-1",
            attachment=fake_pdf(), actor=self.admin,
        )
        self.assertEqual(t.direction, "DEPOSIT")
        self.assertEqual(t.amount, Decimal("10000"))
        self.assertTrue(t.reference.startswith("BQ-DEP-"))

    def test_amount_zero_refused(self):
        with self.assertRaises(BankError):
            services.create_deposit(
                amount="0", description="", external_reference="",
                attachment=fake_pdf(), actor=self.admin,
            )

    def test_attachment_required(self):
        with self.assertRaises(BankError):
            services.create_deposit(
                amount="1000", description="", external_reference="",
                attachment=None, actor=self.admin,
            )


class CreateWithdrawalTests(SetupMixin, TestCase):
    def test_ok(self):
        services.create_deposit("10000", "", "", fake_pdf(), self.admin)
        t = services.create_withdrawal(
            amount="3000", description="Retrait", external_reference="",
            attachment=fake_pdf(), actor=self.admin,
        )
        self.assertEqual(t.direction, "WITHDRAWAL")
        self.assertTrue(t.reference.startswith("BQ-WIT-"))

    def test_insufficient_balance(self):
        services.create_deposit("1000", "", "", fake_pdf(), self.admin)
        with self.assertRaises(BankError):
            services.create_withdrawal(
                amount="5000", description="", external_reference="",
                attachment=fake_pdf(), actor=self.admin,
            )

    def test_attachment_required(self):
        services.create_deposit("10000", "", "", fake_pdf(), self.admin)
        with self.assertRaises(BankError):
            services.create_withdrawal(
                amount="1000", description="", external_reference="",
                attachment=None, actor=self.admin,
            )


class CurrentBalanceTests(SetupMixin, TestCase):
    def test_empty(self):
        self.assertEqual(services.current_balance(), Decimal("0"))

    def test_deposits_only(self):
        services.create_deposit("5000", "", "", fake_pdf(), self.admin)
        services.create_deposit("3000", "", "", fake_pdf(), self.admin)
        self.assertEqual(services.current_balance(), Decimal("8000"))

    def test_with_mixed(self):
        services.create_deposit("10000", "", "", fake_pdf(), self.admin)
        services.create_withdrawal("3000", "", "", fake_pdf(), self.admin)
        self.assertEqual(services.current_balance(), Decimal("7000"))


# ---------- Services — annulation ----------

class CancelTransactionTests(SetupMixin, TestCase):
    def _deposit(self, actor=None):
        return services.create_deposit(
            "1000", "", "", fake_pdf(), actor or self.admin,
        )

    def test_ok_creates_counter(self):
        t = self._deposit()
        counter = services.cancel_transaction(t, "erreur", fake_pdf(), self.admin)
        self.assertEqual(counter.direction, "WITHDRAWAL")
        self.assertEqual(counter.reverses_id, t.pk)
        self.assertEqual(counter.cancel_reason, "erreur")

    def test_reason_required(self):
        t = self._deposit()
        with self.assertRaises(BankError):
            services.cancel_transaction(t, "", fake_pdf(), self.admin)

    def test_attachment_required(self):
        t = self._deposit()
        with self.assertRaises(BankError):
            services.cancel_transaction(t, "erreur", None, self.admin)

    def test_cannot_cancel_counter(self):
        t = self._deposit()
        counter = services.cancel_transaction(t, "erreur", fake_pdf(), self.admin)
        with self.assertRaises(BankError):
            services.cancel_transaction(counter, "encore", fake_pdf(), self.admin)

    def test_cannot_cancel_twice(self):
        t = self._deposit()
        services.cancel_transaction(t, "erreur", fake_pdf(), self.admin)
        with self.assertRaises(BankError):
            services.cancel_transaction(t, "erreur2", fake_pdf(), self.admin)

    def test_bypass_balance(self):
        # Annuler un dépôt de 1000 avec un solde à 0 doit fonctionner
        # (la contre-opération est un WITHDRAWAL qui bypass la vérification).
        t = self._deposit()
        services.create_withdrawal("1000", "", "", fake_pdf(), self.admin)  # solde 0
        counter = services.cancel_transaction(t, "erreur", fake_pdf(), self.admin)
        self.assertEqual(services.current_balance(), Decimal("-1000"))

    def test_employee_can_cancel_own(self):
        t = self._deposit(actor=self.emp_manage)
        counter = services.cancel_transaction(t, "oups", fake_pdf(), self.emp_manage)
        self.assertEqual(counter.direction, "WITHDRAWAL")

    def test_employee_cannot_cancel_other(self):
        t = self._deposit(actor=self.other_emp)
        with self.assertRaises(BankError):
            services.cancel_transaction(t, "oups", fake_pdf(), self.emp_manage)

    def test_admin_can_cancel_any(self):
        t = self._deposit(actor=self.emp_manage)
        counter = services.cancel_transaction(t, "erreur", fake_pdf(), self.admin)
        self.assertEqual(counter.direction, "WITHDRAWAL")


# ---------- API — compte ----------

class ApiAccountTests(SetupMixin, TestCase):
    def test_get_account(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/banking/account/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("bank_name", r.json())

    def test_patch_by_admin(self):
        c = auth_client(self.admin)
        r = c.patch("/api/v1/banking/account/", data={
            "bank_name": "Afriland", "account_number": "001234",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["bank_name"], "Afriland")

    def test_patch_by_employee_refused(self):
        c = auth_client(self.emp)
        r = c.patch("/api/v1/banking/account/", data={"bank_name": "X"},
                    content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)

    def test_csrf_required(self):
        c = auth_client(self.admin)
        r = c.patch("/api/v1/banking/account/", data={"bank_name": "X"},
                    content_type="application/json")
        self.assertEqual(r.status_code, 403)

    def test_audit_on_patch(self):
        c = auth_client(self.admin)
        c.patch("/api/v1/banking/account/", data={"bank_name": "Afriland"},
                content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertTrue(
            AuditLog.objects.filter(action=AuditLog.Action.BANK_ACCOUNT_UPDATED).exists()
        )


# ---------- API — dépôts/retraits ----------

class ApiTransactionTests(SetupMixin, TestCase):
    def test_deposit_ok(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/banking/transactions/deposit/", data={
            "amount": "10000", "description": "Dépôt", "attachment": fake_pdf(),
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertTrue(r.json()["reference"].startswith("BQ-DEP-"))

    def test_deposit_without_attachment(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/banking/transactions/deposit/", data={
            "amount": "10000",
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_deposit_invalid_attachment(self):
        c = auth_client(self.admin)
        bad = SimpleUploadedFile("x.txt", b"hello", content_type="text/plain")
        r = c.post("/api/v1/banking/transactions/deposit/", data={
            "amount": "10000", "attachment": bad,
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_withdrawal_ok(self):
        services.create_deposit("10000", "", "", fake_pdf(), self.admin)
        c = auth_client(self.admin)
        r = c.post("/api/v1/banking/transactions/withdrawal/", data={
            "amount": "3000", "attachment": fake_pdf(),
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)

    def test_withdrawal_insufficient(self):
        services.create_deposit("1000", "", "", fake_pdf(), self.admin)
        c = auth_client(self.admin)
        r = c.post("/api/v1/banking/transactions/withdrawal/", data={
            "amount": "5000", "attachment": fake_pdf(),
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_employee_without_create_refused(self):
        c = auth_client(self.emp)
        r = c.post("/api/v1/banking/transactions/deposit/", data={
            "amount": "1000", "attachment": fake_pdf(),
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)

    def test_employee_with_create_ok(self):
        c = auth_client(self.emp_manage)
        r = c.post("/api/v1/banking/transactions/deposit/", data={
            "amount": "1000", "attachment": fake_pdf(),
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)

    def test_audit_deposit(self):
        c = auth_client(self.admin)
        c.post("/api/v1/banking/transactions/deposit/", data={
            "amount": "1000", "attachment": fake_pdf(),
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertTrue(
            AuditLog.objects.filter(action=AuditLog.Action.BANK_DEPOSIT_CREATED).exists()
        )


# ---------- API — filtres ----------

class ApiFilterTests(SetupMixin, TestCase):
    def setUp(self):
        super().setUp()
        services.create_deposit("1000", "a", "REF1", fake_pdf(), self.admin)
        services.create_deposit("2000", "b", "REF2", fake_pdf(), self.admin)
        services.create_withdrawal("500", "c", "", fake_pdf(), self.admin)

    def _client(self):
        return auth_client(self.admin)

    def test_list(self):
        r = self._client().get("/api/v1/banking/transactions/")
        self.assertEqual(r.json()["count"], 3)

    def test_filter_deposit(self):
        r = self._client().get("/api/v1/banking/transactions/?direction=DEPOSIT")
        self.assertEqual(r.json()["count"], 2)

    def test_filter_withdrawal(self):
        r = self._client().get("/api/v1/banking/transactions/?direction=WITHDRAWAL")
        self.assertEqual(r.json()["count"], 1)

    def test_search_reference(self):
        r = self._client().get("/api/v1/banking/transactions/?search=REF1")
        self.assertEqual(r.json()["count"], 1)

    def test_page_size_capped(self):
        r = self._client().get("/api/v1/banking/transactions/?page_size=9999")
        self.assertLessEqual(r.json()["page_size"], 100)


# ---------- API — annulation ----------

class ApiCancelTests(SetupMixin, TestCase):
    def _deposit(self):
        return services.create_deposit("1000", "", "", fake_pdf(), self.admin)

    def test_cancel_by_admin(self):
        t = self._deposit()
        c = auth_client(self.admin)
        r = c.post(f"/api/v1/banking/transactions/{t.pk}/cancel/", data={
            "reason": "erreur", "attachment": fake_pdf(),
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["reverses"], t.pk)

    def test_cancel_without_reason(self):
        t = self._deposit()
        c = auth_client(self.admin)
        r = c.post(f"/api/v1/banking/transactions/{t.pk}/cancel/", data={
            "attachment": fake_pdf(),
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)

    def test_cancel_without_attachment(self):
        t = self._deposit()
        c = auth_client(self.admin)
        r = c.post(f"/api/v1/banking/transactions/{t.pk}/cancel/", data={
            "reason": "erreur",
        }, format="multipart", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 400)


# ---------- API — summary ----------

class ApiSummaryTests(SetupMixin, TestCase):
    def test_summary(self):
        services.create_deposit("10000", "", "", fake_pdf(), self.admin)
        services.create_withdrawal("3000", "", "", fake_pdf(), self.admin)
        c = auth_client(self.admin)
        r = c.get("/api/v1/banking/summary/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["total_deposits"], "10000.00")
        self.assertEqual(r.json()["total_withdrawals"], "3000.00")
        self.assertEqual(r.json()["balance"], "7000.00")


# ---------- API — rapport PDF ----------

class ApiReportTests(SetupMixin, TestCase):
    def setUp(self):
        super().setUp()
        services.create_deposit("5000", "", "", fake_pdf(), self.admin)
        services.create_withdrawal("1000", "", "", fake_pdf(), self.admin)

    def test_pdf(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/banking/report/pdf/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r["Content-Type"], "application/pdf")

    def test_pdf_with_filters(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/banking/report/pdf/?direction=DEPOSIT")
        self.assertEqual(r.status_code, 200)


# ---------- Indépendance caisse ----------

class IndependenceTests(SetupMixin, TestCase):
    def test_bank_does_not_create_cash(self):
        services.create_deposit("10000", "", "", fake_pdf(), self.admin)
        self.assertEqual(CashMovement.objects.count(), 0)

    def test_cash_does_not_create_bank(self):
        from apps.cash import services as cash_services
        cash_services.create_entry("1000", "CASH", "", self.admin)
        self.assertEqual(BankTransaction.objects.count(), 0)
