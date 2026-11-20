from django.test import TestCase, override_settings

ALLOWED = "http://localhost:4200"


@override_settings(CORS_ALLOWED_ORIGINS=[ALLOWED])
class CorsTests(TestCase):
    def test_allowed_origin_gets_header(self):
        response = self.client.get("/api/v1/health/", headers={"Origin": ALLOWED})
        self.assertEqual(response["Access-Control-Allow-Origin"], ALLOWED)

    def test_unknown_origin_gets_no_header(self):
        response = self.client.get("/api/v1/health/", headers={"Origin": "http://evil.example"})
        self.assertNotIn("Access-Control-Allow-Origin", response)
