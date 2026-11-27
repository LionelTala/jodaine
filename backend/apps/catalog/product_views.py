"""Vues des produits et de l'historique tarifaire."""
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error, client_ip
from apps.accounts.models import AuditLog
from apps.accounts.registry import user_has_permission
from apps.catalog.models import Brand, Category, Subcategory
from apps.catalog.products import (
    Product, ProductPriceVersion, format_volume,
)


def _enforce_csrf(request):
    middleware = CsrfViewMiddleware(lambda r: None)
    return middleware.process_view(request, None, (), {}) is None


def _require_user(request):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)


def _require_view(request):
    if not user_has_permission(request.user, "products.view"):
        raise ApiError("permission_denied", 403)


def _can_manage(request):
    return user_has_permission(request.user, "products.manage")


def _audit(action, actor, request, details):
    AuditLog.objects.create(
        action=action,
        actor=actor if actor and actor.is_authenticated else None,
        actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
        target=None,
        target_label="",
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


def _brand_out(brand):
    return {"id": brand.pk, "name": brand.name, "is_active": brand.is_active}


def _category_out(cat):
    return {
        "id": cat.pk,
        "name": cat.name,
        "code": cat.code,
        "packaging_type": cat.packaging_type,
        "allow_mixed_packaging": cat.allow_mixed_packaging,
        "pack_label": cat.pack_label,
        "sells_half_pack": cat.sells_half_pack,
    }


def _subcategory_out(sub):
    return {
        "id": sub.pk, "name": sub.name, "reference_price": sub.reference_price,
        "packaging_type": sub.packaging_type,
        "pack_label": Subcategory._pack_label(sub.packaging_type),
    }


def _product_out(product, include_purchase):
    return {
        "id": product.pk,
        "reference": product.reference,
        "name": product.name,
        "brand": _brand_out(product.brand),
        "volume_cl": product.volume_cl,
        "volume_label": format_volume(product.volume_cl),
        "category": _category_out(product.category),
        "packaging_type": product.packaging_type,
        "pack_label": product.pack_label,
        "sells_half_pack": product.sells_half_pack,
        "empty_return_required": product.empty_return_required,
        "subcategory": _subcategory_out(product.subcategory),
        "units_per_pack": product.units_per_pack,
        "purchase_price_pack": product.purchase_price_pack if include_purchase else None,
        "sale_price_pack": product.sale_price_pack,
        "sale_price_half_pack": product.sale_price_half_pack,
        "sale_price_unit": product.sale_price_unit,
        "formats": product.formats,
        "is_active": product.is_active,
        "created_at": product.created_at.isoformat(),
        "updated_at": product.updated_at.isoformat(),
    }


class ProductCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    brand = serializers.IntegerField()
    volume_cl = serializers.IntegerField(min_value=1)
    category = serializers.IntegerField()
    packaging_type = serializers.ChoiceField(
        choices=Category.PackagingType.choices, required=False,
    )
    units_per_pack = serializers.IntegerField(min_value=2)
    empty_return_required = serializers.BooleanField(required=False)
    purchase_price_pack = serializers.IntegerField(min_value=1)
    sale_price_pack = serializers.IntegerField(min_value=1)
    sale_price_half_pack = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    sale_price_unit = serializers.IntegerField(min_value=1)
    is_active = serializers.BooleanField(required=False, default=True)
    change_note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")


class ProductUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200, required=False)
    brand = serializers.IntegerField(required=False)
    volume_cl = serializers.IntegerField(min_value=1, required=False)
    units_per_pack = serializers.IntegerField(min_value=2, required=False)
    empty_return_required = serializers.BooleanField(required=False)
    purchase_price_pack = serializers.IntegerField(min_value=1, required=False)
    sale_price_pack = serializers.IntegerField(min_value=1, required=False)
    sale_price_half_pack = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    sale_price_unit = serializers.IntegerField(min_value=1, required=False)
    is_active = serializers.BooleanField(required=False)
    change_note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    category = serializers.IntegerField(required=False)
    packaging_type = serializers.CharField(required=False)
    reference = serializers.CharField(required=False)


