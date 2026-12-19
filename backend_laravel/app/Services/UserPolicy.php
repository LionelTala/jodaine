<?php

namespace App\Services;

use App\Models\User;

class UserPolicy
{
    private const ACTIONS = ['view', 'edit', 'toggle_active', 'change_role', 'reset_password', 'manage_permissions'];

    public function canManage(?User $actor, ?User $target, string $action): bool
    {
        if (! in_array($action, self::ACTIONS, true)) return false;
        if (! $actor || ! $target) return false;
        if (! $actor->is_active) return false;
        if (! $actor->isAdmin()) return false;

        if ($target->role === User::ROLE_SUPER_ADMIN) return $action === 'view';
        if ($actor->id === $target->id) return $action === 'view';

        if ($actor->role === User::ROLE_SUPER_ADMIN) {
            if ($target->role === User::ROLE_ADMIN) {
                return in_array($action, ['view', 'edit', 'toggle_active', 'change_role', 'reset_password'], true);
            }
            if ($target->role === User::ROLE_EMPLOYEE) return true;
            return false;
        }
        if ($actor->role === User::ROLE_ADMIN) {
            if ($target->role === User::ROLE_ADMIN) return $action === 'view';
            if ($target->role === User::ROLE_EMPLOYEE) {
                return in_array($action, ['view', 'edit', 'toggle_active', 'reset_password', 'manage_permissions'], true);
            }
            return false;
        }
        return false;
    }

    public function canResetPassword(User $actor, User $target): bool
    {
        return $this->canManage($actor, $target, 'reset_password');
    }

    /**
     * Accès à un dépôt : ADMIN+ = toujours, EMPLOYEE = son dépôt uniquement.
     */
    public function canAccessDepot(?User $actor, ?int $depotId): bool
    {
        if (! $actor || ! $actor->is_active) return false;
        return $actor->hasDepotAccess($depotId);
    }

    /**
     * Gestion CRUD des dépôts : ADMIN+ uniquement.
     */
    public function canManageDepots(?User $actor): bool
    {
        return $actor !== null && $actor->is_active && $actor->isAdmin();
    }

    /**
     * Seul SUPER_ADMIN peut supprimer un dépôt.
     */
    public function canDeleteDepot(?User $actor): bool
    {
        return $actor !== null && $actor->is_active && $actor->role === User::ROLE_SUPER_ADMIN;
    }
}