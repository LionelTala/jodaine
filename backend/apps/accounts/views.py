"""Vues d'authentification conformes au contrat d'API."""
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.sessions.models import Session
from django.core.exceptions import ValidationError as DjangoValidationError
from django.middleware.csrf import CsrfViewMiddleware, get_token, rotate_token
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.accounts.auth import (
    ApiError, build_error, can_reset_password, client_ip, normalize_identifier,
    truncated_sha256,
)
from apps.accounts.models import AuditLog, LoginAttempt, PasswordChangeAttempt, User
from apps.accounts.registry import effective_permissions


def _enforce_csrf(request):
    middleware = CsrfViewMiddleware(lambda r: None)
    reason = middleware.process_view(request, None, (), {})
    return reason is None


class UserOutSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "email", "first_name", "last_name", "role", "permissions"]

    def get_permissions(self, obj):
        return effective_permissions(obj)


def _audit(action, actor=None, target=None, request=None, details=None):
    ip = client_ip(request) if request else None
    ua = (request.META.get("HTTP_USER_AGENT", "") if request else "")[:255]
    details = details or {}
    if "identifier" in details:
        raw = details.pop("identifier")
        if raw:
            details["identifier_hash"] = truncated_sha256(raw)
    AuditLog.objects.create(
        action=action,
        actor=actor if actor and actor.is_authenticated else None,
        actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
        target=target,
        target_label=(target.username if target else "")[:150],
        ip_address=ip,
        user_agent=ua,
        details=details,
    )


def _purge_old_attempts():
    cutoff = timezone.now() - timedelta(days=7)
    LoginAttempt.objects.filter(created_at__lt=cutoff).delete()
    PasswordChangeAttempt.objects.filter(created_at__lt=cutoff).delete()


def _window_start():
    return timezone.now() - timedelta(seconds=settings.AUTH_WINDOW_SECONDS)


def _login_blocked(identifier_key, ip):
    start = _window_start()
    if LoginAttempt.objects.filter(
        identifier_key=identifier_key, created_at__gte=start
    ).count() >= settings.AUTH_MAX_FAILURES:
        return True
    if ip and LoginAttempt.objects.filter(
        ip_address=ip, created_at__gte=start
    ).count() >= settings.AUTH_MAX_FAILURES:
        return True
    return False


@api_view(["GET"])
@permission_classes([AllowAny])
def csrf_view(request):
    return Response({"csrfToken": get_token(request)})


@api_view(["POST"])
@permission_classes([AllowAny])
def login_view(request):
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    _purge_old_attempts()

    identifier_raw = request.data.get("identifier")
    password = request.data.get("password")
    errors = {}
    if not identifier_raw or not str(identifier_raw).strip():
        errors["identifier"] = ["Ce champ est obligatoire."]
    if not password:
        errors["password"] = ["Ce champ est obligatoire."]
    if errors:
        return build_error("validation_error", 400, errors=errors)

    identifier = normalize_identifier(identifier_raw)
    identifier_key = identifier.lower()
    ip = client_ip(request)

    if _login_blocked(identifier_key, ip):
        _audit(AuditLog.Action.LOGIN_BLOCKED, request=request,
               details={"identifier": identifier_key})
        return build_error("too_many_attempts", 429, retry_after=settings.AUTH_WINDOW_SECONDS)

    user = authenticate(request, username=identifier, password=password)
    if user is None:
        LoginAttempt.objects.create(identifier_key=identifier_key, ip_address=ip)
        _audit(AuditLog.Action.LOGIN_FAILURE, request=request,
               details={"identifier": identifier_key})
        return build_error("invalid_credentials", 401)

    request.session.cycle_key()
    login(request, user, backend="apps.accounts.auth.CaseInsensitiveBackend")
    rotate_token(request)
    LoginAttempt.objects.filter(identifier_key=identifier_key).delete()
    _audit(AuditLog.Action.LOGIN_SUCCESS, actor=user, request=request)
    return Response({
        "user": UserOutSerializer(user).data,
        "csrfToken": get_token(request),
    })


