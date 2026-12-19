<?php

namespace App\Services;

use App\Models\User;

class EmptiesPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canView(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.empties_view');
    }

    public function canManage(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.empties_manage');
    }
}