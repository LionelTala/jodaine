"""Vues du catalogue : marques, catégories, sous-catégories, aperçu."""
from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error
from apps.accounts.registry import user_has_permission
from apps.catalog.models import (
    Brand, Category, Subcategory, format_fcfa,
)


class HasProductsPermission(BasePermission):
    """Lecture => products.view ; écriture => products.manage."""

    message = "Vous n'avez pas les droits nécessaires pour cette action."

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in ("GET", "HEAD", "OPTIONS"):
            return user_has_permission(request.user, "products.view")
        return user_has_permission(request.user, "products.manage")


def _enforce_csrf(request):
    from django.middleware.csrf import CsrfViewMiddleware
    middleware = CsrfViewMiddleware(lambda r: None)
    return middleware.process_view(request, None, (), {}) is None


def _audit(action, actor, request, details):
    from apps.accounts.auth import client_ip
    from apps.accounts.models import AuditLog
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


class BrandSerializer(serializers.ModelSerializer):
    product_count = serializers.SerializerMethodField()

    class Meta:
        model = Brand
        fields = ["id", "name", "is_active", "product_count"]

    def get_product_count(self, obj):
        return getattr(obj, "product_count", obj.products.count())


class CategorySerializer(serializers.ModelSerializer):
    pack_label = serializers.CharField(read_only=True)
    sells_half_pack = serializers.BooleanField(read_only=True)
    product_count = serializers.SerializerMethodField()
    subcategory_count = serializers.SerializerMethodField()

    class Meta:
        model = Category
        fields = [
            "id", "name", "code", "packaging_type",
            "allow_mixed_packaging",
            "pack_label", "sells_half_pack", "is_active",
            "product_count", "subcategory_count",
        ]

    def get_product_count(self, obj):
        return getattr(obj, "product_count", obj.products.count())

    def get_subcategory_count(self, obj):
        return getattr(
            obj, "subcategory_count",
            obj.subcategories.filter(products__isnull=False).distinct().count(),
        )


class SubcategorySerializer(serializers.ModelSerializer):
    product_count = serializers.SerializerMethodField()
    pack_label = serializers.SerializerMethodField()

    class Meta:
        model = Subcategory
        fields = [
            "id", "category", "packaging_type", "pack_label",
            "reference_price", "name", "product_count",
        ]

    def get_product_count(self, obj):
        return getattr(obj, "product_count", obj.products.count())

    def get_pack_label(self, obj):
        return Subcategory._pack_label(obj.packaging_type)


class BrandWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150, required=True)
    is_active = serializers.BooleanField(required=False)


class CategoryCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150)
    code = serializers.CharField(max_length=4)
    packaging_type = serializers.ChoiceField(choices=Category.PackagingType.choices)
    allow_mixed_packaging = serializers.BooleanField(required=False, default=False)


class CategoryUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=150, required=False)
    code = serializers.CharField(max_length=4, required=False)
    packaging_type = serializers.ChoiceField(
        choices=Category.PackagingType.choices, required=False,
    )
    allow_mixed_packaging = serializers.BooleanField(required=False)
    is_active = serializers.BooleanField(required=False)


# ---------- Marques ----------

@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def brands_view(request):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, "products.view"):
        raise ApiError("permission_denied", 403)

    if request.method == "GET":
        qs = (
            Brand.objects.all()
            .annotate(product_count=Count("products"))
            .order_by("name")
        )
        search = request.query_params.get("search", "").strip()
        if search:
            for word in search.split():
                qs = qs.filter(name__icontains=word)
        is_active = request.query_params.get("is_active")
        if is_active in ("true", "True", "1"):
            qs = qs.filter(is_active=True)
        elif is_active in ("false", "False", "0"):
            qs = qs.filter(is_active=False)
        count, page, page_size, rows = _paginate(request, qs)
        return Response({
            "count": count, "page": page, "page_size": page_size,
            "results": BrandSerializer(rows, many=True).data,
        })

    if not user_has_permission(request.user, "products.manage"):
        raise ApiError("permission_denied", 403)
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    ser = BrandWriteSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    name = " ".join(ser.validated_data["name"].split())
    if not name:
        return build_error("validation_error", 400,
                           errors={"name": ["Ce champ est obligatoire."]})
    try:
        with transaction.atomic():
            brand = Brand.objects.create(
                name=name,
                is_active=ser.validated_data.get("is_active", True),
            )
            _audit("brand_created", request.user, request,
                   {"id": brand.pk, "name": brand.name})
    except IntegrityError:
        return build_error("validation_error", 400,
                           errors={"name": ["Une marque avec ce nom existe déjà."]})
    return Response(BrandSerializer(brand).data, status=201)