def _validate_business(data, packaging_type, existing=None):
    errors = {}
    is_crate = packaging_type == Category.PackagingType.CRATE
    half = data.get("sale_price_half_pack", existing.sale_price_half_pack if existing else None)
    units = data.get("units_per_pack", existing.units_per_pack if existing else None)

    if is_crate:
        if half is None:
            errors["sale_price_half_pack"] = ["Le prix du demi-casier est obligatoire pour un casier."]
        if units is not None and units % 2 != 0:
            errors["units_per_pack"] = ["Le nombre de bouteilles par casier doit être pair."]
    else:
        if half is not None:
            errors["sale_price_half_pack"] = ["Un carton ne peut pas avoir de prix de demi-casier."]
    return errors


def _resolve_packaging_type(request_data, category):
    """Renvoie (packaging_type, erreurs)."""
    requested = request_data.get("packaging_type") if hasattr(request_data, "get") else None
    if requested:
        if requested not in (Category.PackagingType.CRATE, Category.PackagingType.CARTON):
            return None, {"packaging_type": ["Type de conditionnement invalide."]}
        if requested != category.packaging_type and not category.allow_mixed_packaging:
            return None, {
                "packaging_type": [
                    "Cette catégorie n'autorise pas de conditionnement différent du sien."
                ]
            }
        return requested, None
    return category.packaging_type, None


@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def products_view(request):
    _require_user(request)
    _require_view(request)

    if request.method == "GET":
        qs = Product.objects.select_related("brand", "category", "subcategory").all()

        search = request.query_params.get("search", "").strip()
        if search:
            for word in search.split():
                qs = qs.filter(
                    Q(name__icontains=word)
                    | Q(reference__icontains=word)
                    | Q(brand__name__icontains=word)
                )
        for param, field in (
            ("category", "category_id"), ("subcategory", "subcategory_id"),
            ("brand", "brand_id"),
        ):
            val = request.query_params.get(param)
            if val:
                try:
                    qs = qs.filter(**{field: int(val)})
                except (TypeError, ValueError):
                    pass
        is_active = request.query_params.get("is_active")
        if is_active in ("true", "True", "1"):
            qs = qs.filter(is_active=True)
        elif is_active in ("false", "False", "0"):
            qs = qs.filter(is_active=False)

        ordering = request.query_params.get("ordering", "")
        allowed = {
            "name", "-name", "reference", "-reference",
            "sale_price_pack", "-sale_price_pack", "-created_at",
        }
        if ordering in allowed:
            qs = qs.order_by(ordering)
        else:
            qs = qs.order_by("category__name", "subcategory__reference_price", "name")

        count, page, page_size, rows = _paginate(request, qs)
        include_purchase = _can_manage(request)
        return Response({
            "count": count, "page": page, "page_size": page_size,
            "results": [_product_out(p, include_purchase) for p in rows],
        })

    if not _can_manage(request):
        raise ApiError("permission_denied", 403)
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    ser = ProductCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    data = ser.validated_data

    try:
        category = Category.objects.get(pk=data["category"])
    except Category.DoesNotExist:
        return build_error("validation_error", 400, errors={"category": ["Catégorie inconnue."]})
    try:
        brand = Brand.objects.get(pk=data["brand"])
    except Brand.DoesNotExist:
        return build_error("validation_error", 400, errors={"brand": ["Marque inconnue."]})

    if not category.is_active:
        return build_error("validation_error", 400, errors={"category": ["La catégorie est inactive."]})
    if not brand.is_active:
        return build_error("validation_error", 400, errors={"brand": ["La marque est inactive."]})

    packaging_type, pkg_errors = _resolve_packaging_type(data, category)
    if pkg_errors:
        return build_error("validation_error", 400, errors=pkg_errors)

    errors = _validate_business(data, packaging_type)
    if errors:
        return build_error("validation_error", 400, errors=errors)

    empty_return = data.get("empty_return_required")
    if empty_return is None:
        empty_return = packaging_type == Category.PackagingType.CRATE

    try:
        with transaction.atomic():
            product = Product(
                name=data["name"], brand=brand, volume_cl=data["volume_cl"],
                category=category, packaging_type=packaging_type,
                units_per_pack=data["units_per_pack"],
                empty_return_required=empty_return,
                purchase_price_pack=data["purchase_price_pack"],
                sale_price_pack=data["sale_price_pack"],
                sale_price_half_pack=data.get("sale_price_half_pack"),
                sale_price_unit=data["sale_price_unit"],
                is_active=data.get("is_active", True),
                created_by=request.user,
            )
            product.save()
            ProductPriceVersion.objects.create(
                product=product,
                purchase_price_pack=product.purchase_price_pack,
                sale_price_pack=product.sale_price_pack,
                sale_price_half_pack=product.sale_price_half_pack,
                sale_price_unit=product.sale_price_unit,
                units_per_pack=product.units_per_pack,
                subcategory=product.subcategory,
                changed_by=request.user,
                note=data.get("change_note", ""),
            )
            _audit("product_created", request.user, request,
                   {"id": product.pk, "reference": product.reference,
                    "packaging_type": product.packaging_type,
                    "empty_return_required": product.empty_return_required})
    except IntegrityError:
        return build_error("validation_error", 400,
                           errors={"__all__": ["Un produit avec cette signature existe déjà."]})
    return Response(_product_out(product, True), status=201)


