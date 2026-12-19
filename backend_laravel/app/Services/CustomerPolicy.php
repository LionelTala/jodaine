<?php

namespace App\Services;

use App\Models\Customer;
use App\Models\User;

class CustomerPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canView(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'customers.view');
    }

    public function canManage(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'customers.manage');
    }

    public function canAccessCustomer(User $user, Customer $customer): bool
    {
        if ($user->isAdmin()) return true;
        return (int) $user->depot_id === $customer->depot_id;
    }
}