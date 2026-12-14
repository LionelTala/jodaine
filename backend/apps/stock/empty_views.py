"""Vues des emballages vides."""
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
from apps.catalog.products import Product
from apps.stock import empties_services
from apps.stock.empties import (
    ContainerType, EmptyCount, EmptyLevel, EmptyMovement, ProductContainer,
)


def _enforce_csrf(request):
    middleware = CsrfViewMiddleware(lambda r: None)
    return middleware.process_view(request, None, (), {}) is None


def _require(request, code):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, code):
        raise ApiError("permission_denied", 403)


def _audit(action, actor, request, details):
    ip = client_ip(request) if request is not None else None
    ua = (request.META.get("HTTP_USER_AGENT", "") if request is not None else "")[:255]
    AuditLog.objects.create(
        action=action,
        actor=actor if actor and actor.is_authenticated else None,
        actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
        target=None, target_label="",
        ip_address=ip, user_agent=ua, details=details,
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


def _container_out(c):
    return {"id": c.pk, "name": c.name, "is_active": c.is_active}


def _product_out(p):
    return {"id": p.pk, "reference": p.reference, "name": p.name}


def _movement_out(mv):
    return {
        "id": mv.pk,
        "created_at": mv.created_at.isoformat(),
        "kind": mv.kind,
        "kind_label": EmptyMovement.Kind(mv.kind).label,
        "container": {"id": mv.container_type_id, "name": mv.container_type.name},
        "product": _product_out(mv.product) if mv.product else None,
        "bottles_delta": mv.bottles_delta,
        "balance_after": mv.balance_after,
        "reason": mv.reason,
        "source_type": mv.source_type,
        "source_id": mv.source_id,
        "reverses": mv.reverses_id,
        "reversed_by": mv.reversed_by.first().pk if mv.reversed_by.exists() else None,
        "created_by": (
            {"id": mv.created_by.pk, "username": mv.created_by.username,
             "display_name": f"{mv.created_by.first_name} {mv.created_by.last_name}".strip()
             or mv.created_by.username}
            if mv.created_by else None
        ),
    }


def _count_out(cnt):
    if cnt.variance_bottles == 0:
        label = "Aucun écart"
    elif cnt.variance_bottles > 0:
        n = cnt.variance_bottles
        label = f"{n} bouteille{'s' if n > 1 else ''} en plus"
    else:
        n = abs(cnt.variance_bottles)
        label = f"{n} bouteille{'s' if n > 1 else ''} en moins"
    return {
        "id": cnt.pk,
        "container": {"id": cnt.container_type_id, "name": cnt.container_type.name},
        "theoretical_bottles": cnt.theoretical_bottles,
        "counted_bottles": cnt.counted_bottles,
        "variance_bottles": cnt.variance_bottles,
        "variance_label": label,
        "justification": cnt.justification,
        "movement": cnt.movement_id,
        "counted_by": (
            {"id": cnt.counted_by.pk, "username": cnt.counted_by.username}
            if cnt.counted_by else None
        ),
        "counted_at": cnt.counted_at.isoformat(),
    }


# ---------- Sérialiseurs ----------

class ContainerSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)


class ContainerPatchSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150, required=False)
    is_active = serializers.BooleanField(required=False)


class AssignSerializer(serializers.Serializer):
    products = serializers.ListField(child=serializers.IntegerField(), allow_empty=True)


class OpeningSerializer(serializers.Serializer):
    container = serializers.IntegerField()
    bottles = serializers.IntegerField(min_value=1)


class ReturnSupplierSerializer(serializers.Serializer):
    container = serializers.IntegerField()
    bottles = serializers.IntegerField(min_value=1)
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class BreakageSerializer(serializers.Serializer):
    container = serializers.IntegerField()
    bottles = serializers.IntegerField(min_value=1)
    reason = serializers.CharField()


class AdjustmentSerializer(serializers.Serializer):
    container = serializers.IntegerField()
    direction = serializers.ChoiceField(choices=["IN", "OUT"])
    bottles = serializers.IntegerField(min_value=1)
    reason = serializers.CharField()


class ReverseSerializer(serializers.Serializer):
    reason = serializers.CharField()


class CountSerializer(serializers.Serializer):
    container = serializers.IntegerField()
    counted_bottles = serializers.IntegerField(min_value=0)
    justification = serializers.CharField(required=False, allow_blank=True, default="")


# ---------- Vues ----------

@api_view(["GET"])
def levels_view(request):
    _require(request, "stock.empties_view")
    qs = ContainerType.objects.all().order_by("name")
    search = request.query_params.get("search", "").strip()
    if search:
        for word in search.split():
            qs = qs.filter(name__icontains=word)
    count, page, page_size, rows = _paginate(request, qs)
    results = []
    for c in rows:
        level = EmptyLevel.objects.filter(container_type=c).first()
        last = c.movements.order_by("-created_at").first()
        results.append({
            "container": _container_out(c),
            "products": [_product_out(pc.product) for pc in c.products.select_related("product").all()],
            "bottles": level.bottles if level else 0,
            "last_movement_at": last.created_at.isoformat() if last else None,
        })
    return Response({
        "count": count, "page": page, "page_size": page_size, "results": results,
    })


