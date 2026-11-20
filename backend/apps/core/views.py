from django.db import connection
from django.db.utils import Error as DatabaseError
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthView(APIView):
    """Vérifie que l'API répond et que la base de données est joignable."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def get(self, request):
        try:
            connection.ensure_connection()
            database = "ok"
        except DatabaseError:
            database = "unavailable"

        payload = {"status": "ok" if database == "ok" else "degraded",
                   "api_version": "v1",
                   "database": database}
        http_status = status.HTTP_200_OK if database == "ok" else status.HTTP_503_SERVICE_UNAVAILABLE
        return Response(payload, status=http_status)
