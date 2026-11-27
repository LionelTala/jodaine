"""Tests des emballages vides (Mission 06 S5)."""
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import Client, TestCase

from apps.accounts.models import UserPermission
from apps.catalog.models import Brand, Category
from apps.catalog.products import Product
from apps.stock import empties_services
from apps.stock.empties import (
    ContainerType, EmptyCount, EmptyLevel, EmptyMovement, ProductContainer,
)
from apps.stock.empties_services import EmptyError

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
        UserPermission.objects.create(user=self.emp, code="stock.empties_view")
        self.bieres = Category.objects.get(code="BIE")
        self.brand = Brand.objects.create(name="Castel")

    def _make_product(self, empty_return=True, units_per_pack=12, name="Castel"):
        c = auth_client(self.admin)
        r = c.post("/api/v1/catalog/products/", data={
            "name": name, "brand": self.brand.pk, "volume_cl": 65,
            "category": self.bieres.pk, "units_per_pack": units_per_pack,
            "purchase_price_pack": 5000, "sale_price_pack": 6000,
            "sale_price_half_pack": 3000, "sale_price_unit": 600,
            "empty_return_required": empty_return,
            "is_active": True, "change_note": "",
        }, content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 201, r.content)
        return Product.objects.get(pk=r.json()["id"])

    def _container(self, name="Bouteille 65"):
        return ContainerType.objects.create(name=name)


# ---------- Modèles ----------

class EmptyMovementModelTests(SetupMixin, TestCase):
    def test_save_refuses_update(self):
        c = self._container()
        mv = EmptyMovement.objects.create(
            container_type=c, kind=EmptyMovement.Kind.OPENING,
            bottles_delta=10, balance_after=10,
        )
        mv.reason = "modif"
        with self.assertRaises(ValueError):
            mv.save()

    def test_delete_refused(self):
        c = self._container()
        mv = EmptyMovement.objects.create(
            container_type=c, kind=EmptyMovement.Kind.OPENING,
            bottles_delta=10, balance_after=10,
        )
        with self.assertRaises(ValueError):
            mv.delete()

    def test_delta_zero_refused(self):
        c = self._container()
        with self.assertRaises(ValueError):
            EmptyMovement.objects.create(
                container_type=c, kind=EmptyMovement.Kind.OPENING,
                bottles_delta=0, balance_after=0,
            )


class EmptyCountModelTests(SetupMixin, TestCase):
    def test_save_refuses_update(self):
        c = self._container()
        cnt = EmptyCount.objects.create(
            container_type=c, theoretical_bottles=10, counted_bottles=8,
            variance_bottles=-2, justification="ecart",
        )
        cnt.justification = "modif"
        with self.assertRaises(ValueError):
            cnt.save()

    def test_delete_refused(self):
        c = self._container()
        cnt = EmptyCount.objects.create(
            container_type=c, theoretical_bottles=10, counted_bottles=8,
            variance_bottles=-2, justification="ecart",
        )
        with self.assertRaises(ValueError):
            cnt.delete()


class ContainerTypeModelTests(SetupMixin, TestCase):
    def test_name_normalized(self):
        c = ContainerType.objects.create(name="  Bouteille   65  ")
        self.assertEqual(c.name, "Bouteille 65")

    def test_name_ci_unique(self):
        ContainerType.objects.create(name="Bouteille 65")
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                ContainerType.objects.create(name="BOUTEILLE 65")


# ---------- Services ----------

class CreateContainerTests(SetupMixin, TestCase):
    def test_create_ok(self):
        c = empties_services.create_container("  Bouteille   65  ", self.admin)
        self.assertEqual(c.name, "Bouteille 65")

    def test_empty_refused(self):
        with self.assertRaises(EmptyError):
            empties_services.create_container("   ", self.admin)

    def test_duplicate_ci_refused(self):
        empties_services.create_container("Bouteille 65", self.admin)
        with self.assertRaises(EmptyError):
            empties_services.create_container("bouteille 65", self.admin)


class UpdateContainerTests(SetupMixin, TestCase):
    def test_rename_ok(self):
        c = self._container("A")
        empties_services.update_container(c, {"name": "B"}, self.admin)
        c.refresh_from_db()
        self.assertEqual(c.name, "B")

    def test_rename_duplicate_refused(self):
        self._container("A")
        c = self._container("B")
        with self.assertRaises(EmptyError):
            empties_services.update_container(c, {"name": "a"}, self.admin)

    def test_toggle_active(self):
        c = self._container("A")
        empties_services.update_container(c, {"is_active": False}, self.admin)
        c.refresh_from_db()
        self.assertFalse(c.is_active)


