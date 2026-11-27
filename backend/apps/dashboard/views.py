"""Vue du tableau de bord."""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.accounts.auth import ApiError
from apps.dashboard import services


@api_view(["GET"])
def summary_view(request):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    period = request.query_params.get("period") or "this_month"
    date_from = request.query_params.get("date_from")
    date_to = request.query_params.get("date_to")
    return Response(services.build_summary(request.user, period, date_from, date_to))
