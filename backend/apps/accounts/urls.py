from django.urls import path

from apps.accounts import views

urlpatterns = [
    path("csrf/", views.csrf_view, name="auth-csrf"),
    path("login/", views.login_view, name="auth-login"),
    path("logout/", views.logout_view, name="auth-logout"),
    path("me/", views.me_view, name="auth-me"),
    path("password/change/", views.password_change_view, name="auth-password-change"),
    path("users/<int:user_id>/reset-password/", views.reset_password_view, name="auth-reset-password"),
]
