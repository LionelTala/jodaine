"""Vues du module clients."""
from django.db.models import Q
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error, client_ip
from apps.accounts.models import AuditLog
from apps.accounts.registry import user_has_permission
from apps.customers import services
from apps.customers.models import Customer


# ---------- Helpers ----------

def _enforce_csrf(request):
    middleware = CsrfViewMiddleware(lambda r: None)
    return middleware.process_view(request, None, (), {}) is None


def _require(request, code):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, code):
        raise ApiError("permission_denied", 403)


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
    "name", "-name",
    "city", "-city",
    "created_at", "-created_at",
    "updated_at", "-updated_at",
}


def _customer_out(c):
    return {
        "id": c.pk,
        "name": c.name,
        "customer_type": c.customer_type,
        "customer_type_label": Customer.CustomerType(c.customer_type).label,
        "contact_name": c.contact_name,
        "phone": c.phone,
        "phone_secondary": c.phone_secondary,
        "city": c.city,
        "district": c.district,
        "address": c.address,
        "notes": c.notes,
        "is_active": c.is_active,
        "created_by": (
            {"id": c.created_by.pk, "username": c.created_by.username}
            if c.created_by else None
        ),
        "created_at": c.created_at.isoformat(),
        "updated_at": c.updated_at.isoformat(),
    }


def _history_out(log):
    return {
        "id": log.pk,
        "action": log.action,
        "action_label": AuditLog.Action(log.action).label if log.action in AuditLog.Action.values else log.action,
        "actor": (
            {"id": log.actor.pk, "username": log.actor.username}
            if log.actor else None
        ),
        "actor_label": log.actor_label,
        "details": log.details,
        "created_at": log.created_at.isoformat(),
    }


# ---------- Sérialiseurs ----------

class CustomerCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    customer_type = serializers.ChoiceField(
        choices=Customer.CustomerType.choices, required=False,
        default=Customer.CustomerType.AUTRE,
    )
    contact_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    phone = serializers.CharField(max_length=30)
    phone_secondary = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")
    city = serializers.CharField(max_length=100)
    district = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    address = serializers.CharField(required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class CustomerPatchSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200, required=False)
    customer_type = serializers.ChoiceField(
        choices=Customer.CustomerType.choices, required=False,
    )
    contact_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=30, required=False)
    phone_secondary = serializers.CharField(max_length=30, required=False, allow_blank=True)
    city = serializers.CharField(max_length=100, required=False)
    district = serializers.CharField(max_length=150, required=False, allow_blank=True)
    address = serializers.CharField(required=False, allow_blank=True)
    notes = serializers.CharField(required=False, allow_blank=True)
    is_active = serializers.BooleanField(required=False)


# ---------- Vues ----------

