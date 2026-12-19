<?php

namespace App\Services;

use App\Models\Product;
use App\Models\User;

class CatalogPolicy
{
    public function __construct(private PermissionRegistry $registry) {}

    public function canViewProducts(User $user): bool
    {
        return $this->registry->userHasPermission($user, 'products.view');
    }

    public function canManageProducts(User $user): bool
    {
        return $this->registry->userHasPermission($user, 'products.manage');
    }

    public function canAccessProduct(User $user, Product $product): bool
    {
        if ($user->isAdmin()) return true;
        return $user->depot_id === $product->depot_id;
    }
}