from django.urls import path

from apps.accounts import user_views

urlpatterns = [
    path("users/", user_views.users_view, name="users-list"),
    path("users/<int:user_id>/", user_views.user_detail_view, name="users-detail"),
    path("users/<int:user_id>/activate/", user_views.user_activate_view, name="users-activate"),
    path("users/<int:user_id>/deactivate/", user_views.user_deactivate_view, name="users-deactivate"),
    path("users/<int:user_id>/permissions/", user_views.user_permissions_view, name="users-permissions"),
    path("permissions/", user_views.permissions_catalogue_view, name="permissions-catalogue"),
    path("audit/", user_views.audit_view, name="audit-list"),
]
