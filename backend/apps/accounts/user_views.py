"""Vues d'administration des utilisateurs et permissions (Mission 03)."""
from django.contrib.auth.password_validation import validate_password
from django.contrib.sessions.models import Session
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.middleware.csrf import CsrfViewMiddleware
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.auth import ApiError, build_error, can_manage, client_ip
from apps.accounts.models import AuditLog, User, UserPermission
from apps.accounts.registry import catalogue, effective_permissions, get_catalogue


def _enforce_csrf(request):
    middleware = CsrfViewMiddleware(lambda r: None)
    return middleware.process_view(request, None, (), {}) is None


def _audit(action, actor, target=None, request=None, details=None):
    ip = client_ip(request) if request else None
    ua = (request.META.get("HTTP_USER_AGENT", "") if request else "")[:255]
    AuditLog.objects.create(
        action=action,
        actor=actor if actor and actor.is_authenticated else None,
        actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
        target=target,
        target_label=(target.username if target else "")[:150],
        ip_address=ip,
        user_agent=ua,
        details=details or {},
    )


def _require_admin(request):
    if not request.user.is_authenticated:
        raise ApiError("not_authenticated", 401)
    if request.user.role not in (User.Role.ADMIN, User.Role.SUPER_ADMIN):
        raise ApiError("permission_denied", 403)


def _can_field(actor, target):
    return {a: can_manage(actor, target, a) for a in (
        "edit", "toggle_active", "change_role", "reset_password", "manage_permissions",
    )}


def _user_list_item(user, actor):
    return {
        "id": user.pk,
        "username": user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "email": user.email,
        "role": user.role,
        "is_active": user.is_active,
        "date_joined": user.date_joined.isoformat() if user.date_joined else None,
        "last_login": user.last_login.isoformat() if user.last_login else None,
        "can": _can_field(actor, user),
    }


def _user_detail(user, actor):
    data = _user_list_item(user, actor)
    data["extra_permissions"] = sorted(
        UserPermission.objects.filter(user=user).values_list("code", flat=True)
    )
    data["effective_permissions"] = effective_permissions(user)
    return data


def _invalidate_sessions(user):
    for s in Session.objects.filter(expire_date__gte=timezone.now()):
        data = s.get_decoded()
        if data.get("_auth_user_id") == str(user.pk):
            s.delete()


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


# ---------- Sérialiseurs ----------

class UserCreateSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    email = serializers.EmailField(required=False, allow_blank=True, allow_null=True)
    role = serializers.ChoiceField(choices=[User.Role.ADMIN, User.Role.EMPLOYEE])
    password = serializers.CharField(write_only=True)
    password_confirm = serializers.CharField(write_only=True)


class UserEditSerializer(serializers.Serializer):
    username = serializers.CharField(required=False, allow_blank=True)
    first_name = serializers.CharField(required=False, allow_blank=True)
    last_name = serializers.CharField(required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True, allow_null=True)
    role = serializers.ChoiceField(
        choices=[User.Role.ADMIN, User.Role.EMPLOYEE], required=False,
    )


class PermissionsSerializer(serializers.Serializer):
    permissions = serializers.ListField(child=serializers.CharField(), allow_empty=True)


# ---------- Vues ----------

