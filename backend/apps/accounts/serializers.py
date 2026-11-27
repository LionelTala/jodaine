from rest_framework import serializers

from apps.accounts.models import User
from apps.accounts.policies import get_user_permissions


class UserOutSerializer(serializers.ModelSerializer):
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "email", "first_name", "last_name", "role", "permissions"]

    def get_permissions(self, obj):
        return get_user_permissions(obj)


class LoginSerializer(serializers.Serializer):
    identifier = serializers.CharField(allow_blank=False, trim_whitespace=True)
    password = serializers.CharField(allow_blank=False, write_only=True)


class PasswordChangeSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True)
    new_password_confirm = serializers.CharField(write_only=True)


class PasswordResetSerializer(serializers.Serializer):
    new_password = serializers.CharField(write_only=True)
    new_password_confirm = serializers.CharField(write_only=True)