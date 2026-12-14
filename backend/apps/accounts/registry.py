"""Catalogue des permissions, découverte et résolution effectives."""
import re

from django.core.exceptions import ImproperlyConfigured
from rest_framework.permissions import BasePermission

from apps.accounts.models import User

_CODE_RE = re.compile(r"^[a-z][a-z_]*\.[a-z][a-z_]*$")


class _Catalogue:
    def __init__(self):
        self._entries = {}

    def clear(self):
        self._entries.clear()

    def register(self, code, label, *, module, module_label, description="", base=False):
        if not _CODE_RE.match(code):
            raise ImproperlyConfigured(
                f"Code de permission invalide : {code!r} (attendu module.action en minuscules)."
            )
        if code in self._entries:
            raise ImproperlyConfigured(f"Permission déjà enregistrée : {code!r}.")
        self._entries[code] = {
            "code": code,
            "label": label,
            "description": description,
            "base": bool(base),
            "module": module,
            "module_label": module_label,
        }

    def all(self):
        return dict(self._entries)

    def get(self, code):
        return self._entries.get(code)

    def modules(self):
        grouped = {}
        for entry in self._entries.values():
            key = entry["module"]
            grouped.setdefault(key, {
                "module": key,
                "module_label": entry["module_label"],
                "permissions": [],
            })["permissions"].append({
                "code": entry["code"],
                "label": entry["label"],
                "description": entry["description"],
                "base": entry["base"],
            })
        for group in grouped.values():
            group["permissions"].sort(key=lambda p: p["code"])
        return sorted(grouped.values(), key=lambda g: g["module_label"].lower())

    def base_codes(self):
        return {c for c, e in self._entries.items() if e["base"]}


catalogue = _Catalogue()


def register(code, label, *, module, module_label, description="", base=False):
    catalogue.register(code, label, module=module, module_label=module_label,
                       description=description, base=base)


def get_catalogue():
    return catalogue.modules()


def _extras_for(user):
    """Retourne les codes de permissions supplémentaires, avec cache 5 min."""
    from django.core.cache import cache
    cache_key = f"user_perms_{user.pk}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    from apps.accounts.models import UserPermission
    perms = set(
        UserPermission.objects.filter(user=user).values_list("code", flat=True)
    )
    cache.set(cache_key, perms, timeout=300)
    return perms


def effective_permissions(user):
    if user is None or not user.is_authenticated or not user.is_active:
        return []
    if user.role in (User.Role.ADMIN, User.Role.SUPER_ADMIN):
        return sorted(catalogue.all().keys())
    base = catalogue.base_codes()
    extras = {c for c in _extras_for(user) if c in catalogue.all()}
    return sorted(base | extras)


def user_has_permission(user, code):
    if user is None or not user.is_authenticated or not user.is_active:
        return False
    if code not in catalogue.all():
        return False
    # Module banque : exclusivement réservé aux administrateurs.
    if code.startswith("banking.") and user.role not in (
        User.Role.ADMIN, User.Role.SUPER_ADMIN,
    ):
        return False
    if user.role in (User.Role.ADMIN, User.Role.SUPER_ADMIN):
        return True
    entry = catalogue.get(code)
    if entry and entry["base"]:
        return True
    from apps.accounts.models import UserPermission
    return UserPermission.objects.filter(user=user, code=code).exists()


class HasPermission(BasePermission):
    """Permission DRF fermée par défaut.

    Usage :
        class InventoryAdjustView(APIView):
            permission_classes = [HasPermission.of("inventory.adjust")]
    Un code inconnu ou un compte inactif est refusé (403 permission_denied).
    """

    required_code = None

    def has_permission(self, request, view):
        if self.required_code is None:
            return False
        return user_has_permission(request.user, self.required_code)

    @classmethod
    def of(cls, code):
        return type(f"HasPermission[{code}]", (cls,), {"required_code": code})
