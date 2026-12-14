"""Vues du module approvisionnements."""
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error, client_ip
from apps.accounts.models import AuditLog
from apps.accounts.registry import user_has_permission
from apps.procurement import constants, services
from apps.procurement.pdf import build_procurement_pdf


def _require(request, code):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, code):
        raise ApiError("permission_denied", 403)


def _paginate(request, items):
    try:
        page = max(1, int(request.query_params.get("page", 1)))
    except (TypeError, ValueError):
        page = 1
    try:
        page_size = int(request.query_params.get("page_size", 20))
    except (TypeError, ValueError):
        page_size = 20
    page_size = min(max(1, page_size), 100)
    count = len(items)
    start = (page - 1) * page_size
    return count, page, page_size, items[start:start + page_size]





def _audit(action, actor, request, target_label, details):
    ip = client_ip(request) if request is not None else None
    ua = (request.META.get("HTTP_USER_AGENT", "") if request is not None else "")[:255]
    AuditLog.objects.create(
        action=action,
        actor=actor if actor and actor.is_authenticated else None,
        actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
        target=None, target_label=(target_label or "")[:150],
        ip_address=ip, user_agent=ua, details=details or {},
    )


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def order_pdf_view(request):
    from apps.accounts.auth import client_ip as _ci  # noqa: F401
    from django.middleware.csrf import CsrfViewMiddleware

    def _enforce_csrf(req):
        mw = CsrfViewMiddleware(lambda r: None)
        return mw.process_view(req, None, (), {}) is None

    _require(request, "procurement.create")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    ser = OrderPdfSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)

    from apps.catalog.products import Product
    ids = [l["product"] for l in ser.validated_data["lines"]]
    products = {p.pk: p for p in Product.objects.filter(pk__in=ids, is_active=True).select_related("brand")}

    lines = []
    for raw in ser.validated_data["lines"]:
        pid = raw["product"]
        product = products.get(pid)
        if product is None:
            return build_error(
                "validation_error", 400,
                errors={"lines": [f"Produit {pid} introuvable ou inactif."]},
            )
        qty = int(raw["quantity_packs"])
        price = int(product.purchase_price_pack or 0)
        lines.append({
            "product_id": product.pk,
            "reference": product.reference,
            "name": product.name,
            "brand": product.brand.name,
            "pack_label": product.pack_label,
            "units_per_pack": product.units_per_pack,
            "quantity_packs": qty,
            "purchase_price_pack": price,
            "line_total": price * qty,
        })

    response, reference = build_procurement_pdf(lines, request.user.username)
    _audit(
        AuditLog.Action.PROCUREMENT_PDF_GENERATED, request.user, request,
        f"procurement:{reference}",
        {
            "reference": reference,
            "line_count": len(lines),
            "total": str(sum(l["line_total"] for l in lines)),
        },
    )
    return response


class OrderLineInputSerializer(serializers.Serializer):
    product = serializers.IntegerField()
    quantity_packs = serializers.IntegerField(min_value=1)


class OrderPdfSerializer(serializers.Serializer):
    lines = OrderLineInputSerializer(many=True, allow_empty=False)


@api_view(["GET"])
def suggestions_view(request):
    _require(request, "procurement.view")

    try:
        horizon = int(request.query_params.get("horizon", constants.DEFAULT_HORIZON))
    except (TypeError, ValueError):
        horizon = constants.DEFAULT_HORIZON
    if horizon not in constants.HORIZON_DAYS:
        raise ApiError("validation_error", 400)

    search = (request.query_params.get("search") or "").strip()
    packaging_type = request.query_params.get("packaging_type")
    priority = request.query_params.get("priority")

    suggestions, history_days = services.build_suggestions(
        horizon=horizon,
        search=search or None,
        packaging_type=packaging_type,
        priority_filter=priority,
    )

    count, page, page_size, rows = _paginate(request, suggestions)
    return Response({
        "count": count,
        "page": page,
        "page_size": page_size,
        "horizon": horizon,
        "history_days": history_days,
        "results": rows,
    })



