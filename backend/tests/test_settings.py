import importlib
import os
import sys
from unittest.mock import patch

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.core.handlers.wsgi import WSGIHandler
from django.test import SimpleTestCase

PRODUCTION_MODULE = "config.settings.production"


def load_production(remove=(), **extra):
    env = {"ALLOWED_HOSTS": "api.jodaineafrica.com"}
    env.update(extra)
    with patch.dict(os.environ, env):
        for name in remove:
            os.environ.pop(name, None)
        sys.modules.pop(PRODUCTION_MODULE, None)
        try:
            return importlib.import_module(PRODUCTION_MODULE)
        finally:
            sys.modules.pop(PRODUCTION_MODULE, None)


class BaseSettingsTests(SimpleTestCase):
    def test_secret_key_comes_from_environment(self):
        self.assertTrue(settings.SECRET_KEY)
        self.assertNotEqual(settings.SECRET_KEY, "change-me")

    def test_static_and_media_are_separate(self):
        self.assertEqual(settings.STATIC_URL, "/static/")
        self.assertEqual(settings.MEDIA_URL, "/media/")
        self.assertNotEqual(settings.STATIC_ROOT, settings.MEDIA_ROOT)

    def test_database_is_postgresql(self):
        self.assertEqual(settings.DATABASES["default"]["ENGINE"], "django.db.backends.postgresql")

    def test_session_authentication_is_configured(self):
        # Remplace l'ancien test « aucune authentification » : la mission
        # a précisément pour but de configurer l'authentification par session.
        self.assertEqual(
            settings.REST_FRAMEWORK["DEFAULT_AUTHENTICATION_CLASSES"],
            ["apps.accounts.auth.CsrfSessionAuthentication"],
        )

    def test_default_permission_is_authenticated(self):
        self.assertEqual(
            settings.REST_FRAMEWORK["DEFAULT_PERMISSION_CLASSES"],
            ["rest_framework.permissions.IsAuthenticated"],
        )


class ProductionSettingsTests(SimpleTestCase):
    def test_debug_is_disabled(self):
        self.assertIs(load_production().DEBUG, False)

    def test_debug_cannot_be_enabled_by_environment(self):
        self.assertIs(load_production(DEBUG="True").DEBUG, False)

    def test_allowed_hosts_comes_from_environment(self):
        self.assertEqual(load_production().ALLOWED_HOSTS, ["api.jodaineafrica.com"])

    def test_allowed_hosts_is_mandatory(self):
        with self.assertRaises(ImproperlyConfigured):
            load_production(remove=("ALLOWED_HOSTS",))

    def test_secure_defaults(self):
        module = load_production()
        self.assertTrue(module.SECURE_SSL_REDIRECT)
        self.assertTrue(module.SESSION_COOKIE_SECURE)
        self.assertTrue(module.CSRF_COOKIE_SECURE)
        self.assertGreater(module.SECURE_HSTS_SECONDS, 0)

    def test_proxy_header_is_opt_in(self):
        self.assertFalse(hasattr(load_production(BEHIND_PROXY="False"), "SECURE_PROXY_SSL_HEADER"))
        self.assertEqual(
            load_production(BEHIND_PROXY="True").SECURE_PROXY_SSL_HEADER,
            ("HTTP_X_FORWARDED_PROTO", "https"),
        )


class PassengerEntryPointTests(SimpleTestCase):
    def test_passenger_exposes_wsgi_application(self):
        import passenger_wsgi

        self.assertIsInstance(passenger_wsgi.application, WSGIHandler)