@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def containers_view(request):
    _require(request, "stock.empties_manage" if request.method == "POST" else "stock.empties_view")
    if request.method == "GET":
        qs = ContainerType.objects.all().order_by("name")
        return Response([_container_out(c) for c in qs])

    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = ContainerSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        c = empties_services.create_container(ser.validated_data["name"], request.user, request)
    except empties_services.EmptyError as exc:
        return build_error("validation_error", 400, errors={"name": [exc.message]})
    return Response(_container_out(c), status=201)


@api_view(["GET", "PATCH", "DELETE"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def container_detail_view(request, container_id):
    if request.method == "GET":
        _require(request, "stock.empties_view")
        try:
            c = ContainerType.objects.get(pk=container_id)
        except ContainerType.DoesNotExist:
            raise ApiError("not_found", 404)
        return Response(_container_out(c))

    if request.method == "PATCH":
        _require(request, "stock.empties_manage")
        if not _enforce_csrf(request):
            return build_error("csrf_failed", 403)
        try:
            c = ContainerType.objects.get(pk=container_id)
        except ContainerType.DoesNotExist:
            raise ApiError("not_found", 404)
        ser = ContainerPatchSerializer(data=request.data, partial=True)
        if not ser.is_valid():
            return build_error("validation_error", 400, errors=ser.errors)
        try:
            c = empties_services.update_container(c, ser.validated_data, request.user, request)
        except empties_services.EmptyError as exc:
            return build_error("validation_error", 400, errors={"detail": [exc.message]})
        return Response(_container_out(c))

    # DELETE
    _require(request, "stock.empties_manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        c = ContainerType.objects.get(pk=container_id)
    except ContainerType.DoesNotExist:
        raise ApiError("not_found", 404)

    from apps.stock.empties import EmptyCount, EmptyLevel, EmptyMovement, ProductContainer
    blocks = []
    if EmptyMovement.objects.filter(container_type=c).exists():
        blocks.append("des mouvements d''emballages")
    if EmptyCount.objects.filter(container_type=c).exists():
        blocks.append("des comptages d''emballages")
    if ProductContainer.objects.filter(container_type=c).exists():
        blocks.append("des produits liés")
    level = EmptyLevel.objects.filter(container_type=c).first()
    if level and level.bottles != 0:
        blocks.append(f"un solde de {level.bottles} bouteille(s) non nul")

    if blocks:
        return build_error(
            "conflict", 409,
            detail=(
                "Impossible de supprimer ce contenant : il est utilisé par "
                + ", ".join(blocks) + "."
            ),
        )

    c.delete()
    return Response(status=204)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def container_assign_view(request, container_id):
    _require(request, "stock.empties_manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        c = ContainerType.objects.get(pk=container_id)
    except ContainerType.DoesNotExist:
        raise ApiError("not_found", 404)
    ser = AssignSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        empties_services.assign(c, ser.validated_data["products"], request.user, request)
    except empties_services.EmptyError as exc:
        return build_error("validation_error", 400, errors={"products": [exc.message]})
    return Response({
        "id": c.pk, "name": c.name,
        "products": [_product_out(pc.product) for pc in c.products.select_related("product").all()],
    })


@api_view(["GET"])
def movements_view(request):
    _require(request, "stock.empties_view")
    qs = EmptyMovement.objects.select_related(
        "container_type", "product", "created_by",
    ).all()
    for param, field in (("container", "container_type_id"), ("kind", "kind")):
        val = request.query_params.get(param)
        if val:
            qs = qs.filter(**{field: val})
    df = request.query_params.get("date_from")
    dt = request.query_params.get("date_to")
    if df:
        qs = qs.filter(created_at__date__gte=df)
    if dt:
        qs = qs.filter(created_at__date__lte=dt)
    count, page, page_size, rows = _paginate(request, qs)
    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": [_movement_out(mv) for mv in rows],
    })


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def opening_view(request):
    _require(request, "stock.empties_manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = OpeningSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        c = ContainerType.objects.get(pk=ser.validated_data["container"])
    except ContainerType.DoesNotExist:
        return build_error("validation_error", 400, errors={"container": ["Type inconnu."]})
    try:
        mv = empties_services.opening(c, ser.validated_data["bottles"], request.user)
    except empties_services.EmptyError as exc:
        return build_error("validation_error", 400, errors={"detail": [exc.message]})
    return Response(_movement_out(mv), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def returns_to_supplier_view(request):
    _require(request, "stock.empties_manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = ReturnSupplierSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        c = ContainerType.objects.get(pk=ser.validated_data["container"])
    except ContainerType.DoesNotExist:
        return build_error("validation_error", 400, errors={"container": ["Type inconnu."]})
    try:
        mv = empties_services.returned_to_supplier(
            c, ser.validated_data["bottles"], ser.validated_data.get("reason", ""),
            request.user, request,
        )
    except empties_services.EmptyError as exc:
        return build_error("validation_error", 400, errors={"detail": [exc.message]})
    return Response(_movement_out(mv), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def breakage_view(request):
    _require(request, "stock.empties_manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = BreakageSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        c = ContainerType.objects.get(pk=ser.validated_data["container"])
    except ContainerType.DoesNotExist:
        return build_error("validation_error", 400, errors={"container": ["Type inconnu."]})
    try:
        mv = empties_services.breakage(
            c, ser.validated_data["bottles"], ser.validated_data["reason"],
            request.user, request,
        )
    except empties_services.EmptyError as exc:
        return build_error("validation_error", 400, errors={"detail": [exc.message]})
    return Response(_movement_out(mv), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def adjustments_view(request):
    _require(request, "stock.empties_manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = AdjustmentSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        c = ContainerType.objects.get(pk=ser.validated_data["container"])
    except ContainerType.DoesNotExist:
        return build_error("validation_error", 400, errors={"container": ["Type inconnu."]})
    try:
        mv = empties_services.adjust(
            c, ser.validated_data["direction"], ser.validated_data["bottles"],
            ser.validated_data["reason"], request.user, request,
        )
    except empties_services.EmptyError as exc:
        return build_error("validation_error", 400, errors={"detail": [exc.message]})
    return Response(_movement_out(mv), status=201)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def reverse_view(request, movement_id):
    _require(request, "stock.empties_manage")
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    try:
        mv = EmptyMovement.objects.get(pk=movement_id)
    except EmptyMovement.DoesNotExist:
        raise ApiError("not_found", 404)
    ser = ReverseSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        new_mv = empties_services.reverse_movement(mv, ser.validated_data["reason"], request.user, request)
    except empties_services.EmptyError as exc:
        return build_error("validation_error", 400, errors={"detail": [exc.message]})
    return Response(_movement_out(new_mv), status=201)


@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def counts_view(request):
    _require(request, "stock.empties_manage" if request.method == "POST" else "stock.empties_view")
    if request.method == "GET":
        qs = EmptyCount.objects.select_related("container_type", "counted_by").all()
        container = request.query_params.get("container")
        if container:
            qs = qs.filter(container_type_id=container)
        if request.query_params.get("with_variance") in ("true", "True", "1"):
            qs = qs.exclude(variance_bottles=0)
        count, page, page_size, rows = _paginate(request, qs)
        return Response({
            "count": count, "page": page, "page_size": page_size,
            "results": [_count_out(c) for c in rows],
        })

    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = CountSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    try:
        c = ContainerType.objects.get(pk=ser.validated_data["container"])
    except ContainerType.DoesNotExist:
        return build_error("validation_error", 400, errors={"container": ["Type inconnu."]})
    try:
        cnt = empties_services.record_count(
            c, ser.validated_data["counted_bottles"],
            ser.validated_data.get("justification", ""),
            request.user, request,
        )
    except empties_services.EmptyError as exc:
        return build_error("validation_error", 400, errors={"detail": [exc.message]})
    return Response(_count_out(cnt), status=201)


@api_view(["GET"])
def dashboard_view(request):
    """Dashboard des emballages vides : solde par marque avec estimation en casiers."""
    _require(request, "stock.empties_view")
    from apps.stock.empties import ContainerType, EmptyLevel, ProductContainer
    from apps.catalog.products import Product

    containers = ContainerType.objects.all().order_by("name")
    results = []

    for c in containers:
        level = EmptyLevel.objects.filter(container_type=c).first()
        bottles = level.bottles if level else 0

        # Produits liés à cette marque
        product_links = ProductContainer.objects.filter(
            container_type=c,
        ).select_related("product")
        products = []
        total_theoretical_packs = 0
        basis = "Aucun produit lié"
        max_packs = 0

        for link in product_links:
            p = link.product
            upp = p.units_per_pack or 1
            theoretical = bottles // upp if upp > 0 else 0
            products.append({
                "product_id": p.pk,
                "reference": p.reference,
                "name": p.name,
                "volume_cl": p.volume_cl,
                "units_per_pack": upp,
                "theoretical_packs": theoretical,
            })
            if theoretical > max_packs:
                max_packs = theoretical
                basis = f"{p.name} ({upp} bouteilles/casier)"

        results.append({
            "container_id": c.pk,
            "brand_name": c.name,
            "is_active": c.is_active,
            "total_empty_bottles": bottles,
            "estimated_packs": max_packs,
            "estimated_packs_basis": basis,
            "products": products,
        })

    return Response({"containers": results})


@api_view(["GET"])
def summary_view(request):
    _require(request, "stock.empties_view")
    from datetime import timedelta
    from django.db.models import Sum
    total = EmptyLevel.objects.aggregate(s=Sum("bottles"))["s"] or 0
    since = timezone.now() - timedelta(days=30)
    variance_count = EmptyCount.objects.exclude(variance_bottles=0).filter(
        counted_at__gte=since,
    ).count()
    return Response({
        "container_types": ContainerType.objects.count(),
        "total_bottles": total,
        "counts_with_variance_last_30_days": variance_count,
    })