@api_view(["GET", "POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def users_view(request):
    _require_admin(request)

    if request.method == "GET":
        qs = User.objects.all().order_by("last_name", "first_name", "username")
        search = request.query_params.get("search", "").strip()
        if search:
            for word in search.split():
                qs = qs.filter(
                    Q(first_name__icontains=word)
                    | Q(last_name__icontains=word)
                    | Q(username__icontains=word)
                )
        role = request.query_params.get("role")
        if role in (User.Role.SUPER_ADMIN, User.Role.ADMIN, User.Role.EMPLOYEE):
            qs = qs.filter(role=role)
        is_active = request.query_params.get("is_active")
        if is_active in ("true", "True", "1"):
            qs = qs.filter(is_active=True)
        elif is_active in ("false", "False", "0"):
            qs = qs.filter(is_active=False)

        count, page, page_size, rows = _paginate(request, qs)
        return Response({
            "count": count,
            "page": page,
            "page_size": page_size,
            "results": [_user_list_item(u, request.user) for u in rows],
        })

    # POST
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)
    ser = UserCreateSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    data = ser.validated_data

    errors = {}
    if not data.get("first_name", "").strip():
        errors["first_name"] = ["Ce champ est obligatoire."]
    if not data.get("last_name", "").strip():
        errors["last_name"] = ["Ce champ est obligatoire."]
    if data["password"] != data["password_confirm"]:
        errors["password_confirm"] = ["Les mots de passe ne correspondent pas."]
    if errors:
        return build_error("validation_error", 400, errors=errors)

    try:
        validate_password(data["password"])
    except DjangoValidationError as exc:
        return build_error("validation_error", 400,
                           errors={"password": list(exc.messages)})

    email = data.get("email")
    if email is not None:
        email = email.strip() or None

    try:
        with transaction.atomic():
            user = User(
                username=data["username"].strip(),
                first_name=data["first_name"].strip(),
                last_name=data["last_name"].strip(),
                email=email,
                role=data["role"],
            )
            user.set_password(data["password"])
            user.full_clean(exclude=["password", "last_login", "date_joined"])
            user.save()
            _audit(AuditLog.Action.USER_CREATE, actor=request.user, target=user,
                   request=request, details={"role": user.role})
    except DjangoValidationError as exc:
        errs = getattr(exc, "message_dict", {}) or {"__all__": list(exc.messages)}
        return build_error("validation_error", 400, errors=errs)
    except IntegrityError:
        return build_error(
            "validation_error", 400,
            errors={"username": ["Un utilisateur avec ce nom existe déjà."]},
        )

    return Response(_user_detail(user, request.user), status=201)


@api_view(["GET", "PATCH", "DELETE"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def user_detail_view(request, user_id):
    _require_admin(request)
    try:
        target = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        raise ApiError("not_found", 404)

    if request.method == "GET":
        if not can_manage(request.user, target, "view"):
            raise ApiError("permission_denied", 403)
        return Response(_user_detail(target, request.user))

    if request.method == "DELETE":
        raise ApiError("method_not_allowed", 405)

    # PATCH
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    ser = UserEditSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    data = ser.validated_data

    # Édit de champs non-role requiert `edit`.
    if ({"first_name", "last_name", "email"} & data.keys()):
        if not can_manage(request.user, target, "edit"):
            raise ApiError("permission_denied", 403)

    # Changement de rôle requiert `change_role`.
    if "role" in data and data["role"] != target.role:
        if not can_manage(request.user, target, "change_role"):
            raise ApiError("permission_denied", 403)

    # Username immuable.
    if "username" in data and data["username"] != target.username:
        return build_error(
            "validation_error", 400,
            errors={"username": ["Le nom d'utilisateur ne peut pas être modifié."]},
        )

    changed = {}
    errors = {}

    for field in ("first_name", "last_name"):
        if field in data:
            value = (data[field] or "").strip()
            if not value:
                errors[field] = ["Ce champ est obligatoire."]
                continue
            if value != getattr(target, field):
                changed[field] = {"old": getattr(target, field), "new": value}

    if "email" in data:
        value = data["email"]
        value = value.strip() if isinstance(value, str) else value
        value = value or None
        if value != target.email:
            changed["email"] = {"old": target.email, "new": value}

    if "role" in data and data["role"] != target.role:
        changed["role"] = {"old": target.role, "new": data["role"]}

    if errors:
        return build_error("validation_error", 400, errors=errors)

    if not changed:
        return Response(_user_detail(target, request.user))

    old_role = target.role
    try:
        with transaction.atomic():
            for field, diff in changed.items():
                setattr(target, field, diff["new"])
            target.full_clean(exclude=["password", "last_login", "date_joined"])
            target.save()

            if "role" in changed:
                if old_role == User.Role.EMPLOYEE and target.role == User.Role.ADMIN:
                    UserPermission.objects.filter(user=target).delete()
                _audit(
                    AuditLog.Action.USER_ROLE_CHANGE,
                    actor=request.user, target=target, request=request,
                    details={"old": changed["role"]["old"], "new": changed["role"]["new"]},
                )
            if any(f in changed for f in ("first_name", "last_name", "email")):
                _audit(
                    AuditLog.Action.USER_EDIT,
                    actor=request.user, target=target, request=request,
                    details={k: v for k, v in changed.items() if k != "role"},
                )
    except DjangoValidationError as exc:
        errs = getattr(exc, "message_dict", {}) or {"__all__": list(exc.messages)}
        return build_error("validation_error", 400, errors=errs)
    except IntegrityError:
        return build_error(
            "validation_error", 400,
            errors={"email": ["Un compte avec cet e-mail existe déjà."]},
        )

    return Response(_user_detail(target, request.user))


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def user_activate_view(request, user_id):
    return _toggle_active(request, user_id, activate=True)


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def user_deactivate_view(request, user_id):
    return _toggle_active(request, user_id, activate=False)


def _toggle_active(request, user_id, *, activate):
    _require_admin(request)
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    try:
        target = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        raise ApiError("not_found", 404)

    if not can_manage(request.user, target, "toggle_active"):
        raise ApiError("permission_denied", 403)

    if target.is_active == activate:
        return Response(_user_detail(target, request.user))

    with transaction.atomic():
        target.is_active = activate
        target.save(update_fields=["is_active"])
        if not activate:
            _invalidate_sessions(target)
        _audit(
            AuditLog.Action.USER_ACTIVATE if activate else AuditLog.Action.USER_DEACTIVATE,
            actor=request.user, target=target, request=request,
        )
    return Response(_user_detail(target, request.user))


@api_view(["GET"])
def permissions_catalogue_view(request):
    _require_admin(request)
    return Response(get_catalogue())


@api_view(["PUT"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def user_permissions_view(request, user_id):
    _require_admin(request)
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    try:
        target = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        raise ApiError("not_found", 404)

    if not can_manage(request.user, target, "manage_permissions"):
        raise ApiError("permission_denied", 403)

    ser = PermissionsSerializer(data=request.data)
    if not ser.is_valid():
        return build_error("validation_error", 400, errors=ser.errors)
    codes = ser.validated_data["permissions"]

    # Permissions supplémentaires uniquement pour EMPLOYEE.
    if target.role != User.Role.EMPLOYEE:
        return Response(_user_detail(target, request.user))

    known = catalogue.all()
    errors = []
    valid_codes = []
    seen = set()
    for code in codes:
        if code in seen:
            continue
        seen.add(code)
        entry = known.get(code)
        if entry is None:
            # Code obsolète (retiré du catalogue) : ignoré silencieusement.
            continue
        if entry["base"]:
            # Permission de base : déjà accordée implicitement, ignorée.
            continue
        if code.startswith("banking."):
            errors.append(
                f"Code invalide : {code} (module réservé aux administrateurs)"
            )
            continue
        valid_codes.append(code)

    if errors:
        return build_error("validation_error", 400, errors={"permissions": errors})

    current = set(UserPermission.objects.filter(user=target).values_list("code", flat=True))
    new = set(valid_codes)
    added = sorted(new - current)
    removed = sorted(current - new)

    with transaction.atomic():
        UserPermission.objects.filter(user=target).delete()
        for code in sorted(new):
            UserPermission.objects.create(user=target, code=code, granted_by=request.user)
        _audit(
            AuditLog.Action.USER_PERMISSIONS_CHANGE,
            actor=request.user, target=target, request=request,
            details={"added": added, "removed": removed},
        )

    return Response(_user_detail(target, request.user))


@api_view(["GET"])
def audit_view(request):
    _require_admin(request)

    qs = AuditLog.objects.exclude(
        action__in=[
            AuditLog.Action.LOGIN_SUCCESS,
            AuditLog.Action.LOGIN_FAILURE,
            AuditLog.Action.LOGIN_BLOCKED,
            AuditLog.Action.LOGOUT,
            AuditLog.Action.PASSWORD_CHANGE_SUCCESS,
            AuditLog.Action.PASSWORD_CHANGE_FAILURE,
            AuditLog.Action.BRAND_CREATED,
            AuditLog.Action.BRAND_UPDATED,
            AuditLog.Action.CATEGORY_CREATED,
            AuditLog.Action.CATEGORY_UPDATED,
            AuditLog.Action.PRODUCT_CREATED,
            AuditLog.Action.PRODUCT_UPDATED,
        ]
    ).order_by("-created_at", "-id")

    user_id = request.query_params.get("user")
    if user_id:
        try:
            uid = int(user_id)
        except (TypeError, ValueError):
            uid = None
        if uid is not None:
            qs = qs.filter(Q(actor_id=uid) | Q(target_id=uid))

    action = request.query_params.get("action")
    if action:
        qs = qs.filter(action=action)

    count, page, page_size, rows = _paginate(request, qs)
    action_labels = dict(AuditLog.Action.choices)
    results = []
    for entry in rows:
        actor = entry.actor
        target = entry.target
        results.append({
            "id": entry.pk,
            "created_at": entry.created_at.isoformat(),
            "action": entry.action,
            "action_label": action_labels.get(entry.action, entry.action),
            "actor": {
                "id": actor.pk,
                "username": actor.username,
                "display_name": f"{actor.first_name} {actor.last_name}".strip() or actor.username,
            } if actor else None,
            "target": {
                "id": target.pk,
                "username": target.username,
                "display_name": f"{target.first_name} {target.last_name}".strip() or target.username,
            } if target else None,
            "details": entry.details,
        })
    return Response({
        "count": count,
        "page": page,
        "page_size": page_size,
        "results": results,
    })
