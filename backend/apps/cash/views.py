"""Vues du module caisse."""
from decimal import Decimal

from django.db.models import Sum
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from django.http import FileResponse

from apps.accounts.auth import ApiError, build_error, client_ip
from apps.accounts.models import AuditLog
from apps.accounts.registry import user_has_permission
from apps.cash import services
from apps.cash.models import CashMovement
from apps.cash.validators import validate_attachment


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
    "created_at", "-created_at",
    "amount", "-amount",
    "reference", "-reference",
}


def _movement_out(m):
    return {
        "id": m.pk,
        "reference": m.reference,
        "direction": m.direction,
        "direction_label": m.get_direction_display(),
        "amount": str(m.amount),
        "payment_method": m.payment_method,
        "payment_method_label": m.get_payment_method_display(),
        "expense_category": m.expense_category,
        "expense_category_label": (
            m.get_expense_category_display() if m.expense_category else None
        ),
        "description": m.description,
        "origin": m.origin,
        "origin_label": m.get_origin_display(),
        "order": (
            {"id": m.order_id, "reference": m.order.reference}
            if m.order_id else None
        ),
        "reverses": m.reverses_id,
        "reversed_by": m.reversed_by.first().pk if m.reversed_by.exists() else None,
        "is_cancelled": m.is_cancelled,
        "is_counter_operation": m.is_counter_operation,
        "cancel_reason": m.cancel_reason,
        "has_attachment": bool(m.attachment),
        "created_by": (
            {"id": m.created_by.pk, "username": m.created_by.username}
            if m.created_by else None
        ),
        "created_at": m.created_at.isoformat(),
    }


# ---------- Sérialiseurs ----------

class EntryCreateSerializer(serializers.Serializer):
    amount = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(choices=CashMovement.PaymentMethod.choices)
    description = serializers.CharField(required=False, allow_blank=True, default="")


class ExpenseCreateSerializer(serializers.Serializer):
    amount = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0.01"),
    )
    payment_method = serializers.ChoiceField(choices=CashMovement.PaymentMethod.choices)
    expense_category = serializers.ChoiceField(choices=CashMovement.ExpenseCategory.choices)
    description = serializers.CharField(required=False, allow_blank=True, default="")


class CancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=255)


# ---------- Vues ----------

@api_view(["GET"])
def movements_view(request):
    _require(request, "cash.view")
    qs = CashMovement.objects.select_related("order", "created_by").all()

    direction = request.query_params.get("direction")
    if direction in ("IN", "OUT"):
        qs = qs.filter(direction=direction)

    payment_method = request.query_params.get("payment_method")
    if payment_method:
        qs = qs.filter(payment_method=payment_method)

    expense_category = request.query_params.get("expense_category")
    if expense_category:
        qs = qs.filter(expense_category=expense_category)

    origin = request.query_params.get("origin")
    if origin in ("ORDER", "MANUAL"):
        qs = qs.filter(origin=origin)

    created_by = request.query_params.get("created_by")
    if created_by:
        qs = qs.filter(created_by_id=created_by)

    date_from = request.query_params.get("date_from")
    date_to = request.query_params.get("date_to")
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)

    search = (request.query_params.get("search") or "").strip()
    if search:
        from django.db.models import Q
        for word in search.split():
            qs = qs.filter(
                Q(reference__icontains=word)
                | Q(description__icontains=word)
            )

    ordering = request.query_params.get("ordering") or "-created_at"
    if ordering not in _ORDERING_WHITELIST:
        ordering = "-created_at"
    qs = qs.order_by(ordering, "-id")

    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [_movement_out(m) for m in rows],
    })


