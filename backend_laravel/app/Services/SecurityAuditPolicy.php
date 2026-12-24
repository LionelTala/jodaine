<?php

namespace App\Services;

use App\Models\User;

class SecurityAuditPolicy
{
    public function canView(User $user): bool
    {
        return $user->role === User::ROLE_SUPER_ADMIN;
    }
}