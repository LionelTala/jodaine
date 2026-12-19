<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;

class User extends Authenticatable
{
    protected $table = 'accounts_user';
    protected $primaryKey = 'id';
    public $timestamps = false;
    protected $hidden = ['password'];
    protected $fillable = [
        'username', 'first_name', 'last_name', 'email',
        'password', 'role', 'is_active', 'is_staff', 'is_superuser',
        'date_joined', 'last_login', 'depot_id',
    ];
    protected $casts = [
        'is_active' => 'boolean',
        'is_staff' => 'boolean',
        'is_superuser' => 'boolean',
        'date_joined' => 'datetime',
        'last_login' => 'datetime',
    ];

    public const ROLE_SUPER_ADMIN = 'SUPER_ADMIN';
    public const ROLE_ADMIN = 'ADMIN';
    public const ROLE_EMPLOYEE = 'EMPLOYEE';

    public function extraPermissions()
    {
        return $this->hasMany(UserPermission::class, 'user_id');
    }

    public function depot()
    {
        return $this->belongsTo(Depot::class, 'depot_id');
    }

    public function isAdmin(): bool
    {
        return in_array($this->role, [self::ROLE_ADMIN, self::ROLE_SUPER_ADMIN], true);
    }

    /**
     * Vérifie que l'utilisateur a accès au dépôt demandé.
     * - ADMIN / SUPER_ADMIN : accès à tous les dépôts
     * - EMPLOYEE : uniquement son dépôt
     * - depotId === null : autorisé pour tous (vue "tous dépôts" côté admin)
     */
    public function hasDepotAccess(?int $depotId): bool
    {
        if ($this->isAdmin()) return true;
        if ($depotId === null) return false;
        return $this->depot_id === $depotId;
    }

    public function getAuthPassword()
    {
        return $this->password;
    }
}