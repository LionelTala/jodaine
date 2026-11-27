"""Enregistrement unique dans le journal d'audit."""
import hashlib

from apps.audit.models import AuditLog


def _truncate(value, max_len=255):
    return (value or "")[:max_len]


def record(action, result, *, actor=None, target=None, ip=None, user_agent=None,
           details=None, actor_label=None, target_label=None):
    """Crée une entrée d'audit. Ne JAMAIS passer de mot de passe ni de jeton."""
    if details and "identifier" in details:
        # Identifiant inconnu : empreinte SHA-256 tronquée à 12 hex.
        raw = details.pop("identifier")
        if raw:
            details["identifier_hash"] = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12]
    return AuditLog.objects.create(
        action=action,
        result=result,
        actor=actor if actor and actor.is_authenticated else None,
        actor_label=_truncate(actor_label or (getattr(actor, "username", "") or "")),
        target=target,
        target_label=_truncate(target_label or (getattr(target, "username", "") or "")),
        ip_address=ip,
        user_agent=_truncate(user_agent),
        details=details or {},
    )