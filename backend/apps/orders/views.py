"""Vues du module commandes (B1-D : liste, détail, historique, PDF)."""
from django.db.models import Q
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error
from apps.accounts.models import AuditLog
from apps.accounts.registry import user_has_permission
from apps.orders import services
from apps.orders.models import Order
from apps.orders.pdf import build_order_pdf


def _enforce_csrf(request):
    middleware = CsrfViewMiddleware(lambda r: None)
    return middleware.process_view(request, None, (), {}) is None


def _require(request, code):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, code):
        raise ApiError("permission_denied", 403)


def _paginate(request, qs):
    try:
        page = max(1, int(request.query_params.get("page", 1)))
    except (TypeError, ValueError):
        page = 1
    try:
        page_size = int(request.query_params.get("page_size", 20))
    except (TypeError, ValueError):
        page_size = 20
    page_size = min(max(1, page_size), 100)
    count = qs.count()
    start = (page - 1) * page_size
    return count, page, page_size, qs[start:start + page_size]


_ORDERING_WHITELIST = {
    "created_at", "-created_at",
    "total_paid", "-total_paid",
    "reference", "-reference",
}


def _line_out(ol):
    from apps.orders.models import OrderLine
    return {
        "id": ol.pk,
        "product": {
            "id": ol.product_id, "reference": ol.product.reference,
            "name": ol.product.name,
        },
        "format": ol.format,
        "format_label": OrderLine.Format(ol.format).label,
        "quantity": ol.quantity,
        "units_per_pack_snapshot": ol.units_per_pack_snapshot,
        "packaging_type_snapshot": ol.packaging_type_snapshot,
        "catalogue_unit_price": str(ol.catalogue_unit_price),
        "applied_unit_price": str(ol.applied_unit_price),
        "unit_discount": str(ol.unit_discount),
        "line_catalogue_total": str(ol.line_catalogue_total),
        "line_discount_total": str(ol.line_discount_total),
        "line_total": str(ol.line_total),
        "empty_returns": [
            {
                "container_type": {"id": r.container_type_id, "name": r.container_type.name},
                "bottles_returned": r.bottles_returned,
            }
            for r in ol.empty_returns.select_related("container_type").all()
        ],
    }


def _order_out(o, with_lines=False):
    data = {
        "id": o.pk,
        "reference": o.reference,
        "customer": {"id": o.customer_id, "name": o.customer.name},
        "status": o.status,
        "payment_status": o.payment_status,
        "payment_recorded_at": o.payment_recorded_at.isoformat(),
        "payment_recorded_by": (
            {"id": o.payment_recorded_by.pk, "username": o.payment_recorded_by.username}
            if o.payment_recorded_by else None
        ),
        "total_catalogue": str(o.total_catalogue),
        "total_discount": str(o.total_discount),
        "total_paid": str(o.total_paid),
        "notes": o.notes,
        "created_by": (
            {"id": o.created_by.pk, "username": o.created_by.username}
            if o.created_by else None
        ),
        "created_at": o.created_at.isoformat(),
    }
    if with_lines:
        data["lines"] = [_line_out(ol) for ol in o.lines.select_related("product").all()]
    return data


def _history_out(log):
    return {
        "id": log.pk,
        "action": log.action,
        "action_label": (
            AuditLog.Action(log.action).label
            if log.action in AuditLog.Action.values else log.action
        ),
        "actor": (
            {"id": log.actor.pk, "username": log.actor.username}
            if log.actor else None
        ),
        "actor_label": log.actor_label,
        "details": log.details,
        "created_at": log.created_at.isoformat(),
    }


# ---------- Sérialiseurs ----------

class OrderLineInputSerializer(serializers.Serializer):
    product = serializers.IntegerField()
    format = serializers.ChoiceField(choices=["PACK", "HALF", "UNIT"])
    quantity = serializers.IntegerField(min_value=1)
    applied_unit_price = serializers.DecimalField(max_digits=12, decimal_places=2)


class OrderCreateSerializer(serializers.Serializer):
    customer = serializers.IntegerField()
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    lines = OrderLineInputSerializer(many=True, allow_empty=False)


class CancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=255)


# ---------- Vues ----------

@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def orders_view(request):
    if request.method == "GET":
        _require(request, "orders.view")
        qs = Order.objects.select_related(
            "customer", "created_by", "payment_recorded_by",
        ).all()
        search = (request.query_params.get("search") or "").strip()
        if search:
            for word in search.split():
                qs = qs.filter(
                    Q(reference__icontains=word)
                    | Q(customer__name__icontains=word)
                    | Q(customer__phone__icontains=word)
                )
        customer_id = request.query_params.get("customer")
        if customer_id:
            qs = qs.filter(customer_id=customer_id)
        date_from = request.query_params.get("date_from")
        date_to = request.query_params.get("date_to")
        if date_from:
            qs = qs.filter(created_at__date__gte=date_from)
        if date_to:
            qs = qs.filter(created_at__date__lte=date_to)
        ordering = request.query_params.get("ordering") or "-created_at"
        if ordering not in _ORDERING_WHITELIST:
            ordering = "-created_at"
        qs = qs.order_by(ordering, "-id")
        count, page, page_size, rows = _paginate(request, qs)
        return Response({
            "count": count, "page": page, "page_size": page_size,
            "results": [_order_out(o) for o in rows],
        })

    _require(request, "orders.create")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = OrderCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        order = services.create_order(ser.validated_data, request.user)
    except services.OrderError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    return Response(_order_out(order, with_lines=True), status=201)


@api_view(["GET"])
def order_detail_view(request, order_id):
    _require(request, "orders.view")
    try:
        order = Order.objects.select_related(
            "customer", "created_by", "payment_recorded_by",
        ).get(pk=order_id)
    except Order.DoesNotExist:
        raise ApiError("not_found", 404)
    return Response(_order_out(order, with_lines=True))


@api_view(["GET"])
def order_history_view(request, order_id):
    _require(request, "orders.view")
    try:
        Order.objects.get(pk=order_id)
    except Order.DoesNotExist:
        raise ApiError("not_found", 404)
    qs = AuditLog.objects.filter(
        target_label=f"order:{order_id}",
        action__in=[AuditLog.Action.ORDER_CREATED],
    ).select_related("actor").order_by("-created_at", "-id")
    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [_history_out(log) for log in rows],
    })


@api_view(["GET"])
def orders_by_customer_view(request, customer_id):
    _require(request, "orders.view")
    qs = Order.objects.select_related(
        "customer", "created_by", "payment_recorded_by",
    ).filter(customer_id=customer_id)
    ordering = request.query_params.get("ordering") or "-created_at"
    if ordering not in _ORDERING_WHITELIST:
        ordering = "-created_at"
    qs = qs.order_by(ordering, "-id")
    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [_order_out(o) for o in rows],
    })


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def order_cancel_view(request, order_id):
    _require(request, "orders.cancel")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = CancelSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        order = services.cancel_order(order_id, ser.validated_data["reason"], request.user)
    except services.OrderError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    return Response(_order_out(order, with_lines=True), status=200)


@api_view(["GET"])
def order_pdf_view(request, order_id, doc_type):
    _require(request, "orders.view")
    if doc_type not in ("order", "invoice", "receipt"):
        raise ApiError("not_found", 404)
    try:
        order = Order.objects.select_related(
            "customer", "created_by", "payment_recorded_by",
        ).get(pk=order_id)
    except Order.DoesNotExist:
        raise ApiError("not_found", 404)
    return build_order_pdf(order, doc_type)
