<?php

namespace App\Services;

use App\Models\User;

class InventoryPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canStart(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.inventory_start');
    }

    public function canValidate(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.inventory_validate');
    }

    public function canViewAny(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->canStart($user) || $this->canValidate($user)
            || $this->registry->userHasPermission($user, 'stock.history');
    }
}