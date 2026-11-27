"""Vues du module banque."""
from decimal import Decimal

from django.db.models import Q, Sum
from django.http import FileResponse
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error, client_ip
from apps.accounts.models import AuditLog
from apps.accounts.registry import user_has_permission
from apps.banking import services
from apps.banking.models import BankAccount, BankTransaction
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


def _account_out(a):
    return {
        "id": a.pk,
        "bank_name": a.bank_name,
        "account_holder": a.account_holder,
        "account_number": a.account_number,
        "extra_info": a.extra_info,
        "is_active": a.is_active,
        "created_at": a.created_at.isoformat(),
        "updated_at": a.updated_at.isoformat(),
    }


def _transaction_out(t):
    return {
        "id": t.pk,
        "reference": t.reference,
        "direction": t.direction,
        "direction_label": t.get_direction_display(),
        "amount": str(t.amount),
        "description": t.description,
        "external_reference": t.external_reference,
        "reverses": t.reverses_id,
        "reversed_by": t.reversed_by.first().pk if t.reversed_by.exists() else None,
        "is_cancelled": t.is_cancelled,
        "is_counter_operation": t.is_counter_operation,
        "cancel_reason": t.cancel_reason,
        "has_attachment": bool(t.attachment),
        "created_by": (
            {"id": t.created_by.pk, "username": t.created_by.username}
            if t.created_by else None
        ),
        "created_at": t.created_at.isoformat(),
    }


# ---------- Sérialiseurs ----------

class AccountPatchSerializer(serializers.Serializer):
    bank_name = serializers.CharField(max_length=150, required=False)
    account_holder = serializers.CharField(max_length=200, required=False)
    account_number = serializers.CharField(max_length=100, required=False)
    extra_info = serializers.CharField(required=False, allow_blank=True)
    is_active = serializers.BooleanField(required=False)


class TransactionCreateSerializer(serializers.Serializer):
    amount = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0.01"),
    )
    description = serializers.CharField(required=False, allow_blank=True, default="")
    external_reference = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=100,
    )


class CancelSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=255)


# ---------- Vues ----------

@api_view(["GET", "PATCH"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def account_view(request):
    if request.method == "GET":
        _require(request, "banking.view")
        return Response(_account_out(BankAccount.get_solo()))

    _require(request, "banking.manage_account")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = AccountPatchSerializer(data=request.data, partial=True)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        account = services.update_account(ser.validated_data, request.user)
    except services.BankError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit(
        AuditLog.Action.BANK_ACCOUNT_UPDATED, request.user, request,
        f"bank_account:{account.pk}",
        {"changed": list(ser.validated_data.keys())},
    )
    return Response(_account_out(account))


@api_view(["GET"])
def transactions_view(request):
    _require(request, "banking.view")
    qs = BankTransaction.objects.select_related("created_by").all()

    direction = request.query_params.get("direction")
    if direction in ("DEPOSIT", "WITHDRAWAL"):
        qs = qs.filter(direction=direction)
    created_by = request.query_params.get("created_by")
    if created_by:
        qs = qs.filter(created_by_id=created_by)
    date_from = request.query_params.get("date_from")
    date_to = request.query_params.get("date_to")
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)
    cancelled = request.query_params.get("cancelled")
    if cancelled in ("true", "True", "1"):
        qs = qs.filter(reversed_by__isnull=False).distinct()
    elif cancelled in ("false", "False", "0"):
        qs = qs.filter(reversed_by__isnull=True)
    search = (request.query_params.get("search") or "").strip()
    if search:
        for word in search.split():
            qs = qs.filter(
                Q(reference__icontains=word)
                | Q(description__icontains=word)
                | Q(external_reference__icontains=word)
            )
    ordering = request.query_params.get("ordering") or "-created_at"
    if ordering not in _ORDERING_WHITELIST:
        ordering = "-created_at"
    qs = qs.order_by(ordering, "-id")

    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [_transaction_out(t) for t in rows],
    })


@api_view(["GET"])
def transaction_detail_view(request, transaction_id):
    _require(request, "banking.view")
    try:
        t = BankTransaction.objects.select_related("created_by").get(pk=transaction_id)
    except BankTransaction.DoesNotExist:
        raise ApiError("not_found", 404)
    return Response(_transaction_out(t))


