<?php

namespace App\Services;

use App\Models\CashMovement;
use App\Models\User;

class CashPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canView(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'cash.view');
    }

    public function canManage(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'cash.manage');
    }

    public function canCancel(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'cash.cancel');
    }

    public function canAccessMovement(User $user, CashMovement $m): bool
    {
        if ($user->isAdmin()) return true;
        return (int) $user->depot_id === $m->depot_id;
    }
}