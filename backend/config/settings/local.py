from .base import *  # noqa

DEBUG = True

SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False

CORS_ALLOWED_ORIGINS = ["http://localhost:4200", "http://192.168.1.123:4200"]
CSRF_TRUSTED_ORIGINS = ["http://localhost:4200", "http://192.168.1.123:4200"]