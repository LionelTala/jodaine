<?php

namespace App\Services;

use App\Models\Order;
use App\Models\User;

class OrderPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canView(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'orders.view');
    }

    public function canCreate(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'orders.create');
    }

    public function canCancel(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'orders.cancel');
    }

    public function canPay(User $user): bool
    {
        if ($user->isAdmin()) return true;
        return $this->registry->userHasPermission($user, 'orders.pay');
    }

    public function canAccessOrder(User $user, Order $order): bool
    {
        if ($user->isAdmin()) return true;
        return (int) $user->depot_id === $order->depot_id;
    }
}