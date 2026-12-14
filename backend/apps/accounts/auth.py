"""Authentification, politique d'accès et gestion d'erreurs DRF."""
import hashlib
import unicodedata

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password
from rest_framework import exceptions
from rest_framework.authentication import SessionAuthentication
from rest_framework.response import Response

User = get_user_model()

_DUMMY_HASH = "pbkdf2_sha256$1000000$dummy$0000000000000000000000000000000000000000="

ERROR_MESSAGES = {
    "validation_error": "Les données envoyées sont invalides.",
    "not_authenticated": "Authentification requise.",
    "invalid_credentials": "Identifiant ou mot de passe incorrect.",
    "permission_denied": "Vous n'avez pas les droits nécessaires pour cette action.",
    "csrf_failed": "Session de sécurité invalide. Veuillez réessayer.",
    "not_found": "Ressource introuvable.",
    "method_not_allowed": "Méthode non autorisée.",
    "too_many_attempts": "Trop de tentatives. Réessayez dans quelques minutes.",
    "server_error": "Une erreur interne est survenue.",
    "conflict": "L''opération est impossible dans l''état actuel.",
}


def normalize_identifier(value):
    if value is None:
        return ""
    return unicodedata.normalize("NFKC", value).strip()


def build_error(code, http_status, detail=None, errors=None, retry_after=None):
    body = {"code": code, "detail": detail or ERROR_MESSAGES.get(code, "")}
    if errors is not None:
        body["errors"] = errors
    if retry_after is not None:
        body["retry_after"] = retry_after
    resp = Response(body, status=http_status)
    if retry_after is not None:
        resp["Retry-After"] = str(retry_after)
    return resp


def client_ip(request):
    if getattr(settings, "BEHIND_PROXY", False):
        xff = request.META.get("HTTP_X_FORWARDED_FOR", "")
        if xff:
            return xff.split(",")[-1].strip() or None
    return request.META.get("REMOTE_ADDR") or None


def truncated_sha256(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:12]


class CaseInsensitiveBackend:
    """Authentifie par username OU e-mail, insensible à la casse."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        identifier = normalize_identifier(username or kwargs.get("identifier") or "")
        if not identifier or password is None:
            return None

        if "@" in identifier:
            user = User.objects.filter(email__iexact=identifier).first()
        else:
            user = User.objects.filter(username__iexact=identifier).first()

        if user is None:
            check_password(password, _DUMMY_HASH)
            return None

        if not user.is_active:
            user.check_password(password)
            return None

        if user.check_password(password):
            return user
        return None

    def get_user(self, user_id):
        try:
            return User.objects.get(pk=user_id)
        except User.DoesNotExist:
            return None


class CsrfSessionAuthentication(SessionAuthentication):
    """SessionAuthentication qui renvoie 401 (et non 403) sans session."""

    def authenticate_header(self, request):
        return "Session"


class ApiError(exceptions.APIException):
    def __init__(self, code, http_status=400, detail=None, errors=None, retry_after=None):
        self.code = code
        self.retry_after = retry_after
        self.errors = errors
        self.status_code = http_status
        super().__init__(detail=detail or ERROR_MESSAGES.get(code, ""))


def api_exception_handler(exc, context):
    from rest_framework.views import exception_handler as drf_exception_handler

    if isinstance(exc, ApiError):
        return build_error(exc.code, exc.status_code, exc.detail, exc.errors, exc.retry_after)

    if isinstance(exc, exceptions.ValidationError):
        return build_error("validation_error", 400, errors=exc.detail)

    if isinstance(exc, exceptions.NotAuthenticated):
        return build_error("not_authenticated", 401)

    if isinstance(exc, exceptions.AuthenticationFailed):
        return build_error("invalid_credentials", 401)

    if isinstance(exc, exceptions.PermissionDenied):
        if "CSRF" in str(exc.detail):
            return build_error("csrf_failed", 403)
        return build_error("permission_denied", 403)

    if isinstance(exc, exceptions.NotFound):
        return build_error("not_found", 404)

    if isinstance(exc, exceptions.MethodNotAllowed):
        return build_error("method_not_allowed", 405)

    if isinstance(exc, exceptions.Throttled):
        wait = int(exc.wait) if exc.wait else None
        return build_error("too_many_attempts", 429, retry_after=wait)

    response = drf_exception_handler(exc, context)
    if response is None:
        return None
    if response.status_code >= 500:
        return build_error("server_error", 500)
    return response


# ---------- Politique d'accès ----------

_ACTIONS = {"view", "edit", "toggle_active", "change_role", "reset_password", "manage_permissions"}


def can_manage(actor, target, action):
    """Décide si `actor` peut effectuer `action` sur `target`.

    Règles :
    - acteur ADMIN ou SUPER_ADMIN requis ;
    - sur SUPER_ADMIN : seule `view` ;
    - sur soi-même : seule `view` ;
    - SUPER_ADMIN sur ADMIN : view, edit, toggle_active, change_role, reset_password ;
    - SUPER_ADMIN sur EMPLOYEE : toutes les actions ;
    - ADMIN sur EMPLOYEE : view, edit, toggle_active, reset_password, manage_permissions ;
    - ADMIN sur ADMIN : seule `view`.
    """
    if action not in _ACTIONS:
        return False
    if actor is None or target is None:
        return False
    if not getattr(actor, "is_authenticated", False) or not actor.is_active:
        return False
    if actor.role not in (User.Role.ADMIN, User.Role.SUPER_ADMIN):
        return False
    if target.role == User.Role.SUPER_ADMIN:
        return action == "view"
    if actor.pk == target.pk:
        return action == "view"
    if actor.role == User.Role.SUPER_ADMIN:
        if target.role == User.Role.ADMIN:
            return action in {"view", "edit", "toggle_active", "change_role", "reset_password"}
        if target.role == User.Role.EMPLOYEE:
            return True
        return False
    if actor.role == User.Role.ADMIN:
        if target.role == User.Role.ADMIN:
            return action == "view"
        if target.role == User.Role.EMPLOYEE:
            return action in {"view", "edit", "toggle_active", "reset_password", "manage_permissions"}
        return False
    return False


def can_reset_password(actor, target):
    """Compatibilité : réutilise can_manage."""
    return can_manage(actor, target, "reset_password")
