"""Vues des inventaires physiques."""
from django.db import transaction
from django.db.models import Q
from django.middleware.csrf import CsrfViewMiddleware
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error, client_ip
from apps.accounts.models import AuditLog
from apps.accounts.registry import user_has_permission
from apps.catalog.models import Category
from apps.catalog.products import Product
from apps.stock import services
from apps.stock.inventories import Inventory, InventoryLine
from apps.stock.models import StockMovement


def _enforce_csrf(request):
    middleware = CsrfViewMiddleware(lambda r: None)
    return middleware.process_view(request, None, (), {}) is None


def _require_any(request, codes):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    for code in codes:
        if user_has_permission(request.user, code):
            return
    raise ApiError("permission_denied", 403)


def _require(request, code):
    _require_any(request, [code])


def _audit(action, actor, request, details):
    ip = client_ip(request) if request is not None else None
    ua = (request.META.get("HTTP_USER_AGENT", "") if request is not None else "")[:255]
    AuditLog.objects.create(
        action=action,
        actor=actor if actor and actor.is_authenticated else None,
        actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
        target=None, target_label="",
        ip_address=ip,
        user_agent=ua,
        details=details,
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


def _user_out(u):
    if u is None:
        return None
    return {
        "id": u.pk, "username": u.username,
        "display_name": f"{u.first_name} {u.last_name}".strip() or u.username,
    }


def _inventory_summary(inv):
    lines = list(inv.lines.all())
    surplus = sum(max(line.variance_bottles or 0, 0) for line in lines if not line.excluded)
    shortage = sum(max(-(line.variance_bottles or 0), 0) for line in lines if not line.excluded)
    return {
        "lines_total": len(lines),
        "lines_excluded": sum(1 for line in lines if line.excluded),
        "lines_counted": sum(1 for line in lines if line.is_counted),
        "lines_with_variance": sum(
            1 for line in lines if not line.excluded and line.is_counted and (line.variance_bottles or 0) != 0
        ),
        "surplus_bottles": surplus,
        "shortage_bottles": shortage,
    }


def _inventory_out(inv):
    return {
        "id": inv.pk,
        "reference": inv.reference,
        "status": inv.status,
        "status_label": Inventory.Status(inv.status).label,
        "category": {"id": inv.category.pk, "name": inv.category.name} if inv.category else None,
        "note": inv.note,
        "created_by": _user_out(inv.created_by),
        "created_at": inv.created_at.isoformat(),
        "submitted_by": _user_out(inv.submitted_by),
        "submitted_at": inv.submitted_at.isoformat() if inv.submitted_at else None,
        "validated_by": _user_out(inv.validated_by),
        "validated_at": inv.validated_at.isoformat() if inv.validated_at else None,
        "cancelled_by": _user_out(inv.cancelled_by),
        "cancelled_at": inv.cancelled_at.isoformat() if inv.cancelled_at else None,
        "cancel_reason": inv.cancel_reason,
        "summary": _inventory_summary(inv),
    }


def _variance_label(variance_bottles, units_per_pack, packaging_type):
    if variance_bottles is None:
        return None
    if variance_bottles == 0:
        return {"bottles": 0, "direction": "NONE", "label": "Aucun écart"}
    direction = "SURPLUS" if variance_bottles > 0 else "SHORTAGE"
    qty = abs(variance_bottles)
    desc = services.describe_stock(qty, units_per_pack, packaging_type)
    suffix = "en plus" if direction == "SURPLUS" else "en moins"
    return {"bottles": variance_bottles, "direction": direction, "label": f"{desc['label']} {suffix}"}


def _line_out(line):
    product = line.product
    theoretical = None
    if line.theoretical_bottles is not None:
        theoretical = services.describe_stock(
            line.theoretical_bottles, line.units_per_pack, product.packaging_type,
        )
    counted = None
    if line.counted_total_bottles is not None:
        counted = services.describe_stock(
            line.counted_total_bottles, line.units_per_pack, product.packaging_type,
        )
    variance = _variance_label(
        line.variance_bottles if line.is_counted else None,
        line.units_per_pack, product.packaging_type,
    )
    return {
        "id": line.pk,
        "product": {
            "id": product.pk, "reference": product.reference, "name": product.name,
            "brand_name": product.brand.name,
            "pack_label": product.pack_label,
            "packaging_type": product.packaging_type,
            "units_per_pack": product.units_per_pack,
        },
        "excluded": line.excluded,
        "counted": line.is_counted,
        "theoretical": theoretical,
        "counted_stock": counted,
        "variance": variance,
        "justification": line.justification,
        "counted_by": _user_out(line.counted_by),
        "counted_at": line.counted_at.isoformat() if line.counted_at else None,
        "adjustment_movement": line.adjustment_movement_id,
    }


class InventoryCreateSerializer(serializers.Serializer):
    category = serializers.IntegerField(required=False, allow_null=True)
    note = serializers.CharField(required=False, allow_blank=True, default="")


class CountSerializer(serializers.Serializer):
    packs = serializers.IntegerField(min_value=0, required=False, default=0)
    bottles = serializers.IntegerField(min_value=0, required=False, default=0)
    justification = serializers.CharField(required=False, allow_blank=True, default="")


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField()


def _next_reference():
    with transaction.atomic():
        last = Inventory.objects.select_for_update().order_by("-id").first()
        num = 1
        if last and last.reference.startswith("INV-"):
            try:
                num = int(last.reference.split("-", 1)[1]) + 1
            except (IndexError, ValueError):
                num = (last.pk or 0) + 1
        return f"INV-{num:04d}"


def _create_inventory(category, note, user, request=None):
    products_qs = Product.objects.filter(is_active=True)
    if category is not None:
        products_qs = products_qs.filter(category=category)
    products = list(products_qs)
    if not products:
        raise services.StockError("Aucun produit actif dans le périmètre sélectionné.")

    product_ids = [p.pk for p in products]
    conflicts = InventoryLine.objects.filter(
        product_id__in=product_ids,
        inventory__status__in=[
            Inventory.Status.DRAFT, Inventory.Status.IN_PROGRESS, Inventory.Status.TO_VALIDATE,
        ],
    ).select_related("inventory", "product")
    conflict_refs = sorted({line.inventory.reference for line in conflicts})
    if conflict_refs:
        raise services.StockError(
            "Certains produits sont déjà dans un inventaire ouvert : " + ", ".join(conflict_refs)
        )

    with transaction.atomic():
        inv = Inventory.objects.create(
            reference=_next_reference(),
            category=category, note=note or "",
            created_by=user if user and user.is_authenticated else None,
        )
        for p in products:
            InventoryLine.objects.create(
                inventory=inv, product=p, units_per_pack=p.units_per_pack,
            )
        _audit("inventory_created", user, request, {
            "inventory_id": inv.pk, "reference": inv.reference,
            "lines": len(products),
        })
    return inv


def _count_line(line, packs, bottles, justification, user):
    if line.inventory.status != Inventory.Status.IN_PROGRESS:
        raise services.StockError("Le comptage n'est possible qu'en cours d'inventaire.")
    if line.excluded:
        raise services.StockError("Cette ligne est exclue de l'inventaire.")
    if bottles >= line.units_per_pack:
        raise services.StockError(
            "Les bouteilles restantes doivent être inférieures au nombre de bouteilles par conditionnement."
        )
    total = packs * line.units_per_pack + bottles
    level, _created = services.get_or_create_level(line.product)
    theoretical = level.bottles
    with transaction.atomic():
        line.theoretical_bottles = theoretical
        line.counted_packs = packs
        line.counted_loose_bottles = bottles
        line.counted_total_bottles = total
        line.variance_bottles = total - theoretical
        line.justification = justification or ""
        line.counted_by = user if user and user.is_authenticated else None
        line.counted_at = timezone.now()
        line.save()
    return line


def _submit(inv, user, request=None):
    if inv.status != Inventory.Status.IN_PROGRESS:
        raise services.StockError("Seul un inventaire en cours peut être soumis.")
    non_excluded = [line for line in inv.lines.all() if not line.excluded]
    if not non_excluded:
        raise services.StockError("Aucune ligne non exclue à soumettre.")
    uncounted = [line.product.reference for line in non_excluded if not line.is_counted]
    if uncounted:
        raise services.StockError(
            "Lignes non comptées : " + ", ".join(uncounted)
        )
    missing_justif = [
        line.product.reference for line in non_excluded
        if (line.variance_bottles or 0) != 0 and len((line.justification or "").strip()) < 3
    ]
    if missing_justif:
        raise services.StockError(
            "Justification obligatoire pour un écart : " + ", ".join(missing_justif)
        )
    with transaction.atomic():
        inv.status = Inventory.Status.TO_VALIDATE
        inv.submitted_by = user if user and user.is_authenticated else None
        inv.submitted_at = timezone.now()
        inv.save(update_fields=["status", "submitted_by", "submitted_at", "updated_at"])
        _audit("inventory_submitted", user, request, {
            "inventory_id": inv.pk, "reference": inv.reference,
        })
    return inv


def _validate(inv, user, request=None):
    if inv.status == Inventory.Status.VALIDATED:
        raise services.StockError("Cet inventaire est déjà validé.")
    if inv.status != Inventory.Status.TO_VALIDATE:
        raise services.StockError("Seul un inventaire à valider peut être validé.")

    non_excluded = [line for line in inv.lines.all() if not line.excluded]
    lines_with_variance = [
        line for line in non_excluded if (line.variance_bottles or 0) != 0
    ]
    lines_with_variance.sort(key=lambda line: line.product_id)

    try:
        with transaction.atomic():
            would_negative = []
            for line in lines_with_variance:
                level, _created = services.get_or_create_level(line.product)
                new_balance = level.bottles + line.variance_bottles
                if new_balance < 0:
                    would_negative.append(line.product.reference)
            if would_negative:
                raise services.StockError(
                    "Validation impossible, stock négatif pour : " + ", ".join(would_negative)
                )
            for line in lines_with_variance:
                reason = f"Inventaire {inv.reference} : {line.justification}"
                kind = (
                    StockMovement.Kind.ADJUSTMENT_IN
                    if line.variance_bottles > 0 else StockMovement.Kind.ADJUSTMENT_OUT
                )
                mv = services._record_movement(
                    line.product, kind, line.variance_bottles, reason, user,
                    source_type="inventory", source_id=str(inv.pk),
                )
                line.adjustment_movement = mv
                line.save(update_fields=["adjustment_movement"])
            inv.status = Inventory.Status.VALIDATED
            inv.validated_by = user if user and user.is_authenticated else None
            inv.validated_at = timezone.now()
            inv.save(update_fields=["status", "validated_by", "validated_at", "updated_at"])
            _audit("inventory_validated", user, request, {
                "inventory_id": inv.pk, "reference": inv.reference,
                "lines_with_variance": len(lines_with_variance),
            })
    except services.StockError:
        raise
    return inv


@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def inventories_view(request):
    _require(request, "stock.inventory_start")
    if request.method == "GET":
        qs = Inventory.objects.select_related("category", "created_by").all()
        status = request.query_params.get("status")
        if status:
            qs = qs.filter(status=status)
        count, page, page_size, rows = _paginate(request, qs)
        return Response({
            "count": count, "page": page, "page_size": page_size,
            "results": [_inventory_out(inv) for inv in rows],
        })

    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = InventoryCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    category_id = ser.validated_data.get("category")
    category = None
    if category_id:
        try:
            category = Category.objects.get(pk=category_id)
        except Category.DoesNotExist:
            return build_error("validation_error", 400, errors={"category": ["Catégorie inconnue."]})
    try:
        inv = _create_inventory(category, ser.validated_data.get("note", ""), request.user, request)
    except services.StockError as exc:
        return build_error("validation_error", 400, errors={"detail": [exc.message]})
    return Response(_inventory_out(inv), status=201)


@api_view(["GET"])
def inventory_detail_view(request, inventory_id):
    _require_any(request, ["stock.inventory_start", "stock.inventory_validate", "stock.history"])
    try:
        inv = Inventory.objects.select_related("category", "created_by").get(pk=inventory_id)
    except Inventory.DoesNotExist:
        raise ApiError("not_found", 404)
    return Response(_inventory_out(inv))


@api_view(["GET"])
def inventory_lines_view(request, inventory_id):
    _require_any(request, ["stock.inventory_start", "stock.inventory_validate", "stock.history"])
    try:
        inv = Inventory.objects.get(pk=inventory_id)
    except Inventory.DoesNotExist:
        raise ApiError("not_found", 404)
    qs = inv.lines.select_related("product__brand", "product__category", "counted_by").all()
    search = request.query_params.get("search", "").strip()
    if search:
        for word in search.split():
            qs = qs.filter(
                Q(product__name__icontains=word)
                | Q(product__reference__icontains=word)
            )
    state = request.query_params.get("state")
    if state == "counted":
        qs = qs.filter(counted_at__isnull=False)
    elif state == "uncounted":
        qs = qs.filter(counted_at__isnull=True)
    elif state == "variance":
        qs = qs.exclude(variance_bottles=0).exclude(variance_bottles__isnull=True)
    elif state == "excluded":
        qs = qs.filter(excluded=True)
    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [_line_out(line) for line in rows],
    })