@api_view(["PATCH", "DELETE"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def brand_detail_view(request, brand_id):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, "products.view"):
        raise ApiError("permission_denied", 403)

    try:
        brand = Brand.objects.get(pk=brand_id)
    except Brand.DoesNotExist:
        raise ApiError("not_found", 404)

    if request.method == "DELETE":
        raise ApiError("method_not_allowed", 405)

    if not user_has_permission(request.user, "products.manage"):
        raise ApiError("permission_denied", 403)
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    ser = BrandWriteSerializer(data=request.data, partial=True)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)

    changes = {}
    if "name" in ser.validated_data:
        new_name = " ".join(ser.validated_data["name"].split())
        if not new_name:
            return build_error("validation_error", 400,
                               errors={"name": ["Ce champ est obligatoire."]})
        if new_name != brand.name:
            changes["name"] = {"old": brand.name, "new": new_name}
    if "is_active" in ser.validated_data and ser.validated_data["is_active"] != brand.is_active:
        changes["is_active"] = {"old": brand.is_active, "new": ser.validated_data["is_active"]}

    if not changes:
        return Response(BrandSerializer(brand).data)

    try:
        with transaction.atomic():
            for f, d in changes.items():
                setattr(brand, f, d["new"])
            brand.save()
            _audit("brand_updated", request.user, request,
                   {"id": brand.pk, "name": brand.name, "changes": changes})
    except IntegrityError:
        return build_error("validation_error", 400,
                           errors={"name": ["Une marque avec ce nom existe déjà."]})
    return Response(BrandSerializer(brand).data)


# ---------- Catégories ----------

@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def categories_view(request):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, "products.view"):
        raise ApiError("permission_denied", 403)

    if request.method == "GET":
        qs = (
            Category.objects.all()
            .annotate(
                product_count=Count("products", distinct=True),
                subcategory_count=Count(
                    "subcategories",
                    filter=Q(subcategories__products__isnull=False),
                    distinct=True,
                ),
            )
            .order_by("name")
        )
        is_active = request.query_params.get("is_active")
        if is_active in ("true", "True", "1"):
            qs = qs.filter(is_active=True)
        elif is_active in ("false", "False", "0"):
            qs = qs.filter(is_active=False)
        return Response(CategorySerializer(qs, many=True).data)

    if not user_has_permission(request.user, "products.manage"):
        raise ApiError("permission_denied", 403)
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    ser = CategoryCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)

    name = " ".join(ser.validated_data["name"].split())
    code = ser.validated_data["code"].strip().upper()
    packaging_type = ser.validated_data["packaging_type"]

    if not name:
        return build_error("validation_error", 400,
                           errors={"name": ["Ce champ est obligatoire."]})
    if not (2 <= len(code) <= 4 and code.isalpha() and code.isupper()):
        return build_error("validation_error", 400,
                           errors={"code": ["Le code doit contenir 2 à 4 lettres majuscules."]})

    try:
        with transaction.atomic():
            cat = Category.objects.create(
                name=name, code=code, packaging_type=packaging_type,
                allow_mixed_packaging=ser.validated_data.get("allow_mixed_packaging", False),
            )
            _audit("category_created", request.user, request,
                   {"id": cat.pk, "name": cat.name, "code": cat.code,
                    "allow_mixed_packaging": cat.allow_mixed_packaging})
    except IntegrityError:
        return build_error("validation_error", 400,
                           errors={"__all__": ["Une catégorie avec ce nom ou ce code existe déjà."]})
    return Response(CategorySerializer(cat).data, status=201)