@api_view(["GET", "PATCH", "DELETE"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def product_detail_view(request, product_id):
    _require_user(request)
    _require_view(request)

    try:
        product = Product.objects.select_related("brand", "category", "subcategory").get(pk=product_id)
    except Product.DoesNotExist:
        raise ApiError("not_found", 404)

    if request.method == "GET":
        return Response(_product_out(product, _can_manage(request)))

    if request.method == "DELETE":
        raise ApiError("method_not_allowed", 405)

    if not _can_manage(request):
        raise ApiError("permission_denied", 403)
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    ser = ProductUpdateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    data = ser.validated_data

    if "category" in data and data["category"] != product.category_id:
        return build_error("validation_error", 400,
                           errors={"category": ["Ce champ ne peut pas être modifié."]})
    if "reference" in data and data["reference"] != product.reference:
        return build_error("validation_error", 400,
                           errors={"reference": ["Ce champ ne peut pas être modifié."]})
    if "packaging_type" in data and data["packaging_type"] != product.packaging_type:
        return build_error("validation_error", 400,
                           errors={"packaging_type": ["Ce champ ne peut pas être modifié."]})

    if "brand" in data:
        try:
            brand = Brand.objects.get(pk=data["brand"])
        except Brand.DoesNotExist:
            return build_error("validation_error", 400, errors={"brand": ["Marque inconnue."]})
        if brand.pk != product.brand_id and not brand.is_active:
            return build_error("validation_error", 400, errors={"brand": ["La marque est inactive."]})
    else:
        brand = product.brand

    errors = _validate_business(data, product.packaging_type, existing=product)
    if errors:
        return build_error("validation_error", 400, errors=errors)

    if product.has_stock_history:
        if "units_per_pack" in data and data["units_per_pack"] != product.units_per_pack:
            return build_error("validation_error", 400,
                               errors={"units_per_pack": [
                                   "Ce produit a déjà des mouvements de stock : ce champ ne peut plus être modifié."
                               ]})
        if "empty_return_required" in data \
                and data["empty_return_required"] != product.empty_return_required:
            return build_error("validation_error", 400,
                               errors={"empty_return_required": [
                                   "Ce produit a déjà des mouvements de stock : ce champ ne peut plus être modifié."
                               ]})

    price_fields = [
        "purchase_price_pack", "sale_price_pack",
        "sale_price_half_pack", "sale_price_unit", "units_per_pack",
    ]
    old_subcategory_id = product.subcategory_id

    changes_for_audit = {}
    for f in ("name", "volume_cl", "is_active", "empty_return_required"):
        if f in data and data[f] != getattr(product, f):
            changes_for_audit[f] = {"old": getattr(product, f), "new": data[f]}
    if "brand" in data and data["brand"] != product.brand_id:
        changes_for_audit["brand"] = {"old": product.brand.name, "new": brand.name}

    price_changed = False
    for f in price_fields:
        if f in data and data[f] != getattr(product, f):
            price_changed = True
            changes_for_audit[f] = {"old": getattr(product, f), "new": data[f]}

    try:
        with transaction.atomic():
            for f in ("name", "volume_cl", "is_active", "empty_return_required"):
                if f in data:
                    setattr(product, f, data[f])
            if "brand" in data:
                product.brand = brand
            for f in price_fields:
                if f in data:
                    setattr(product, f, data[f])
            product.save()

            if price_changed:
                ProductPriceVersion.objects.create(
                    product=product,
                    purchase_price_pack=product.purchase_price_pack,
                    sale_price_pack=product.sale_price_pack,
                    sale_price_half_pack=product.sale_price_half_pack,
                    sale_price_unit=product.sale_price_unit,
                    units_per_pack=product.units_per_pack,
                    subcategory=product.subcategory,
                    changed_by=request.user,
                    note=data.get("change_note", ""),
                )
            _audit("product_updated", request.user, request,
                   {"id": product.pk, "reference": product.reference,
                    "changes": changes_for_audit})
    except IntegrityError:
        return build_error("validation_error", 400,
                           errors={"__all__": ["Un produit avec cette signature existe déjà."]})

    result = _product_out(product, True)
    if product.subcategory_id != old_subcategory_id:
        old_sub = Subcategory.objects.get(pk=old_subcategory_id)
        result["subcategory_changed"] = {
            "from": {"id": old_sub.pk, "name": old_sub.name},
            "to": {"id": product.subcategory.pk, "name": product.subcategory.name},
        }
    else:
        result["subcategory_changed"] = None
    return Response(result)


@api_view(["GET"])
def product_price_history_view(request, product_id):
    _require_user(request)
    _require_view(request)

    try:
        product = Product.objects.get(pk=product_id)
    except Product.DoesNotExist:
        raise ApiError("not_found", 404)

    versions_qs = ProductPriceVersion.objects.filter(product=product).select_related(
        "changed_by", "subcategory",
    ).order_by("-effective_from", "-id")

    count, page, page_size, rows = _paginate(request, versions_qs)
    include_purchase = _can_manage(request)

    all_versions = list(versions_qs.order_by("effective_from", "id"))
    initial_pk = all_versions[0].pk if all_versions else None
    pack_label = product.pack_label
    label_map = {
        "purchase_price_pack": f"Prix d'achat du {pack_label.lower()}",
        "sale_price_pack": f"Prix de vente du {pack_label.lower()}",
        "sale_price_half_pack": "Prix de vente du demi-casier",
        "sale_price_unit": "Prix de vente de la bouteille",
        "units_per_pack": f"Bouteilles par {pack_label.lower()}",
        "subcategory": "Sous-catégorie",
    }

    prev_by_pk = {}
    for i, v in enumerate(all_versions):
        prev_by_pk[v.pk] = all_versions[i - 1] if i > 0 else None

    results = []
    for v in list(rows):
        is_initial = (v.pk == initial_pk)
        changes = []
        if not is_initial:
            prev = prev_by_pk.get(v.pk)
            if prev is not None:
                for field in (
                    "purchase_price_pack", "sale_price_pack",
                    "sale_price_half_pack", "sale_price_unit",
                    "units_per_pack",
                ):
                    ov = getattr(prev, field)
                    nv = getattr(v, field)
                    if ov != nv:
                        if field == "purchase_price_pack" and not include_purchase:
                            continue
                        changes.append({
                            "field": field, "label": label_map[field],
                            "old": ov, "new": nv,
                        })
                if prev.subcategory_id != v.subcategory_id:
                    changes.append({
                        "field": "subcategory",
                        "label": label_map["subcategory"],
                        "old": {"id": prev.subcategory.pk, "name": prev.subcategory.name},
                        "new": {"id": v.subcategory.pk, "name": v.subcategory.name},
                    })

        changed_by = v.changed_by
        results.append({
            "id": v.pk,
            "effective_from": v.effective_from.isoformat(),
            "changed_by": {
                "id": changed_by.pk,
                "username": changed_by.username,
                "display_name": f"{changed_by.first_name} {changed_by.last_name}".strip() or changed_by.username,
            } if changed_by else None,
            "purchase_price_pack": v.purchase_price_pack if include_purchase else None,
            "sale_price_pack": v.sale_price_pack,
            "sale_price_half_pack": v.sale_price_half_pack,
            "sale_price_unit": v.sale_price_unit,
            "units_per_pack": v.units_per_pack,
            "subcategory": {"id": v.subcategory.pk, "name": v.subcategory.name},
            "note": v.note,
            "is_initial": is_initial,
            "changes": changes,
        })

    return Response({
        "count": count, "page": page, "page_size": page_size,
        "results": results,
    })