@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def customers_view(request):
    if request.method == "GET":
        _require(request, "customers.view")
        qs = Customer.objects.select_related("created_by").all()

        search = (request.query_params.get("search") or "").strip()
        if search:
            for word in search.split():
                qs = qs.filter(
                    Q(name__icontains=word)
                    | Q(phone__icontains=word)
                    | Q(contact_name__icontains=word)
                    | Q(city__icontains=word)
                    | Q(district__icontains=word)
                )

        customer_type = request.query_params.get("customer_type")
        if customer_type:
            qs = qs.filter(customer_type=customer_type)

        city = (request.query_params.get("city") or "").strip()
        if city:
            qs = qs.filter(city__icontains=city)

        is_active = request.query_params.get("is_active")
        if is_active in ("true", "True", "1"):
            qs = qs.filter(is_active=True)
        elif is_active in ("false", "False", "0"):
            qs = qs.filter(is_active=False)

        ordering = request.query_params.get("ordering") or "-created_at"
        if ordering not in _ORDERING_WHITELIST:
            ordering = "-created_at"
        qs = qs.order_by(ordering, "-id")

        count, page, page_size, rows = _paginate(request, qs)
        return Response({
            "count": count, "page": page, "page_size": page_size,
            "results": [_customer_out(c) for c in rows],
        })

    # POST
    _require(request, "customers.manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = CustomerCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        customer = services.create_customer(ser.validated_data, request.user)
    except services.CustomerError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit(
        AuditLog.Action.CUSTOMER_CREATED, request.user, request,
        f"customer:{customer.pk}",
        {"customer_id": customer.pk, "name": customer.name, "phone": customer.phone},
    )
    return Response(_customer_out(customer), status=201)


@api_view(["GET", "PATCH"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def customer_detail_view(request, customer_id):
    _require(request, "customers.view" if request.method == "GET" else "customers.manage")
    try:
        customer = Customer.objects.select_related("created_by").get(pk=customer_id)
    except Customer.DoesNotExist:
        raise ApiError("not_found", 404)

    if request.method == "GET":
        return Response(_customer_out(customer))

    # PATCH
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = CustomerPatchSerializer(data=request.data, partial=True)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)

    data = dict(ser.validated_data)
    new_active = data.pop("is_active", None)

    try:
        if data:
            customer = services.update_customer(customer, data, request.user)
            _audit(
                AuditLog.Action.CUSTOMER_UPDATED, request.user, request,
                f"customer:{customer.pk}",
                {"customer_id": customer.pk, "changed": list(data.keys())},
            )
        if new_active is not None and bool(new_active) != customer.is_active:
            customer = services.set_active(customer, new_active, request.user)
            action = (
                AuditLog.Action.CUSTOMER_ACTIVATED if customer.is_active
                else AuditLog.Action.CUSTOMER_DEACTIVATED
            )
            _audit(
                action, request.user, request,
                f"customer:{customer.pk}",
                {"customer_id": customer.pk, "is_active": customer.is_active},
            )
    except services.CustomerError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})

    return Response(_customer_out(customer))


@api_view(["GET"])
def customer_statistics_view(request, customer_id):
    _require(request, "customers.view")
    _require(request, "orders.view")
    try:
        customer = Customer.objects.get(pk=customer_id)
    except Customer.DoesNotExist:
        raise ApiError("not_found", 404)
    try:
        data = services.customer_statistics(
            customer,
            date_from=request.query_params.get("date_from"),
            date_to=request.query_params.get("date_to"),
        )
    except services.CustomerError as exc:
        return build_error(
            "validation_error", 400,
            errors={exc.field or "detail": [exc.message]},
        )
    return Response(data)


@api_view(["GET"])
def customer_orders_view(request, customer_id):
    _require(request, "customers.view")
    _require(request, "orders.view")
    try:
        customer = Customer.objects.get(pk=customer_id)
    except Customer.DoesNotExist:
        raise ApiError("not_found", 404)
    try:
        qs = services.customer_orders(
            customer,
            date_from=request.query_params.get("date_from"),
            date_to=request.query_params.get("date_to"),
            ordering=request.query_params.get("ordering") or "-created_at",
        )
    except services.CustomerError as exc:
        return build_error(
            "validation_error", 400,
            errors={exc.field or "detail": [exc.message]},
        )
    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [
            {
                "id": o.pk,
                "reference": o.reference,
                "created_at": o.created_at.isoformat(),
                "status": o.status,
                "payment_status": o.payment_status,
                "lines_count": o.lines_count,
                "total_paid": str(o.total_paid),
                "total_discount": str(o.total_discount),
                "detail_url": f"/api/v1/orders/{o.pk}/",
            }
            for o in rows
        ],
    })


@api_view(["GET"])
def customer_history_view(request, customer_id):
    _require(request, "customers.view")
    try:
        customer = Customer.objects.get(pk=customer_id)
    except Customer.DoesNotExist:
        raise ApiError("not_found", 404)

    qs = AuditLog.objects.filter(
        target_label=f"customer:{customer.pk}",
        action__in=[
            AuditLog.Action.CUSTOMER_CREATED,
            AuditLog.Action.CUSTOMER_UPDATED,
            AuditLog.Action.CUSTOMER_ACTIVATED,
            AuditLog.Action.CUSTOMER_DEACTIVATED,
        ],
    ).select_related("actor").order_by("-created_at", "-id")

    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [_history_out(log) for log in rows],
    })
