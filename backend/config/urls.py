from django.http import JsonResponse
from django.urls import include, path


def json_404(request, exception):
    return JsonResponse(
        {"code": "not_found", "detail": "Ressource introuvable."},
        status=404,
    )


handler404 = "config.urls.json_404"

urlpatterns = [
    path("api/v1/", include(("api.v1.urls", "v1"), namespace="v1")),
]
