<?php

namespace App\Services;

use App\Models\BankTransaction;
use App\Models\User;

class BankPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canView(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'banking.view');
    }

    public function canCreate(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'banking.create');
    }

    public function canCancel(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'banking.cancel');
    }

    public function canManageAccount(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'banking.manage_account');
    }

    public function canAccessTransaction(User $user, BankTransaction $t): bool
    {
        if ($user->isAdmin()) return true;
        return (int) $user->depot_id === $t->depot_id;
    }
}