@api_view(["PATCH", "DELETE"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def category_detail_view(request, category_id):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, "products.view"):
        raise ApiError("permission_denied", 403)

    try:
        cat = Category.objects.get(pk=category_id)
    except Category.DoesNotExist:
        raise ApiError("not_found", 404)

    if request.method == "DELETE":
        raise ApiError("method_not_allowed", 405)

    if not user_has_permission(request.user, "products.manage"):
        raise ApiError("permission_denied", 403)
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    ser = CategoryUpdateSerializer(data=request.data, partial=True)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)

    if "code" in ser.validated_data:
        new_code = ser.validated_data["code"].strip().upper()
        if new_code != cat.code:
            return build_error("validation_error", 400,
                               errors={"code": ["Ce champ ne peut pas être modifié."]})
    if "packaging_type" in ser.validated_data:
        if ser.validated_data["packaging_type"] != cat.packaging_type:
            return build_error("validation_error", 400,
                               errors={"packaging_type": ["Ce champ ne peut pas être modifié."]})

    changes = {}
    if "name" in ser.validated_data:
        new_name = " ".join(ser.validated_data["name"].split())
        if not new_name:
            return build_error("validation_error", 400,
                               errors={"name": ["Ce champ est obligatoire."]})
        if new_name != cat.name:
            changes["name"] = {"old": cat.name, "new": new_name}
    if "allow_mixed_packaging" in ser.validated_data \
            and ser.validated_data["allow_mixed_packaging"] != cat.allow_mixed_packaging:
        changes["allow_mixed_packaging"] = {
            "old": cat.allow_mixed_packaging,
            "new": ser.validated_data["allow_mixed_packaging"],
        }
    if "is_active" in ser.validated_data and ser.validated_data["is_active"] != cat.is_active:
        changes["is_active"] = {"old": cat.is_active, "new": ser.validated_data["is_active"]}

    if not changes:
        return Response(CategorySerializer(cat).data)

    try:
        with transaction.atomic():
            for f, d in changes.items():
                setattr(cat, f, d["new"])
            cat.save()
            _audit("category_updated", request.user, request,
                   {"id": cat.pk, "name": cat.name, "changes": changes})
    except IntegrityError:
        return build_error("validation_error", 400,
                           errors={"name": ["Une catégorie avec ce nom existe déjà."]})
    return Response(CategorySerializer(cat).data)


# ---------- Sous-catégories (lecture seule) ----------

@api_view(["GET"])
def subcategories_view(request):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, "products.view"):
        raise ApiError("permission_denied", 403)

    qs = (
        Subcategory.objects.all()
        .annotate(product_count=Count("products"))
        .order_by("reference_price")
    )
    category_id = request.query_params.get("category")
    if category_id:
        try:
            qs = qs.filter(category_id=int(category_id))
        except (TypeError, ValueError):
            raise ApiError("validation_error", 400,
                           detail="Paramètre « category » invalide.")

    has_products = request.query_params.get("has_products")
    if has_products in ("true", "True", "1"):
        qs = qs.filter(product_count__gt=0)

    return Response(SubcategorySerializer(qs, many=True).data)


# ---------- Aperçu ----------

@api_view(["GET"])
def subcategory_preview_view(request):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if not user_has_permission(request.user, "products.view"):
        raise ApiError("permission_denied", 403)

    category_id = request.query_params.get("category")
    price = request.query_params.get("price")
    packaging_type = request.query_params.get("packaging_type")

    if not category_id or not price:
        raise ApiError("validation_error", 400,
                       errors={"__all__": ["Paramètres « category » et « price » requis."]})
    try:
        cat = Category.objects.get(pk=int(category_id))
    except (Category.DoesNotExist, TypeError, ValueError):
        raise ApiError("validation_error", 400, detail="Catégorie inconnue.")
    try:
        price_int = int(price)
    except (TypeError, ValueError):
        raise ApiError("validation_error", 400, detail="Le prix doit être un entier.")
    if price_int <= 0:
        raise ApiError("validation_error", 400,
                       detail="Le prix doit être un entier strictement positif.")

    if packaging_type is None:
        packaging_type = cat.packaging_type
    if packaging_type not in (Category.PackagingType.CRATE, Category.PackagingType.CARTON):
        raise ApiError("validation_error", 400,
                       detail="Type de conditionnement invalide.")

    label = Subcategory._pack_label(packaging_type)
    name = f"{label} à {format_fcfa(price_int)}"
    existing = Subcategory.objects.filter(
        category=cat, packaging_type=packaging_type, reference_price=price_int,
    ).first()
    return Response({
        "name": name,
        "exists": existing is not None,
        "id": existing.pk if existing else None,
    })