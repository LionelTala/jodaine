from unittest.mock import patch

from django.db.utils import OperationalError
from django.test import TestCase
from django.urls import reverse


class HealthEndpointTests(TestCase):
    def test_url_is_versioned(self):
        self.assertEqual(reverse("v1:health"), "/api/v1/health/")

    def test_health_ok(self):
        response = self.client.get("/api/v1/health/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {"status": "ok", "api_version": "v1", "database": "ok"},
        )

    def test_health_when_database_is_down(self):
        with patch("apps.core.views.connection") as fake_connection:
            fake_connection.ensure_connection.side_effect = OperationalError("secret detail")
            response = self.client.get("/api/v1/health/")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["database"], "unavailable")
        self.assertNotIn("secret detail", response.content.decode())

    def test_health_rejects_post(self):
        self.assertEqual(self.client.post("/api/v1/health/").status_code, 405)

    def test_unversioned_path_does_not_exist(self):
        self.assertEqual(self.client.get("/api/health/").status_code, 404)