class AssignTests(SetupMixin, TestCase):
    def test_assign_ok(self):
        p = self._make_product(empty_return=True)
        c = self._container()
        empties_services.assign(c, [p.pk], self.admin)
        self.assertTrue(ProductContainer.objects.filter(product=p, container_type=c).exists())

    def test_assign_refused_if_no_return_required(self):
        p = self._make_product(empty_return=False)
        c = self._container()
        with self.assertRaises(EmptyError):
            empties_services.assign(c, [p.pk], self.admin)

    def test_assign_refused_if_movements(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        p = self._make_product(empty_return=True)
        with self.assertRaises(EmptyError):
            empties_services.assign(c, [p.pk], self.admin)


class OpeningTests(SetupMixin, TestCase):
    def test_opening_ok(self):
        c = self._container()
        mv = empties_services.opening(c, 50, self.admin)
        self.assertEqual(mv.bottles_delta, 50)
        self.assertEqual(mv.balance_after, 50)
        self.assertEqual(EmptyLevel.objects.get(container_type=c).bottles, 50)

    def test_opening_once(self):
        c = self._container()
        empties_services.opening(c, 50, self.admin)
        with self.assertRaises(EmptyError):
            empties_services.opening(c, 10, self.admin)

    def test_opening_zero_refused(self):
        c = self._container()
        with self.assertRaises(EmptyError):
            empties_services.opening(c, 0, self.admin)


class ReturnedToSupplierTests(SetupMixin, TestCase):
    def test_ok(self):
        c = self._container()
        empties_services.opening(c, 20, self.admin)
        mv = empties_services.returned_to_supplier(c, 5, "retour", self.admin)
        self.assertEqual(mv.bottles_delta, -5)
        self.assertEqual(EmptyLevel.objects.get(container_type=c).bottles, 15)

    def test_negative_balance_refused(self):
        c = self._container()
        empties_services.opening(c, 3, self.admin)
        with self.assertRaises(EmptyError):
            empties_services.returned_to_supplier(c, 5, "retour", self.admin)


class BreakageTests(SetupMixin, TestCase):
    def test_ok(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        mv = empties_services.breakage(c, 3, "casse", self.admin)
        self.assertEqual(mv.bottles_delta, -3)

    def test_reason_required(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        with self.assertRaises(EmptyError):
            empties_services.breakage(c, 3, "", self.admin)

    def test_negative_balance_refused(self):
        c = self._container()
        empties_services.opening(c, 2, self.admin)
        with self.assertRaises(EmptyError):
            empties_services.breakage(c, 5, "casse", self.admin)


class AdjustTests(SetupMixin, TestCase):
    def test_in_ok(self):
        c = self._container()
        mv = empties_services.adjust(c, "IN", 5, "ajout", self.admin)
        self.assertEqual(mv.bottles_delta, 5)

    def test_out_ok(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        mv = empties_services.adjust(c, "OUT", 3, "retrait", self.admin)
        self.assertEqual(mv.bottles_delta, -3)

    def test_direction_invalid(self):
        c = self._container()
        with self.assertRaises(EmptyError):
            empties_services.adjust(c, "XX", 5, "r", self.admin)

    def test_reason_required(self):
        c = self._container()
        with self.assertRaises(EmptyError):
            empties_services.adjust(c, "IN", 5, "", self.admin)


class ReverseMovementTests(SetupMixin, TestCase):
    def test_ok(self):
        c = self._container()
        mv = empties_services.opening(c, 10, self.admin)
        corr = empties_services.reverse_movement(mv, "erreur", self.admin)
        self.assertEqual(corr.bottles_delta, -10)
        self.assertEqual(corr.reverses_id, mv.pk)
        self.assertEqual(EmptyLevel.objects.get(container_type=c).bottles, 0)

    def test_cannot_correct_correction(self):
        c = self._container()
        mv = empties_services.opening(c, 10, self.admin)
        corr = empties_services.reverse_movement(mv, "erreur", self.admin)
        with self.assertRaises(EmptyError):
            empties_services.reverse_movement(corr, "encore", self.admin)

    def test_cannot_correct_twice(self):
        c = self._container()
        mv = empties_services.opening(c, 10, self.admin)
        empties_services.reverse_movement(mv, "erreur", self.admin)
        with self.assertRaises(EmptyError):
            empties_services.reverse_movement(mv, "erreur2", self.admin)

    def test_reason_required(self):
        c = self._container()
        mv = empties_services.opening(c, 10, self.admin)
        with self.assertRaises(EmptyError):
            empties_services.reverse_movement(mv, "", self.admin)

    def test_negative_balance_refused(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        empties_services.returned_to_supplier(c, 5, "r", self.admin)  # solde 5
        # Corriger l'opening (-10) donnerait -5 -> refusé
        mv = EmptyMovement.objects.filter(
            container_type=c, kind=EmptyMovement.Kind.OPENING,
        ).first()
        with self.assertRaises(EmptyError):
            empties_services.reverse_movement(mv, "erreur", self.admin)


class RecordCountTests(SetupMixin, TestCase):
    def test_no_variance(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        cnt = empties_services.record_count(c, 10, "", self.admin)
        self.assertEqual(cnt.variance_bottles, 0)
        self.assertIsNone(cnt.movement_id)
        self.assertEqual(EmptyMovement.objects.filter(container_type=c).count(), 1)

    def test_variance_requires_justification(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        with self.assertRaises(EmptyError):
            empties_services.record_count(c, 8, "ab", self.admin)

    def test_variance_positive(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        cnt = empties_services.record_count(c, 12, "plus", self.admin)
        self.assertEqual(cnt.variance_bottles, 2)
        self.assertEqual(cnt.movement.kind, EmptyMovement.Kind.ADJUSTMENT_IN)
        self.assertEqual(EmptyLevel.objects.get(container_type=c).bottles, 12)

    def test_variance_negative(self):
        c = self._container()
        empties_services.opening(c, 10, self.admin)
        cnt = empties_services.record_count(c, 7, "moins", self.admin)
        self.assertEqual(cnt.variance_bottles, -3)
        self.assertEqual(cnt.movement.kind, EmptyMovement.Kind.ADJUSTMENT_OUT)
        self.assertEqual(EmptyLevel.objects.get(container_type=c).bottles, 7)


class RequiredEmptiesTests(SetupMixin, TestCase):
    def test_pack(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        self.assertEqual(empties_services.required_empties(p, "PACK", 2), 24)

    def test_half(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        # s''appuyer sur packaging_type=CRATE + sale_price_half_pack renseigné
        self.assertEqual(empties_services.required_empties(p, "HALF", 1), 6)

    def test_half_refused_if_not_sold(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        Product.objects.filter(pk=p.pk).update(
            packaging_type=Category.PackagingType.CARTON,
            sale_price_half_pack=None,
        )
        p.refresh_from_db()
        with self.assertRaises(EmptyError):
            empties_services.required_empties(p, "HALF", 1)

    def test_unit(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        self.assertEqual(empties_services.required_empties(p, "UNIT", 3), 3)

    def test_no_return_required(self):
        p = self._make_product(empty_return=False)
        self.assertEqual(empties_services.required_empties(p, "PACK", 5), 0)


class CheckReturnsTests(SetupMixin, TestCase):
    def test_exact_ok(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        empties_services.check_returns([(p, "PACK", 1, 12)])

    def test_less_refused(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        with self.assertRaises(EmptyError):
            empties_services.check_returns([(p, "PACK", 1, 11)])

    def test_more_refused(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        with self.assertRaises(EmptyError):
            empties_services.check_returns([(p, "PACK", 1, 13)])


class RecordReturnsForSaleTests(SetupMixin, TestCase):
    def test_ok_and_idempotent(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        c = self._container()
        empties_services.assign(c, [p.pk], self.admin)
        empties_services.record_returns_for_sale("sale-1", [(p, "PACK", 1, 12)], self.admin)
        empties_services.record_returns_for_sale("sale-1", [(p, "PACK", 1, 12)], self.admin)
        self.assertEqual(
            EmptyMovement.objects.filter(
                source_type="sale", source_id="sale-1",
                kind=EmptyMovement.Kind.RETURN_FROM_CLIENT,
            ).count(),
            1,
        )
        self.assertEqual(EmptyLevel.objects.get(container_type=c).bottles, 12)


# ---------- API ----------

class ApiTests(SetupMixin, TestCase):
    def _create_container(self, name="Bouteille 65"):
        c = auth_client(self.admin)
        return c.post("/api/v1/stock/empties/containers/", data={"name": name},
                      content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c)).json()

    def test_anonymous_401(self):
        self.assertEqual(Client().get("/api/v1/stock/empties/levels/").status_code, 401)

    def test_employee_reads_but_cannot_write(self):
        c = auth_client(self.emp)
        self.assertEqual(c.get("/api/v1/stock/empties/levels/").status_code, 200)
        r = c.post("/api/v1/stock/empties/containers/", data={"name": "X"},
                   content_type="application/json", HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 403)

    def test_csrf_required_on_post(self):
        c = auth_client(self.admin)
        r = c.post("/api/v1/stock/empties/containers/", data={"name": "X"},
                   content_type="application/json")
        self.assertEqual(r.status_code, 403)

    def test_delete_container_405(self):
        c = auth_client(self.admin)
        container = self._create_container()
        r = c.delete(f"/api/v1/stock/empties/containers/{container['id']}/",
                     HTTP_X_CSRFTOKEN=csrf(c))
        self.assertEqual(r.status_code, 405)

    def test_admin_full_flow(self):
        p = self._make_product(empty_return=True, units_per_pack=12)
        c = auth_client(self.admin)
        token = csrf(c)

        # create container
        r = c.post("/api/v1/stock/empties/containers/", data={"name": "C65"},
                   content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201, r.content)
        container = r.json()

        # patch
        r = c.patch(f"/api/v1/stock/empties/containers/{container['id']}/",
                    data={"is_active": True}, content_type="application/json",
                    HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 200)

        # assign
        r = c.post(f"/api/v1/stock/empties/containers/{container['id']}/assign/",
                   data={"products": [p.pk]}, content_type="application/json",
                   HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 200)

        # opening 50
        r = c.post("/api/v1/stock/empties/opening/",
                   data={"container": container["id"], "bottles": 50},
                   content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201, r.content)

        # levels — chercher par id
        r = c.get("/api/v1/stock/empties/levels/")
        self.assertEqual(r.status_code, 200)
        row = next(
            x for x in r.json()["results"]
            if x["container"]["id"] == container["id"]
        )
        self.assertEqual(row["bottles"], 50)

        # returns 10 -> solde 40
        r = c.post("/api/v1/stock/empties/returns-to-supplier/",
                   data={"container": container["id"], "bottles": 10, "reason": "retour"},
                   content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201, r.content)

        # breakage 5 -> solde 35
        r = c.post("/api/v1/stock/empties/breakage/",
                   data={"container": container["id"], "bottles": 5, "reason": "casse"},
                   content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201, r.content)

        # adjustments IN 2 -> solde 37
        r = c.post("/api/v1/stock/empties/adjustments/",
                   data={"container": container["id"], "direction": "IN", "bottles": 2,
                         "reason": "ajout"},
                   content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201, r.content)
        adjust_id = r.json()["id"]

        # reverse du petit ajustement (+2) -> -2 -> solde 35
        # (on ne corrige PAS l''opening : -50 donnerait -15, refusé)
        r = c.post(f"/api/v1/stock/empties/movements/{adjust_id}/reverse/",
                   data={"reason": "erreur"}, content_type="application/json",
                   HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201, r.content)

        # movements
        r = c.get("/api/v1/stock/empties/movements/")
        self.assertEqual(r.status_code, 200)
        self.assertGreaterEqual(r.json()["count"], 5)

        # counts : compté 30, théorique 35 -> variance -5 -> solde 30
        r = c.post("/api/v1/stock/empties/counts/",
                   data={"container": container["id"], "counted_bottles": 30,
                         "justification": "comptage"},
                   content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201, r.content)

        # get counts
        r = c.get("/api/v1/stock/empties/counts/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 1)

        # summary
        r = c.get("/api/v1/stock/empties/summary/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("total_bottles", r.json())

    def test_count_variance_label(self):
        c = auth_client(self.admin)
        container = self._create_container()
        token = csrf(c)
        c.post("/api/v1/stock/empties/opening/",
               data={"container": container["id"], "bottles": 20},
               content_type="application/json", HTTP_X_CSRFTOKEN=token)
        r = c.post("/api/v1/stock/empties/counts/",
                   data={"container": container["id"], "counted_bottles": 18,
                         "justification": "ecart"},
                   content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.json()["variance_bottles"], -2)
        self.assertIn("en moins", r.json()["variance_label"])

    def test_page_size_capped(self):
        c = auth_client(self.admin)
        r = c.get("/api/v1/stock/empties/levels/?page_size=9999")
        self.assertEqual(r.status_code, 200)
        self.assertLessEqual(r.json()["page_size"], 100)