@api_view(["POST"])
@permission_classes([AllowAny])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def logout_view(request):
    if request.user.is_authenticated:
        if not _enforce_csrf(request):
            return build_error("csrf_failed", 403)
        _audit(AuditLog.Action.LOGOUT, actor=request.user, request=request)
    logout(request)
    return Response(status=204)


@api_view(["GET"])
def me_view(request):
    return Response({"user": UserOutSerializer(request.user).data})


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def password_change_view(request):
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    user = request.user

    if PasswordChangeAttempt.objects.filter(
        user=user, created_at__gte=_window_start()
    ).count() >= settings.AUTH_MAX_FAILURES:
        return build_error("too_many_attempts", 429, retry_after=settings.AUTH_WINDOW_SECONDS)

    old = request.data.get("old_password")
    new = request.data.get("new_password")
    confirm = request.data.get("new_password_confirm")

    errors = {}
    if not old:
        errors["old_password"] = ["Ce champ est obligatoire."]
    if not new:
        errors["new_password"] = ["Ce champ est obligatoire."]
    if not confirm:
        errors["new_password_confirm"] = ["Ce champ est obligatoire."]
    if errors:
        return build_error("validation_error", 400, errors=errors)

    if not user.check_password(old):
        PasswordChangeAttempt.objects.create(user=user)
        _audit(AuditLog.Action.PASSWORD_CHANGE_FAILURE, actor=user, request=request)
        return build_error("validation_error", 400,
                           errors={"old_password": ["Ancien mot de passe incorrect."]})

    if new != confirm:
        return build_error("validation_error", 400,
                           errors={"new_password_confirm": ["Les mots de passe ne correspondent pas."]})

    try:
        validate_password(new, user=user)
    except DjangoValidationError as exc:
        return build_error("validation_error", 400, errors={"new_password": list(exc.messages)})

    user.set_password(new)
    user.save()
    update_session_auth_hash(request, user)
    PasswordChangeAttempt.objects.filter(user=user).delete()
    _audit(AuditLog.Action.PASSWORD_CHANGE_SUCCESS, actor=user, target=user, request=request)
    return Response({"detail": "Votre mot de passe a été modifié."})


@api_view(["POST"])
@parser_classes([JSONParser, FormParser, MultiPartParser])
def reset_password_view(request, user_id):
    if not _enforce_csrf(request):
        return build_error("csrf_failed", 403)

    actor = request.user
    try:
        target = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        raise ApiError("not_found", 404)

    if not can_reset_password(actor, target):
        _audit(AuditLog.Action.PASSWORD_RESET_DENIED, actor=actor, target=target, request=request)
        raise ApiError("permission_denied", 403)

    new = request.data.get("new_password")
    confirm = request.data.get("new_password_confirm")
    errors = {}
    if not new:
        errors["new_password"] = ["Ce champ est obligatoire."]
    if not confirm:
        errors["new_password_confirm"] = ["Ce champ est obligatoire."]
    if errors:
        return build_error("validation_error", 400, errors=errors)

    if new != confirm:
        return build_error("validation_error", 400,
                           errors={"new_password_confirm": ["Les mots de passe ne correspondent pas."]})

    try:
        validate_password(new, user=target)
    except DjangoValidationError as exc:
        return build_error("validation_error", 400, errors={"new_password": list(exc.messages)})

    target.set_password(new)
    target.save()

    for s in Session.objects.filter(expire_date__gte=timezone.now()):
        data = s.get_decoded()
        if data.get("_auth_user_id") == str(target.pk):
            s.delete()

    PasswordChangeAttempt.objects.filter(user=target).delete()
    LoginAttempt.objects.filter(identifier_key=target.username.lower()).delete()
    if target.email:
        LoginAttempt.objects.filter(identifier_key=target.email.lower()).delete()

    _audit(AuditLog.Action.PASSWORD_RESET_SUCCESS, actor=actor, target=target, request=request)
    return Response({"detail": f"Le mot de passe de « {target.username} » a été réinitialisé."})
