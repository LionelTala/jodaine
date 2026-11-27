"""Vues du stock."""
from django.db.models import Q
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error, client_ip
from apps.accounts.models import AuditLog
from apps.accounts.registry import user_has_permission
from apps.catalog.models import Brand, Category, Product
from apps.catalog.products import format_volume
from apps.stock import services
from apps.stock.models import StockLevel, StockMovement


def _enforce_csrf(request):
    middleware = CsrfViewMiddleware(lambda r: None)
    return middleware.process_view(request, None, (), {}) is None


def _require(request, code):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, code):
        raise ApiError("permission_denied", 403)


def _audit(action, actor, request, details):
    AuditLog.objects.create(
        action=action,
        actor=actor if actor and actor.is_authenticated else None,
        actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
        target=None, target_label="",
        ip_address=client_ip(request),
        user_agent=(request.META.get("HTTP_USER_AGENT", "") or "")[:255],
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


def _movement_out(mv):
    qty_abs = abs(mv.bottles_delta)
    return {
        "id": mv.pk,
        "created_at": mv.created_at.isoformat(),
        "kind": mv.kind,
        "kind_label": StockMovement.Kind(mv.kind).label,
        "product": {
            "id": mv.product_id,
            "reference": mv.product.reference,
            "name": mv.product.name,
            "pack_label": mv.product.pack_label,
        },
        "bottles_delta": mv.bottles_delta,
        "quantity": services.describe_stock(
            qty_abs, mv.units_per_pack, mv.product.packaging_type,
        ),
        "balance_after": {
            **services.describe_stock(
                mv.balance_after, mv.units_per_pack, mv.product.packaging_type,
            ),
        },
        "reason": mv.reason,
        "source_type": mv.source_type,
        "source_id": mv.source_id,
        "reverses": mv.reverses_id,
        "reversed_by": (
            mv.reversed_by.first().pk if mv.reversed_by.exists() else None
        ),
        "created_by": (
            {
                "id": mv.created_by.pk,
                "username": mv.created_by.username,
                "display_name": f"{mv.created_by.first_name} {mv.created_by.last_name}".strip()
                or mv.created_by.username,
            } if mv.created_by else None
        ),
    }


def _product_out(product):
    return {
        "id": product.pk,
        "reference": product.reference,
        "name": product.name,
        "brand_name": product.brand.name,
        "category_name": product.category.name,
        "packaging_type": product.packaging_type,
        "pack_label": product.pack_label,
        "units_per_pack": product.units_per_pack,
        "volume_label": format_volume(product.volume_cl),
        "is_active": product.is_active,
    }


def _level_out(product, level=None):
    if level is None:
        level = getattr(product, "stock_level", None)
    bottles = level.bottles if level else 0
    threshold = level.threshold_packs if level else None
    stock = services.describe_stock(bottles, product.units_per_pack, product.packaging_type)
    state, state_label = services.stock_state(bottles, threshold, product.units_per_pack)
    return {
        "product": _product_out(product),
        "stock": stock,
        "threshold_packs": threshold,
        "state": state,
        "state_label": state_label,
    }


# ---------- Sérialiseurs d'écriture ----------

class ThresholdSerializer(serializers.Serializer):
    threshold_packs = serializers.IntegerField(min_value=1, allow_null=True, required=False)


class ReceiptSerializer(serializers.Serializer):
    product = serializers.IntegerField()
    packs = serializers.IntegerField(min_value=1)
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class IssueSerializer(serializers.Serializer):
    product = serializers.IntegerField()
    kind = serializers.ChoiceField(choices=[
        "BREAKAGE", "DAMAGED", "LOSS", "OTHER_OUT",
    ])
    packs = serializers.IntegerField(min_value=0, required=False, default=0)
    bottles = serializers.IntegerField(min_value=0, required=False, default=0)
    reason = serializers.CharField()


class OpeningSerializer(serializers.Serializer):
    product = serializers.IntegerField()
    packs = serializers.IntegerField(min_value=0)
    bottles = serializers.IntegerField(min_value=0)


class AdjustmentSerializer(serializers.Serializer):
    product = serializers.IntegerField()
    direction = serializers.ChoiceField(choices=["IN", "OUT"])
    packs = serializers.IntegerField(min_value=0, required=False, default=0)
    bottles = serializers.IntegerField(min_value=0, required=False, default=0)
    reason = serializers.CharField()


class ReverseSerializer(serializers.Serializer):
    reason = serializers.CharField()


# ---------- Vues ----------

@api_view(["GET"])
def levels_view(request):
    _require(request, "stock.view")
    qs = Product.objects.select_related("brand", "category", "stock_level").all()

    search = request.query_params.get("search", "").strip()
    if search:
        for word in search.split():
            qs = qs.filter(
                Q(name__icontains=word)
                | Q(reference__icontains=word)
                | Q(brand__name__icontains=word)
            )
    for param, field in (("category", "category_id"), ("brand", "brand_id")):
        val = request.query_params.get(param)
        if val:
            try:
                qs = qs.filter(**{field: int(val)})
            except (TypeError, ValueError):
                pass
    is_active = request.query_params.get("is_active", "true")
    if is_active in ("true", "True", "1"):
        qs = qs.filter(is_active=True)
    elif is_active in ("false", "False", "0"):
        qs = qs.filter(is_active=False)

    qs = qs.order_by("name")
    count, page, page_size, rows = _paginate(request, qs)

    state_filter = request.query_params.get("state")
    results = [_level_out(p) for p in rows]
    if state_filter:
        results = [r for r in results if r["state"] == state_filter]

    return Response({
        "count": len(results) if state_filter else count,
        "page": page, "page_size": page_size, "results": results,
    })


@api_view(["GET"])
def level_detail_view(request, product_id):
    _require(request, "stock.view")
    try:
        product = Product.objects.select_related("brand", "category", "stock_level").get(pk=product_id)
    except Product.DoesNotExist:
        raise ApiError("not_found", 404)
    return Response(_level_out(product))


@api_view(["GET"])
def alerts_view(request):
    _require(request, "stock.view")
    qs = Product.objects.select_related("brand", "category", "stock_level").filter(is_active=True)
    rows = [_level_out(p) for p in qs]
    rows = [r for r in rows if r["state"] in ("RUPTURE", "CRITICAL", "LOW")]
    order = {"RUPTURE": 0, "CRITICAL": 1, "LOW": 2}
    rows.sort(key=lambda r: (order[r["state"]], r["product"]["name"]))
    count = len(rows)
    try:
        page = max(1, int(request.query_params.get("page", 1)))
    except (TypeError, ValueError):
        page = 1
    try:
        page_size = int(request.query_params.get("page_size", 20))
    except (TypeError, ValueError):
        page_size = 20
    page_size = min(max(1, page_size), 100)
    start = (page - 1) * page_size
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": rows[start:start + page_size],
    })


