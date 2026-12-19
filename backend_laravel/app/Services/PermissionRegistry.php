<?php

namespace App\Services;

use App\Models\User;

class PermissionRegistry
{
    private array $entries = [];

    public function register(string $code, string $label, string $module, string $moduleLabel, string $description = '', bool $base = false): void
    {
        if (! preg_match('/^[a-z][a-z_]*\.[a-z][a-z_]*$/', $code)) {
            throw new \InvalidArgumentException("Code de permission invalide : {$code}");
        }
        if (isset($this->entries[$code])) {
            throw new \InvalidArgumentException("Permission déjà enregistrée : {$code}");
        }
        $this->entries[$code] = [
            'code' => $code, 'label' => $label, 'description' => $description,
            'base' => $base, 'module' => $module, 'module_label' => $moduleLabel,
        ];
    }

    public function all(): array { return $this->entries; }
    public function get(string $code): ?array { return $this->entries[$code] ?? null; }

    public function baseCodes(): array
    {
        return array_keys(array_filter($this->entries, fn ($e) => $e['base']));
    }

    public function modules(): array
    {
        $grouped = [];
        foreach ($this->entries as $entry) {
            $key = $entry['module'];
            if (! isset($grouped[$key])) {
                $grouped[$key] = [
                    'module' => $key,
                    'module_label' => $entry['module_label'],
                    'permissions' => [],
                ];
            }
            $grouped[$key]['permissions'][] = [
                'code' => $entry['code'], 'label' => $entry['label'],
                'description' => $entry['description'], 'base' => $entry['base'],
            ];
        }
        foreach ($grouped as &$g) {
            usort($g['permissions'], fn ($a, $b) => strcmp($a['code'], $b['code']));
        }
        unset($g);
        usort($grouped, fn ($a, $b) => strcasecmp($a['module_label'], $b['module_label']));
        return $grouped;
    }

    public function effectivePermissions(?User $user): array
    {
        if (! $user || ! $user->is_active) return [];
        if (in_array($user->role, [User::ROLE_ADMIN, User::ROLE_SUPER_ADMIN], true)) {
            return array_values(array_map(fn ($c) => (string) $c, array_keys($this->entries)));
        }
        $base = $this->baseCodes();
        $extras = $user->extraPermissions()->pluck('code')->filter(fn ($c) => isset($this->entries[$c]))->all();
        $merged = array_unique(array_merge($base, $extras));
        sort($merged);
        return $merged;
    }

    public function userHasPermission(?User $user, string $code): bool
    {
        if (! $user || ! $user->is_active) return false;
        // ADMIN et SUPER_ADMIN : toutes les permissions, sans vérification
        if ($user->isAdmin()) return true;
        if (! isset($this->entries[$code])) return false;
        if (str_starts_with($code, 'banking.')) return false;
        if ($this->entries[$code]['base']) return true;
        return $user->extraPermissions()->where('code', $code)->exists();
    }
}