@api_view(["GET"])
def movement_detail_view(request, movement_id):
    _require(request, "cash.view")
    try:
        m = CashMovement.objects.select_related("order", "created_by").get(pk=movement_id)
    except CashMovement.DoesNotExist:
        raise ApiError("not_found", 404)
    return Response(_movement_out(m))


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def entry_create_view(request):
    _require(request, "cash.manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = EntryCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    attachment = request.FILES.get("attachment")
    if attachment:
        try:
            validate_attachment(attachment)
        except Exception as exc:
            return build_error("validation_error", 400, errors={"attachment": [str(exc)]})
    try:
        m = services.create_entry(
            amount=ser.validated_data["amount"],
            payment_method=ser.validated_data["payment_method"],
            description=ser.validated_data.get("description", ""),
            actor=request.user,
            attachment=attachment,
        )
    except services.CashError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit(
        AuditLog.Action.CASH_ENTRY_CREATED, request.user, request,
        f"cash:{m.pk}",
        {"cash_id": m.pk, "reference": m.reference, "amount": str(m.amount)},
    )
    return Response(_movement_out(m), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def expense_create_view(request):
    _require(request, "cash.manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = ExpenseCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    attachment = request.FILES.get("attachment")
    if attachment:
        try:
            validate_attachment(attachment)
        except Exception as exc:
            return build_error("validation_error", 400, errors={"attachment": [str(exc)]})
    try:
        m = services.create_expense(
            amount=ser.validated_data["amount"],
            payment_method=ser.validated_data["payment_method"],
            expense_category=ser.validated_data["expense_category"],
            description=ser.validated_data.get("description", ""),
            actor=request.user,
            attachment=attachment,
        )
    except services.CashError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit(
        AuditLog.Action.CASH_EXPENSE_CREATED, request.user, request,
        f"cash:{m.pk}",
        {"cash_id": m.pk, "reference": m.reference, "amount": str(m.amount)},
    )
    return Response(_movement_out(m), status=201)


@api_view(["GET"])
def report_pdf_view(request):
    from django.db.models import Sum
    from django.utils import timezone as tz
    from apps.cash.pdf import build_cash_report_pdf

    _require(request, "cash.view")
    qs = CashMovement.objects.select_related("order", "created_by", "reverses").all()

    direction = request.query_params.get("direction")
    if direction in ("IN", "OUT"):
        qs = qs.filter(direction=direction)
    payment_method = request.query_params.get("payment_method")
    if payment_method:
        qs = qs.filter(payment_method=payment_method)
    expense_category = request.query_params.get("expense_category")
    if expense_category:
        qs = qs.filter(expense_category=expense_category)
    origin = request.query_params.get("origin")
    if origin in ("ORDER", "MANUAL"):
        qs = qs.filter(origin=origin)
    created_by = request.query_params.get("created_by")
    if created_by:
        qs = qs.filter(created_by_id=created_by)
    date_from = request.query_params.get("date_from")
    date_to = request.query_params.get("date_to")
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)
    search = (request.query_params.get("search") or "").strip()
    if search:
        from django.db.models import Q
        for word in search.split():
            qs = qs.filter(Q(reference__icontains=word) | Q(description__icontains=word))

    qs = qs.order_by("-created_at", "-id")
    movements = list(qs)

    total_in = sum((m.amount for m in movements if m.direction == "IN"), Decimal("0"))
    total_out = sum((m.amount for m in movements if m.direction == "OUT"), Decimal("0"))
    balance = total_in - total_out
    count_in = sum(1 for m in movements if m.direction == "IN")
    count_out = sum(1 for m in movements if m.direction == "OUT")

    filters = []
    if direction:
        filters.append(("Direction", "Entrées" if direction == "IN" else "Sorties"))
    if payment_method:
        filters.append(("Moyen de paiement", payment_method))
    if expense_category:
        filters.append(("Catégorie", expense_category))
    if origin:
        filters.append(("Origine", origin))
    if created_by:
        filters.append(("Utilisateur", str(created_by)))
    if date_from:
        filters.append(("Du", date_from))
    if date_to:
        filters.append(("Au", date_to))
    if search:
        filters.append(("Recherche", search))

    return build_cash_report_pdf(
        movements, total_in, total_out, balance, count_in, count_out,
        filters, request.user.username,
        tz.now().strftime("%d/%m/%Y à %H:%M"),
    )


@api_view(["GET"])
def summary_view(request):
    _require(request, "cash.view")
    total_in = CashMovement.objects.filter(direction="IN").aggregate(
        s=Sum("amount"),
    )["s"] or 0
    total_out = CashMovement.objects.filter(direction="OUT").aggregate(
        s=Sum("amount"),
    )["s"] or 0
    count_in = CashMovement.objects.filter(direction="IN").count()
    count_out = CashMovement.objects.filter(direction="OUT").count()
    return Response({
        "total_in": str(total_in),
        "total_out": str(total_out),
        "balance": str(total_in - total_out),
        "count_in": count_in,
        "count_out": count_out,
    })


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def movement_cancel_view(request, movement_id):
    _require(request, "cash.cancel")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        m = CashMovement.objects.get(pk=movement_id)
    except CashMovement.DoesNotExist:
        raise ApiError("not_found", 404)
    ser = CancelSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        counter = services.cancel_movement(
            m, ser.validated_data["reason"], request.user,
        )
    except services.CashError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit(
        AuditLog.Action.CASH_CANCELLED, request.user, request,
        f"cash:{m.pk}",
        {"original_id": m.pk, "reason": counter.cancel_reason},
    )
    _audit(
        AuditLog.Action.CASH_COUNTER_OPERATION, request.user, request,
        f"cash:{counter.pk}",
        {"counter_id": counter.pk, "original_id": m.pk},
    )
    return Response(_movement_out(counter), status=201)


@api_view(["GET"])
def attachment_view(request, movement_id):
    _require(request, "cash.view")
    try:
        m = CashMovement.objects.get(pk=movement_id)
    except CashMovement.DoesNotExist:
        raise ApiError("not_found", 404)
    if not m.attachment:
        raise ApiError("not_found", 404)
    return FileResponse(
        m.attachment.open("rb"),
        as_attachment=True,
        filename=m.attachment.name.split("/")[-1],
    )