@api_view(["GET"])
def summary_view(request):
    _require(request, "stock.view")
    products = Product.objects.select_related("stock_level").filter(is_active=True)
    counts = {"NORMAL": 0, "LOW": 0, "CRITICAL": 0, "RUPTURE": 0, "NOT_CONFIGURED": 0}
    total = 0
    for p in products:
        total += 1
        level = getattr(p, "stock_level", None)
        bottles = level.bottles if level else 0
        threshold = level.threshold_packs if level else None
        state, _ = services.stock_state(bottles, threshold, p.units_per_pack)
        counts[state] = counts.get(state, 0) + 1
    return Response({"total_products": total, "counts": counts})


@api_view(["PUT"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def threshold_view(request, product_id):
    _require(request, "stock.thresholds")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        product = Product.objects.select_related("stock_level").get(pk=product_id)
    except Product.DoesNotExist:
        raise ApiError("not_found", 404)

    ser = ThresholdSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    new_threshold = ser.validated_data.get("threshold_packs", None)
    if "threshold_packs" in request.data and request.data.get("threshold_packs") == 0:
        return build_error("validation_error", 400,
                           errors={"threshold_packs": ["La valeur doit être supérieure ou égale à 1."]})

    level, _created = services.get_or_create_level(product)
    old = level.threshold_packs
    level.threshold_packs = new_threshold
    level.save(update_fields=["threshold_packs", "updated_at"])
    _audit("stock_threshold_changed", request.user, request, {
        "product_id": product.pk, "old": old, "new": new_threshold,
    })
    return Response(_level_out(product, level))


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def receipts_view(request):
    _require(request, "stock.receive")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = ReceiptSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        product = Product.objects.get(pk=ser.validated_data["product"])
    except Product.DoesNotExist:
        return build_error("validation_error", 400, errors={"product": ["Produit inconnu."]})
    try:
        mv = services.receive(
            product, ser.validated_data["packs"],
            ser.validated_data.get("reason", ""), request.user,
        )
    except services.StockError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit("stock_receipt", request.user, request, {
        "movement_id": mv.pk, "product_id": product.pk, "bottles_delta": mv.bottles_delta,
    })
    mv.refresh_from_db()
    return Response(_movement_out(mv), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def issues_view(request):
    _require(request, "stock.issue")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = IssueSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        product = Product.objects.get(pk=ser.validated_data["product"])
    except Product.DoesNotExist:
        return build_error("validation_error", 400, errors={"product": ["Produit inconnu."]})
    try:
        mv = services.issue(
            product, ser.validated_data["kind"],
            ser.validated_data.get("packs", 0), ser.validated_data.get("bottles", 0),
            ser.validated_data["reason"], request.user,
        )
    except services.StockError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit("stock_issue", request.user, request, {
        "movement_id": mv.pk, "product_id": product.pk, "bottles_delta": mv.bottles_delta,
    })
    mv.refresh_from_db()
    return Response(_movement_out(mv), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def opening_view(request):
    _require(request, "stock.adjust")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = OpeningSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        product = Product.objects.get(pk=ser.validated_data["product"])
    except Product.DoesNotExist:
        return build_error("validation_error", 400, errors={"product": ["Produit inconnu."]})
    try:
        mv = services.opening(
            product, ser.validated_data["packs"], ser.validated_data["bottles"],
            request.user,
        )
    except services.StockError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit("stock_opening", request.user, request, {"movement_id": mv.pk})
    mv.refresh_from_db()
    return Response(_movement_out(mv), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def adjustments_view(request):
    _require(request, "stock.adjust")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = AdjustmentSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        product = Product.objects.get(pk=ser.validated_data["product"])
    except Product.DoesNotExist:
        return build_error("validation_error", 400, errors={"product": ["Produit inconnu."]})
    try:
        mv = services.adjust(
            product, ser.validated_data["direction"],
            ser.validated_data.get("packs", 0), ser.validated_data.get("bottles", 0),
            ser.validated_data["reason"], request.user,
        )
    except services.StockError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit("stock_adjust", request.user, request, {"movement_id": mv.pk})
    mv.refresh_from_db()
    return Response(_movement_out(mv), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def reverse_view(request, movement_id):
    _require(request, "stock.adjust")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        movement = StockMovement.objects.get(pk=movement_id)
    except StockMovement.DoesNotExist:
        raise ApiError("not_found", 404)
    ser = ReverseSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        mv = services.reverse_movement(movement, ser.validated_data["reason"], request.user)
    except services.StockError as exc:
        return build_error("validation_error", 400, errors={exc.field or "detail": [exc.message]})
    _audit("stock_reverse", request.user, request, {"movement_id": mv.pk, "reverses": movement.pk})
    mv.refresh_from_db()
    return Response(_movement_out(mv), status=201)


@api_view(["GET", "PATCH", "DELETE"])
def movements_view(request):
    _require(request, "stock.history")
    if request.method in ("PATCH", "DELETE"):
        raise ApiError("method_not_allowed", 405)

    qs = StockMovement.objects.select_related(
        "product__brand", "product__category", "created_by",
    ).all()

    for param, field in (("product", "product_id"), ("kind", "kind")):
        val = request.query_params.get(param)
        if val:
            qs = qs.filter(**{field: val})
    df = request.query_params.get("date_from")
    dt = request.query_params.get("date_to")
    if df:
        qs = qs.filter(created_at__date__gte=df)
    if dt:
        qs = qs.filter(created_at__date__lte=dt)
    user_id = request.query_params.get("user")
    if user_id:
        try:
            qs = qs.filter(created_by_id=int(user_id))
        except (TypeError, ValueError):
            pass

    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [_movement_out(mv) for mv in rows],
    })
