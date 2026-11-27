"""Limitation des tentatives de connexion et de changement de mot de passe."""
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from apps.accounts.models import LoginAttempt, PasswordChangeAttempt


def client_ip(request):
    if settings.BEHIND_PROXY:
        xff = request.META.get("HTTP_X_FORWARDED_FOR", "")
        if xff:
            return xff.split(",")[-1].strip() or None
    return request.META.get("REMOTE_ADDR") or None


def _window_start(seconds):
    return timezone.now() - timedelta(seconds=seconds)


def is_login_blocked(identifier_key, ip):
    start = _window_start(settings.LOGIN_FAILURE_WINDOW_SECONDS)
    by_id = LoginAttempt.objects.filter(
        identifier_key=identifier_key, created_at__gte=start
    ).count()
    if by_id >= settings.LOGIN_MAX_FAILURES_PER_IDENTIFIER:
        return True
    if ip:
        by_ip = LoginAttempt.objects.filter(
            ip_address=ip, created_at__gte=start
        ).count()
        if by_ip >= settings.LOGIN_MAX_FAILURES_PER_IP:
            return True
    return False


def record_login_failure(identifier_key, ip):
    LoginAttempt.objects.create(identifier_key=identifier_key, ip_address=ip)


def clear_login_failures(identifier_key):
    LoginAttempt.objects.filter(identifier_key=identifier_key).delete()


def retry_after_seconds():
    return settings.LOGIN_FAILURE_WINDOW_SECONDS


def is_password_change_blocked(user):
    start = _window_start(settings.LOGIN_FAILURE_WINDOW_SECONDS)
    return PasswordChangeAttempt.objects.filter(
        user=user, created_at__gte=start
    ).count() >= settings.PASSWORD_CHANGE_MAX_FAILURES


def record_password_change_failure(user):
    PasswordChangeAttempt.objects.create(user=user)


def clear_password_change_failures(user):
    PasswordChangeAttempt.objects.filter(user=user).delete()