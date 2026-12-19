<?php

namespace App\Services;

use App\Models\User;

class ProcurementPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canCreate(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'procurement.create');
    }
}