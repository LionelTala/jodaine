<?php

namespace App\Services;

use App\Models\StockMovement;
use App\Models\User;

class StockPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canViewStock(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.view');
    }

    public function canReceive(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.receive');
    }

    public function canIssue(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.issue');
    }

    public function canAdjust(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.adjust');
    }

    public function canViewHistory(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.history');
    }

    public function canChangeThresholds(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'stock.thresholds');
    }

    public function canAccessDepot(User $user, int $depotId): bool
    {
        if ($user->isAdmin()) return true;
        return (int) $user->depot_id === $depotId;
    }
}