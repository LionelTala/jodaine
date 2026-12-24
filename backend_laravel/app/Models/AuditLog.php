<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class AuditLog extends Model
{
    protected $table = 'accounts_auditlog';
    public $timestamps = false;
    protected $fillable = [
        'action', 'actor_id', 'actor_label', 'target_id', 'target_label',
        'ip_address', 'user_agent', 'details', 'context', 'created_at',
    ];
    protected $casts = ['details' => 'array', 'context' => 'array', 'created_at' => 'datetime'];

    public const ACTION_LOGIN_SUCCESS = 'login_success';
    public const ACTION_LOGIN_FAILURE = 'login_failure';
    public const ACTION_LOGIN_BLOCKED = 'login_blocked';
    public const ACTION_LOGOUT = 'logout';
    public const ACTION_PASSWORD_CHANGE_SUCCESS = 'password_change_success';
    public const ACTION_PASSWORD_CHANGE_FAILURE = 'password_change_failure';
    public const ACTION_PASSWORD_RESET_SUCCESS = 'password_reset_success';
    public const ACTION_PASSWORD_RESET_DENIED = 'password_reset_denied';
    public const ACTION_USER_CREATE = 'user_create';
    public const ACTION_USER_EDIT = 'user_edit';
    public const ACTION_USER_ROLE_CHANGE = 'user_role_change';
    public const ACTION_USER_ACTIVATE = 'user_activate';
    public const ACTION_USER_DEACTIVATE = 'user_deactivate';
    public const ACTION_USER_PERMISSIONS_CHANGE = 'user_permissions_change';
}