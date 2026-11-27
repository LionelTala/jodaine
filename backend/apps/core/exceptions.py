"""Gestionnaire d'exceptions DRF produisant le format d'erreur du contrat."""
from django.core.exceptions import PermissionDenied
from django.http import Http404
from django.utils.translation import gettext_lazy as _
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

ERROR_MESSAGES = {
    "validation_error": _("Les données envoyées sont invalides."),
    "not_authenticated": _("Authentification requise."),
    "invalid_credentials": _("Identifiant ou mot de passe incorrect."),
    "permission_denied": _("Vous n'avez pas les droits nécessaires pour cette action."),
    "csrf_failed": _("Session de sécurité invalide. Veuillez réessayer."),
    "not_found": _("Ressource introuvable."),
    "method_not_allowed": _("Méthode non autorisée."),
    "too_many_attempts": _("Trop de tentatives. Réessayez dans quelques minutes."),
    "server_error": _("Une erreur interne est survenue."),
}


class ApiError(exceptions.APIException):
    """Exception métier portant un code du contrat."""

    def __init__(self, code, detail=None, errors=None, retry_after=None, status_code=400):
        self.code = code
        self.retry_after = retry_after
        self.detail = detail or ERROR_MESSAGES.get(code, "")
        self.errors = errors
        self.status_code = status_code
        super().__init__(detail=self.detail)


def _build_payload(code, detail, errors=None, retry_after=None):
    payload = {"code": code, "detail": str(detail)}
    if errors is not None:
        payload["errors"] = errors
    if retry_after is not None:
        payload["retry_after"] = retry_after
    return payload


def api_exception_handler(exc, context):
    # 1. Exception métier ApiError
    if isinstance(exc, ApiError):
        response = Response(
            _build_payload(exc.code, exc.detail, exc.errors, exc.retry_after),
            status=exc.status_code,
        )
        if exc.retry_after is not None:
            response["Retry-After"] = str(exc.retry_after)
        return response

    # 2. Http404 Django
    if isinstance(exc, Http404):
        return Response(
            _build_payload("not_found", ERROR_MESSAGES["not_found"]),
            status=status.HTTP_404_NOT_FOUND,
        )

    # 3. PermissionDenied Django
    if isinstance(exc, PermissionDenied):
        return Response(
            _build_payload("permission_denied", ERROR_MESSAGES["permission_denied"]),
            status=status.HTTP_403_FORBIDDEN,
        )

    # 4. Exceptions DRF
    response = drf_exception_handler(exc, context)
    if response is None:
        return None

    # 4a. CSRF (DRF lève PermissionDenied avec detail 'CSRF Failed')
    if isinstance(exc, exceptions.PermissionDenied) and "CSRF" in str(exc.detail):
        response.data = _build_payload("csrf_failed", ERROR_MESSAGES["csrf_failed"])
        return response

    # 4b. Non authentifié
    if isinstance(exc, exceptions.NotAuthenticated):
        response.data = _build_payload("not_authenticated", ERROR_MESSAGES["not_authenticated"])
        return response

    # 4c. Identifiants invalides (levée par notre backend via AuthenticationFailed)
    if isinstance(exc, exceptions.AuthenticationFailed):
        response.data = _build_payload("invalid_credentials", ERROR_MESSAGES["invalid_credentials"])
        return response

    # 4d. Validation
    if isinstance(exc, exceptions.ValidationError):
        response.data = _build_payload(
            "validation_error", ERROR_MESSAGES["validation_error"], errors=response.data
        )
        return response

    # 4e. Permission refusée générique
    if isinstance(exc, exceptions.PermissionDenied):
        response.data = _build_payload("permission_denied", ERROR_MESSAGES["permission_denied"])
        return response

    # 4f. 404 DRF
    if isinstance(exc, exceptions.NotFound):
        response.data = _build_payload("not_found", ERROR_MESSAGES["not_found"])
        return response

    # 4g. 405
    if isinstance(exc, exceptions.MethodNotAllowed):
        response.data = _build_payload("method_not_allowed", ERROR_MESSAGES["method_not_allowed"])
        return response

    # 4h. 429
    if isinstance(exc, exceptions.Throttled):
        retry_after = int(exc.wait) if exc.wait else None
        response.data = _build_payload(
            "too_many_attempts", ERROR_MESSAGES["too_many_attempts"], retry_after=retry_after
        )
        if retry_after is not None:
            response["Retry-After"] = str(retry_after)
        return response

    # 4i. 500 DRF
    if response.status_code >= 500:
        response.data = _build_payload("server_error", ERROR_MESSAGES["server_error"])
        return response

    # 4j. Fallback : on garde le statut et on enveloppe
    return response