@api_view(["GET"])
def attachment_view(request, transaction_id):
    _require(request, "banking.view")
    try:
        t = BankTransaction.objects.get(pk=transaction_id)
    except BankTransaction.DoesNotExist:
        raise ApiError("not_found", 404)
    if not t.attachment:
        raise ApiError("not_found", 404)
    return FileResponse(
        t.attachment.open("rb"),
        as_attachment=True,
        filename=t.attachment.name.split("/")[-1],
    )


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def deposit_create_view(request):
    _require(request, "banking.create")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = TransactionCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    attachment = request.FILES.get("attachment")
    if attachment:
        try:
            validate_attachment(attachment)
        except Exception as exc:
            return build_error("validation_error", 400, errors={"attachment": [str(exc)]})
    try:
        t = services.create_deposit(
            amount=ser.validated_data["amount"],
            description=ser.validated_data.get("description", ""),
            external_reference=ser.validated_data.get("external_reference", ""),
            attachment=attachment,
            actor=request.user,
        )
    except services.BankError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit(
        AuditLog.Action.BANK_DEPOSIT_CREATED, request.user, request,
        f"bank:{t.pk}",
        {"transaction_id": t.pk, "reference": t.reference, "amount": str(t.amount)},
    )
    return Response(_transaction_out(t), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def withdrawal_create_view(request):
    _require(request, "banking.create")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = TransactionCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    attachment = request.FILES.get("attachment")
    if attachment:
        try:
            validate_attachment(attachment)
        except Exception as exc:
            return build_error("validation_error", 400, errors={"attachment": [str(exc)]})
    try:
        t = services.create_withdrawal(
            amount=ser.validated_data["amount"],
            description=ser.validated_data.get("description", ""),
            external_reference=ser.validated_data.get("external_reference", ""),
            attachment=attachment,
            actor=request.user,
        )
    except services.BankError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit(
        AuditLog.Action.BANK_WITHDRAWAL_CREATED, request.user, request,
        f"bank:{t.pk}",
        {"transaction_id": t.pk, "reference": t.reference, "amount": str(t.amount)},
    )
    return Response(_transaction_out(t), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def transaction_cancel_view(request, transaction_id):
    _require(request, "banking.cancel")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        t = BankTransaction.objects.get(pk=transaction_id)
    except BankTransaction.DoesNotExist:
        raise ApiError("not_found", 404)
    ser = CancelSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    attachment = request.FILES.get("attachment")
    if attachment:
        try:
            validate_attachment(attachment)
        except Exception as exc:
            return build_error("validation_error", 400, errors={"attachment": [str(exc)]})
    try:
        counter = services.cancel_transaction(
            t, ser.validated_data["reason"], attachment, request.user,
        )
    except services.BankError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit(
        AuditLog.Action.BANK_TRANSACTION_CANCELLED, request.user, request,
        f"bank:{t.pk}",
        {"original_id": t.pk, "reason": counter.cancel_reason},
    )
    _audit(
        AuditLog.Action.BANK_COUNTER_OPERATION, request.user, request,
        f"bank:{counter.pk}",
        {"counter_id": counter.pk, "original_id": t.pk},
    )
    return Response(_transaction_out(counter), status=201)


@api_view(["GET"])
def report_pdf_view(request):
    from django.db.models import Sum
    from django.utils import timezone as tz
    from apps.banking.pdf import build_bank_report_pdf

    _require(request, "banking.view")
    qs = BankTransaction.objects.select_related(
        "created_by", "reverses",
    ).all()

    direction = request.query_params.get("direction")
    if direction in ("DEPOSIT", "WITHDRAWAL"):
        qs = qs.filter(direction=direction)
    created_by = request.query_params.get("created_by")
    if created_by:
        qs = qs.filter(created_by_id=created_by)
    date_from = request.query_params.get("date_from")
    date_to = request.query_params.get("date_to")
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)
    cancelled = request.query_params.get("cancelled")
    if cancelled in ("true", "True", "1"):
        qs = qs.filter(reversed_by__isnull=False).distinct()
    elif cancelled in ("false", "False", "0"):
        qs = qs.filter(reversed_by__isnull=True)
    search = (request.query_params.get("search") or "").strip()
    if search:
        from django.db.models import Q as _Q
        for word in search.split():
            qs = qs.filter(
                _Q(reference__icontains=word)
                | _Q(description__icontains=word)
                | _Q(external_reference__icontains=word)
            )

    qs = qs.order_by("-created_at", "-id")
    transactions = list(qs)

    total_dep = sum(
        (t.amount for t in transactions if t.direction == "DEPOSIT"),
        Decimal("0"),
    )
    total_wit = sum(
        (t.amount for t in transactions if t.direction == "WITHDRAWAL"),
        Decimal("0"),
    )

    # Solde d'ouverture : basé sur l'historique antérieur à date_from
    opening = Decimal("0")
    if date_from:
        opening_qs = BankTransaction.objects.filter(created_at__date__lt=date_from)
        dep_before = opening_qs.filter(direction="DEPOSIT").aggregate(
            s=Sum("amount"),
        )["s"] or Decimal("0")
        wit_before = opening_qs.filter(direction="WITHDRAWAL").aggregate(
            s=Sum("amount"),
        )["s"] or Decimal("0")
        opening = dep_before - wit_before

    closing = opening + total_dep - total_wit

    filters = []
    if direction:
        filters.append(("Direction", "Dépôts" if direction == "DEPOSIT" else "Retraits"))
    if created_by:
        filters.append(("Utilisateur", str(created_by)))
    if date_from:
        filters.append(("Du", date_from))
    if date_to:
        filters.append(("Au", date_to))
    if cancelled in ("true", "True", "1"):
        filters.append(("Statut", "Annulées uniquement"))
    elif cancelled in ("false", "False", "0"):
        filters.append(("Statut", "Non annulées uniquement"))
    if search:
        filters.append(("Recherche", search))

    return build_bank_report_pdf(
        transactions, opening, total_dep, total_wit, closing,
        len(transactions), filters, BankAccount.get_solo(),
        request.user.username,
        tz.now().strftime("%d/%m/%Y à %H:%M"),
    )


@api_view(["GET"])
def summary_view(request):
    _require(request, "banking.view")
    deposits = BankTransaction.objects.filter(direction="DEPOSIT").aggregate(
        s=Sum("amount"),
    )["s"] or Decimal("0")
    withdrawals = BankTransaction.objects.filter(direction="WITHDRAWAL").aggregate(
        s=Sum("amount"),
    )["s"] or Decimal("0")
    count_dep = BankTransaction.objects.filter(direction="DEPOSIT").count()
    count_wit = BankTransaction.objects.filter(direction="WITHDRAWAL").count()
    return Response({
        "total_deposits": str(deposits),
        "total_withdrawals": str(withdrawals),
        "balance": str(deposits - withdrawals),
        "count_deposits": count_dep,
        "count_withdrawals": count_wit,
    })
