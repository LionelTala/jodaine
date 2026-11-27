"""Tests d'authentification conformes au contrat d'API."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from apps.accounts.auth import can_reset_password
from apps.accounts.models import AuditLog, LoginAttempt

User = get_user_model()


def client_with_csrf():
    c = Client(enforce_csrf_checks=True)
    r = c.get("/api/v1/auth/csrf/")
    return c, r.json()["csrfToken"]


def login(c, token, identifier, password):
    return c.post(
        "/api/v1/auth/login/",
        data={"identifier": identifier, "password": password},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )


def current_csrf(c):
    return c.cookies["csrftoken"].value


class AdminRemovedTests(TestCase):
    def test_admin_returns_404(self):
        self.assertEqual(self.client.get("/admin/").status_code, 404)


class DefaultAuthTests(TestCase):
    def test_protected_endpoint_without_session_returns_401(self):
        r = self.client.get("/api/v1/auth/me/")
        self.assertEqual(r.status_code, 401)
        self.assertEqual(r.json()["code"], "not_authenticated")

    def test_health_public(self):
        self.assertEqual(self.client.get("/api/v1/health/").status_code, 200)

    def test_csrf_public(self):
        r = self.client.get("/api/v1/auth/csrf/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("csrfToken", r.json())


class ErrorFormatTests(TestCase):
    def test_404_format(self):
        r = self.client.get("/api/v1/inexistant/")
        self.assertEqual(r.status_code, 404)
        self.assertEqual(r.json()["code"], "not_found")

    def test_405_format(self):
        r = self.client.post("/api/v1/health/")
        self.assertEqual(r.status_code, 405)
        self.assertEqual(r.json()["code"], "method_not_allowed")


class LoginTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="alice", email="Alice@Example.com", password="secret12",
        )

    def test_login_by_username(self):
        c, token = client_with_csrf()
        r = login(c, token, "alice", "secret12")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["user"]["username"], "alice")
        self.assertIn("csrfToken", r.json())

    def test_login_by_email_case_insensitive(self):
        c, token = client_with_csrf()
        self.assertEqual(login(c, token, "ALICE@example.COM", "secret12").status_code, 200)

    def test_unknown_wrong_inactive_same_response(self):
        c, token = client_with_csrf()
        r1 = login(c, token, "ghost", "x")
        c2, t2 = client_with_csrf()
        r2 = login(c2, t2, "alice", "wrong")
        self.user.is_active = False
        self.user.save()
        c3, t3 = client_with_csrf()
        r3 = login(c3, t3, "alice", "secret12")
        for r in (r1, r2, r3):
            self.assertEqual(r.status_code, 401)
            self.assertEqual(r.json(), {"code": "invalid_credentials",
                                        "detail": "Identifiant ou mot de passe incorrect."})

    def test_login_without_csrf_returns_403(self):
        c = Client(enforce_csrf_checks=True)
        c.get("/api/v1/auth/csrf/")
        r = c.post("/api/v1/auth/login/",
                   data={"identifier": "alice", "password": "secret12"},
                   content_type="application/json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()["code"], "csrf_failed")

    def test_session_key_rotates(self):
        c, token = client_with_csrf()
        login(c, token, "alice", "secret12")
        k1 = c.session.session_key
        login(c, current_csrf(c), "alice", "secret12")
        self.assertNotEqual(k1, c.session.session_key)

    def test_password_never_in_response(self):
        c, token = client_with_csrf()
        r = login(c, token, "alice", "secret12")
        self.assertNotIn("secret12", r.content.decode())
        self.assertNotIn("password", r.json()["user"])


class MeLogoutTests(TestCase):
    def setUp(self):
        User.objects.create_user(username="alice", password="secret12")

    def test_me_then_logout_then_me(self):
        c, token = client_with_csrf()
        login(c, token, "alice", "secret12")
        r = c.get("/api/v1/auth/me/")
        self.assertEqual(r.status_code, 200)
        for k in ("is_staff", "is_superuser", "password"):
            self.assertNotIn(k, r.json()["user"])
        r = c.post("/api/v1/auth/logout/",
                   content_type="application/json", HTTP_X_CSRFTOKEN=current_csrf(c))
        self.assertEqual(r.status_code, 204)
        self.assertEqual(c.get("/api/v1/auth/me/").status_code, 401)

    def test_logout_without_session_204(self):
        c, token = client_with_csrf()
        r = c.post("/api/v1/auth/logout/",
                   content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 204)


class CookieTests(TestCase):
    def setUp(self):
        User.objects.create_user(username="alice", password="secret12")

    def test_cookies_httponly_samesite(self):
        c, token = client_with_csrf()
        login(c, token, "alice", "secret12")
        for name in ("sessionid", "csrftoken"):
            cookie = c.cookies[name]
            self.assertTrue(cookie["httponly"])
            self.assertEqual(cookie["samesite"], "Lax")

    def test_session_ttl(self):
        from django.conf import settings
        self.assertEqual(settings.SESSION_COOKIE_AGE, 7200)
        self.assertTrue(settings.SESSION_SAVE_EVERY_REQUEST)


class CorsTests(TestCase):
    def test_preflight_allowed_origin_with_credentials(self):
        r = self.client.options(
            "/api/v1/auth/login/",
            HTTP_ORIGIN="http://localhost:4200",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
        )
        self.assertIn(r.status_code, (200, 204))
        self.assertEqual(r["Access-Control-Allow-Credentials"], "true")


class ThrottlingTests(TestCase):
    def setUp(self):
        User.objects.create_user(username="alice", password="secret12")

    def test_sixth_attempt_blocked_even_with_correct_password(self):
        c, token = client_with_csrf()
        for _ in range(5):
            self.assertEqual(login(c, token, "alice", "wrong").status_code, 401)
        r = login(c, token, "alice", "secret12")
        self.assertEqual(r.status_code, 429)
        self.assertIn("retry_after", r.json())
        self.assertIn("Retry-After", r)

    def test_unknown_identifier_same_block(self):
        c, token = client_with_csrf()
        for _ in range(5):
            login(c, token, "ghost", "x")
        self.assertEqual(login(c, token, "ghost", "x").status_code, 429)

    def test_blocked_attempt_not_recorded(self):
        c, token = client_with_csrf()
        for _ in range(5):
            login(c, token, "alice", "wrong")
        before = LoginAttempt.objects.count()
        login(c, token, "alice", "secret12")
        self.assertEqual(LoginAttempt.objects.count(), before)

    def test_window_expiry_unblocks(self):
        c, token = client_with_csrf()
        for _ in range(5):
            login(c, token, "alice", "wrong")
        future = timezone.now() + timedelta(seconds=1000)
        with patch("apps.accounts.views.timezone.now", return_value=future):
            self.assertEqual(login(c, token, "alice", "secret12").status_code, 200)

    def test_success_resets_counter(self):
        c, token = client_with_csrf()
        for _ in range(4):
            login(c, token, "alice", "wrong")
        login(c, token, "alice", "secret12")
        self.assertEqual(LoginAttempt.objects.filter(identifier_key="alice").count(), 0)

    @override_settings(AUTH_MAX_FAILURES=2)
    def test_threshold_from_settings(self):
        c, token = client_with_csrf()
        login(c, token, "alice", "wrong")
        login(c, token, "alice", "wrong")
        self.assertEqual(login(c, token, "alice", "secret12").status_code, 429)


class AuditTests(TestCase):
    def setUp(self):
        User.objects.create_user(username="alice", password="secret12")

    def test_events_logged_and_no_password(self):
        c, token = client_with_csrf()
        login(c, token, "alice", "secret12")
        c.post("/api/v1/auth/logout/",
               content_type="application/json", HTTP_X_CSRFTOKEN=current_csrf(c))
        self.assertTrue(AuditLog.objects.filter(action=AuditLog.Action.LOGIN_SUCCESS).exists())
        self.assertTrue(AuditLog.objects.filter(action=AuditLog.Action.LOGOUT).exists())
        for log in AuditLog.objects.all():
            self.assertNotIn("secret12", str(log.details))

    def test_unknown_identifier_hashed(self):
        c, token = client_with_csrf()
        login(c, token, "ghost@example.com", "x")
        log = AuditLog.objects.filter(action=AuditLog.Action.LOGIN_FAILURE).first()
        self.assertIsNotNone(log)
        self.assertIn("identifier_hash", log.details)
        self.assertNotIn("ghost", str(log.details))


class PasswordChangeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="alice", password="secret12")

    def _do(self, c, token, old, new, confirm):
        return c.post("/api/v1/auth/password/change/",
                      data={"old_password": old, "new_password": new,
                            "new_password_confirm": confirm},
                      content_type="application/json", HTTP_X_CSRFTOKEN=token)

    def test_wrong_old_400(self):
        c, t = client_with_csrf()
        login(c, t, "alice", "secret12")
        t = current_csrf(c)
        r = self._do(c, t, "wrong", "newpass1", "newpass1")
        self.assertEqual(r.status_code, 400)
        self.assertIn("old_password", r.json()["errors"])

    def test_confirm_mismatch_400(self):
        c, t = client_with_csrf()
        login(c, t, "alice", "secret12")
        t = current_csrf(c)
        self.assertEqual(self._do(c, t, "secret12", "newpass1", "other12").status_code, 400)

    def test_short_and_six(self):
        c, t = client_with_csrf()
        login(c, t, "alice", "secret12")
        t = current_csrf(c)
        self.assertEqual(self._do(c, t, "secret12", "abc", "abc").status_code, 400)
        self.assertEqual(self._do(c, t, "secret12", "abcdef", "abcdef").status_code, 200)

    def test_current_session_kept_other_invalidated(self):
        c1, t1 = client_with_csrf()
        login(c1, t1, "alice", "secret12")
        c2, t2 = client_with_csrf()
        login(c2, t2, "alice", "secret12")
        self.assertEqual(
            self._do(c1, current_csrf(c1), "secret12", "newpass1", "newpass1").status_code, 200)
        self.assertEqual(c1.get("/api/v1/auth/me/").status_code, 200)
        self.assertEqual(c2.get("/api/v1/auth/me/").status_code, 401)

    def test_throttle_after_five_errors(self):
        c, t = client_with_csrf()
        login(c, t, "alice", "secret12")
        for _ in range(5):
            self._do(c, current_csrf(c), "wrong", "newpass1", "newpass1")
        self.assertEqual(
            self._do(c, current_csrf(c), "secret12", "newpass1", "newpass1").status_code, 429)


class _ResetBase(TestCase):
    def setUp(self):
        self.root = User.objects.create_user(username="root", password="secret12", role=User.Role.SUPER_ADMIN)
        self.admin = User.objects.create_user(username="admin1", password="secret12", role=User.Role.ADMIN)
        self.emp = User.objects.create_user(username="emp1", password="secret12", role=User.Role.EMPLOYEE)

    def _reset(self, c, uid, new="newpass1", confirm="newpass1"):
        return c.post(f"/api/v1/auth/users/{uid}/reset-password/",
                      data={"new_password": new, "new_password_confirm": confirm},
                      content_type="application/json",
                      HTTP_X_CSRFTOKEN=current_csrf(c))


class ResetPasswordSuperAdminTests(_ResetBase):
    def test_super_admin_can_reset_admin_and_employee(self):
        c, t = client_with_csrf()
        login(c, t, "root", "secret12")
        self.assertEqual(self._reset(c, self.admin.pk).status_code, 200)
        self.assertEqual(self._reset(c, self.emp.pk).status_code, 200)

    def test_super_admin_cannot_reset_self(self):
        c, t = client_with_csrf()
        login(c, t, "root", "secret12")
        self.assertEqual(self._reset(c, self.root.pk).status_code, 403)

    def test_unknown_target_404(self):
        c, t = client_with_csrf()
        login(c, t, "root", "secret12")
        self.assertEqual(self._reset(c, 999999).status_code, 404)


class ResetPasswordAdminTests(_ResetBase):
    def test_admin_can_reset_employee(self):
        c, t = client_with_csrf()
        login(c, t, "admin1", "secret12")
        self.assertEqual(self._reset(c, self.emp.pk).status_code, 200)

    def test_admin_cannot_reset_super_admin(self):
        c, t = client_with_csrf()
        login(c, t, "admin1", "secret12")
        self.assertEqual(self._reset(c, self.root.pk).status_code, 403)

    def test_admin_cannot_reset_self(self):
        c, t = client_with_csrf()
        login(c, t, "admin1", "secret12")
        self.assertEqual(self._reset(c, self.admin.pk).status_code, 403)


class ResetPasswordEmployeeTests(_ResetBase):
    def test_employee_cannot_reset_anyone(self):
        c, t = client_with_csrf()
        login(c, t, "emp1", "secret12")
        self.assertEqual(self._reset(c, self.admin.pk).status_code, 403)
        self.assertEqual(self._reset(c, self.root.pk).status_code, 403)


class ResetPasswordSessionTests(_ResetBase):
    def test_target_session_invalidated(self):
        c_emp, t_emp = client_with_csrf()
        login(c_emp, t_emp, "emp1", "secret12")
        c_adm, t_adm = client_with_csrf()
        login(c_adm, t_adm, "admin1", "secret12")
        self.assertEqual(self._reset(c_adm, self.emp.pk).status_code, 200)
        self.assertEqual(c_emp.get("/api/v1/auth/me/").status_code, 401)
        self.assertEqual(c_adm.get("/api/v1/auth/me/").status_code, 200)
        c_emp2, t_emp2 = client_with_csrf()
        self.assertEqual(login(c_emp2, t_emp2, "emp1", "secret12").status_code, 401)
        c_emp3, t_emp3 = client_with_csrf()
        self.assertEqual(login(c_emp3, t_emp3, "emp1", "newpass1").status_code, 200)


class PolicyTests(TestCase):
    def test_can_reset_password_matrix(self):
        root = User(username="r", role=User.Role.SUPER_ADMIN); root.pk = 1
        adm = User(username="a", role=User.Role.ADMIN); adm.pk = 2
        emp = User(username="e", role=User.Role.EMPLOYEE); emp.pk = 3
        self.assertFalse(can_reset_password(root, root))
        self.assertTrue(can_reset_password(root, adm))
        self.assertTrue(can_reset_password(root, emp))
        self.assertFalse(can_reset_password(adm, root))
        self.assertFalse(can_reset_password(adm, adm))
        self.assertTrue(can_reset_password(adm, emp))
        self.assertFalse(can_reset_password(emp, root))
        self.assertFalse(can_reset_password(emp, adm))
        self.assertFalse(can_reset_password(emp, emp))
