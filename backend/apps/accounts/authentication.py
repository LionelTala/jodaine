"""Authentification DRF par session, renvoyant 401 au lieu de 403."""
from rest_framework.authentication import SessionAuthentication


class CsrfSessionAuthentication(SessionAuthentication):
    """SessionAuthentication qui fournit un `authenticate_header`.

    Sans cet en-tête, DRF renvoie 403 pour les requêtes non authentifiées ;
    avec, il renvoie 401 (conforme au contrat d'API).
    """

    def authenticate_header(self, request):
        return "Session"