@api_view(["PUT"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def line_count_view(request, inventory_id, line_id):
    _require(request, "stock.inventory_start")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        inv = Inventory.objects.get(pk=inventory_id)
    except Inventory.DoesNotExist:
        raise ApiError("not_found", 404)
    try:
        line = InventoryLine.objects.select_related("product").get(pk=line_id, inventory=inv)
    except InventoryLine.DoesNotExist:
        raise ApiError("not_found", 404)
    ser = CountSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        line = _count_line(
            line, ser.validated_data.get("packs", 0), ser.validated_data.get("bottles", 0),
            ser.validated_data.get("justification", ""), request.user,
        )
    except services.StockError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    return Response(_line_out(line))


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def line_exclude_view(request, inventory_id, line_id):
    return _toggle_exclusion(request, inventory_id, line_id, exclude=True)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def line_include_view(request, inventory_id, line_id):
    return _toggle_exclusion(request, inventory_id, line_id, exclude=False)


def _toggle_exclusion(request, inventory_id, line_id, *, exclude):
    _require(request, "stock.inventory_start")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        inv = Inventory.objects.get(pk=inventory_id)
    except Inventory.DoesNotExist:
        raise ApiError("not_found", 404)
    if inv.status not in (Inventory.Status.DRAFT, Inventory.Status.IN_PROGRESS):
        raise ApiError("validation_error", 400, detail="Exclusion impossible dans cet état.")
    try:
        line = InventoryLine.objects.select_related("product").get(pk=line_id, inventory=inv)
    except InventoryLine.DoesNotExist:
        raise ApiError("not_found", 404)
    line.excluded = exclude
    line.save(update_fields=["excluded"])
    return Response(_line_out(line))


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def inventory_start_view(request, inventory_id):
    return _transition(request, inventory_id, "start")


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def inventory_submit_view(request, inventory_id):
    return _transition(request, inventory_id, "submit")


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def inventory_validate_view(request, inventory_id):
    return _transition(request, inventory_id, "validate")


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def inventory_reopen_view(request, inventory_id):
    return _transition(request, inventory_id, "reopen")


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def inventory_cancel_view(request, inventory_id):
    return _transition(request, inventory_id, "cancel")


def _transition(request, inventory_id, action):
    if action in ("validate", "reopen"):
        _require(request, "stock.inventory_validate")
    elif action == "cancel":
        _require_any(request, ["stock.inventory_start", "stock.inventory_validate"])
    else:
        _require(request, "stock.inventory_start")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        inv = Inventory.objects.get(pk=inventory_id)
    except Inventory.DoesNotExist:
        raise ApiError("not_found", 404)

    try:
        if action == "start":
            if inv.status != Inventory.Status.DRAFT:
                raise services.StockError("Seul un brouillon peut être démarré.")
            inv.status = Inventory.Status.IN_PROGRESS
            inv.save(update_fields=["status", "updated_at"])
            _audit("inventory_started", request.user, request, {"inventory_id": inv.pk})
        elif action == "submit":
            inv = _submit(inv, request.user, request)
        elif action == "validate":
            inv = _validate(inv, request.user, request)
        elif action == "reopen":
            ser = ReasonSerializer(data=request.data)
            if not ser.is_valid():
                return build_error("validation_error", 400, errors=ser.errors)
            if inv.status != Inventory.Status.TO_VALIDATE:
                raise services.StockError("Seul un inventaire à valider peut être renvoyé en comptage.")
            inv.status = Inventory.Status.IN_PROGRESS
            inv.submitted_by = None
            inv.submitted_at = None
            inv.save(update_fields=["status", "submitted_by", "submitted_at", "updated_at"])
            _audit("inventory_reopened", request.user, request, {
                "inventory_id": inv.pk, "reason": ser.validated_data["reason"],
            })
        elif action == "cancel":
            ser = ReasonSerializer(data=request.data)
            if not ser.is_valid():
                return build_error("validation_error", 400, errors=ser.errors)
            if inv.status == Inventory.Status.VALIDATED:
                raise services.StockError("Un inventaire validé ne peut pas être annulé.")
            inv.status = Inventory.Status.CANCELLED
            inv.cancelled_by = request.user if request.user.is_authenticated else None
            inv.cancelled_at = timezone.now()
            inv.cancel_reason = ser.validated_data["reason"]
            inv.save(update_fields=["status", "cancelled_by", "cancelled_at", "cancel_reason", "updated_at"])
            _audit("inventory_cancelled", request.user, request, {
                "inventory_id": inv.pk, "reason": ser.validated_data["reason"],
            })
    except services.StockError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    return Response(_inventory_out(inv))