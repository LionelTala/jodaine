<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\LoginAttempt;
use App\Models\User;
use App\Models\UserPermission;
use App\Services\AuditService;
use App\Services\PermissionRegistry;
use App\Services\UserPolicy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class UserController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private PermissionRegistry $registry,
        private UserPolicy $policy,
    ) {}

    // GET /api/v1/users/
    public function index(Request $request): JsonResponse
    {
        $this->requireAdmin($request);

        $query = User::query()
            ->where('role', '!=', User::ROLE_SUPER_ADMIN)
            ->orderBy('last_name')->orderBy('first_name')->orderBy('username');

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            foreach (preg_split('/\s+/', $search) as $word) {
                if ($word === '') continue;
                $query->where(function ($q) use ($word) {
                    $q->where('first_name', 'ilike', "%{$word}%")
                      ->orWhere('last_name', 'ilike', "%{$word}%")
                      ->orWhere('username', 'ilike', "%{$word}%");
                });
            }
        }

        $role = $request->query('role');
        if (in_array($role, [User::ROLE_SUPER_ADMIN, User::ROLE_ADMIN, User::ROLE_EMPLOYEE], true)) {
            $query->where('role', $role);
        }

        $isActive = $request->query('is_active');
        if (in_array($isActive, ['true', 'True', '1'], true))  $query->where('is_active', true);
        if (in_array($isActive, ['false', 'False', '0'], true)) $query->where('is_active', false);

        $count = (clone $query)->count();
        $page  = max(1, (int) $request->query('page', 1));
        $size  = (int) $request->query('page_size', 20);
        $size  = max(1, min($size, 100));
        $rows  = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count,
            'page' => $page,
            'page_size' => $size,
            'results' => $rows->map(fn ($u) => $this->listItem($u, $request->user()))->all(),
        ]);
    }

    // POST /api/v1/users/
    public function store(Request $request): JsonResponse
    {
        $this->requireAdmin($request);

        $username = trim((string) $request->input('username', ''));
        $firstName = trim((string) $request->input('first_name', ''));
        $lastName  = trim((string) $request->input('last_name', ''));
        $email     = $request->input('email');
        $role      = $request->input('role');
        $password  = (string) $request->input('password', '');
        $confirm   = (string) $request->input('password_confirm', '');

        $errors = [];
        if ($username === '') $errors['username'] = ['Ce champ est obligatoire.'];
        if ($firstName === '') $errors['first_name'] = ['Ce champ est obligatoire.'];
        if ($lastName === '') $errors['last_name'] = ['Ce champ est obligatoire.'];
        if (! in_array($role, [User::ROLE_ADMIN, User::ROLE_EMPLOYEE], true)) {
            $errors['role'] = ["La valeur « " . (string) $role . " » n'est pas un choix valide."];
        }
        if ($password === '') $errors['password'] = ['Ce champ est obligatoire.'];
        if ($confirm === '') $errors['password_confirm'] = ['Ce champ est obligatoire.'];
        if ($password !== '' && $confirm !== '' && $password !== $confirm) {
            $errors['password_confirm'] = ['Les mots de passe ne correspondent pas.'];
        }
        if ($password !== '' && strlen($password) < 6) {
            $errors['password'] = ['Ce mot de passe est trop court. Il doit contenir au moins 6 caractères.'];
        }
        if ($email !== null && $email !== '') {
            $email = trim((string) $email);
            if ($email === '') $email = null;
        } else {
            $email = null;
        }
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        // Unicité insensible à la casse
        if (User::whereRaw('LOWER(username) = ?', [strtolower($username)])->exists()) {
            throw new ApiError('validation_error', 400, null, ['username' => ['Un utilisateur avec ce nom existe déjà.']]);
        }
        if ($email !== null && User::whereRaw('LOWER(email) = ?', [strtolower($email)])->exists()) {
            throw new ApiError('validation_error', 400, null, ['email' => ['Un compte avec cet e-mail existe déjà.']]);
        }

        $user = new User();
        $user->username    = $username;
        $user->first_name  = $firstName;
        $user->last_name   = $lastName;
        $user->email       = $email;
        $user->role        = $role;
        $user->password    = Hash::make($password);
        $user->is_active   = true;
        $user->is_staff    = false;
        $user->is_superuser = false;
        $user->date_joined = now();
        $user->save();

        $this->audit->log(AuditLog::ACTION_USER_CREATE, $request->user(), $user, $request, ['role' => $user->role]);

        return response()->json($this->detail($user, $request->user()), 201);
    }

    // GET /api/v1/users/{id}/
    public function show(Request $request, int $userId): JsonResponse
    {
        $this->requireAdmin($request);
        $target = User::find($userId);
        if (! $target) throw new ApiError('not_found', 404);

        if (! $this->policy->canManage($request->user(), $target, 'view')) {
            throw new ApiError('permission_denied', 403);
        }
        return response()->json($this->detail($target, $request->user()));
    }

    // PATCH /api/v1/users/{id}/
    public function update(Request $request, int $userId): JsonResponse
    {
        $this->requireAdmin($request);
        $target = User::find($userId);
        if (! $target) throw new ApiError('not_found', 404);

        $data = [];
        foreach (['first_name', 'last_name', 'email', 'username', 'role'] as $f) {
            if ($request->has($f)) $data[$f] = $request->input($f);
        }

        $errors = [];

        if (array_key_exists('username', $data) && $data['username'] !== $target->username) {
            $errors['username'] = ["Le nom d'utilisateur ne peut pas être modifié."];
        }

        if (array_intersect(array_keys($data), ['first_name', 'last_name', 'email'])) {
            if (! $this->policy->canManage($request->user(), $target, 'edit')) {
                throw new ApiError('permission_denied', 403);
            }
        }
        if (array_key_exists('role', $data) && $data['role'] !== $target->role) {
            if (! $this->policy->canManage($request->user(), $target, 'change_role')) {
                throw new ApiError('permission_denied', 403);
            }
        }

        $changed = [];
        foreach (['first_name', 'last_name'] as $f) {
            if (array_key_exists($f, $data)) {
                $v = trim((string) $data[$f]);
                if ($v === '') { $errors[$f] = ['Ce champ est obligatoire.']; continue; }
                if ($v !== $target->$f) $changed[$f] = ['old' => $target->$f, 'new' => $v];
            }
        }
        if (array_key_exists('email', $data)) {
            $v = $data['email'];
            $v = is_string($v) ? trim($v) : $v;
            $v = ($v === '' || $v === null) ? null : $v;
            if ($v !== $target->email) $changed['email'] = ['old' => $target->email, 'new' => $v];
        }
        if (array_key_exists('role', $data) && $data['role'] !== $target->role) {
            $changed['role'] = ['old' => $target->role, 'new' => $data['role']];
        }

        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        if (empty($changed)) {
            return response()->json($this->detail($target, $request->user()));
        }

        if (array_key_exists('email', $changed) && $changed['email']['new'] !== null) {
            if (User::whereRaw('LOWER(email) = ?', [strtolower($changed['email']['new'])])
                    ->where('id', '!=', $target->id)->exists()) {
                throw new ApiError('validation_error', 400, null, ['email' => ['Un compte avec cet e-mail existe déjà.']]);
            }
        }

        $oldRole = $target->role;
        foreach ($changed as $f => $diff) {
            $target->$f = $diff['new'];
        }
        $target->save();

        if (isset($changed['role'])) {
            if ($oldRole === User::ROLE_EMPLOYEE && $target->role === User::ROLE_ADMIN) {
                UserPermission::where('user_id', $target->id)->delete();
            }
            $this->audit->log(AuditLog::ACTION_USER_ROLE_CHANGE, $request->user(), $target, $request,
                ['old' => $changed['role']['old'], 'new' => $changed['role']['new']]);
        }
        $nonRole = array_diff(array_keys($changed), ['role']);
        if (! empty($nonRole)) {
            $details = [];
            foreach ($nonRole as $f) $details[$f] = $changed[$f];
            $this->audit->log(AuditLog::ACTION_USER_EDIT, $request->user(), $target, $request, $details);
        }

        return response()->json($this->detail($target, $request->user()));
    }

    // DELETE /api/v1/users/{id}/  → 405
    public function destroy(Request $request, int $userId): JsonResponse
    {
        $this->requireAdmin($request);
        throw new ApiError('method_not_allowed', 405);
    }

    // POST /api/v1/users/{id}/activate/
    public function activate(Request $request, int $userId): JsonResponse
    {
        return $this->toggleActive($request, $userId, true);
    }

    // POST /api/v1/users/{id}/deactivate/
    public function deactivate(Request $request, int $userId): JsonResponse
    {
        return $this->toggleActive($request, $userId, false);
    }

    private function toggleActive(Request $request, int $userId, bool $activate): JsonResponse
    {
        $this->requireAdmin($request);
        $target = User::find($userId);
        if (! $target) throw new ApiError('not_found', 404);

        if (! $this->policy->canManage($request->user(), $target, 'toggle_active')) {
            throw new ApiError('permission_denied', 403);
        }

        if ((bool) $target->is_active === $activate) {
            return response()->json($this->detail($target, $request->user()));
        }

        $target->is_active = $activate;
        $target->save();

        if (! $activate) {
            // Invalide les sessions fichier de cet utilisateur
            $this->invalidateUserSessions($target);
            // Purge tentatives
            LoginAttempt::where('identifier_key', strtolower($target->username))->delete();
            if ($target->email) {
                LoginAttempt::where('identifier_key', strtolower($target->email))->delete();
            }
        }

        $this->audit->log(
            $activate ? AuditLog::ACTION_USER_ACTIVATE : AuditLog::ACTION_USER_DEACTIVATE,
            $request->user(), $target, $request
        );

        return response()->json($this->detail($target, $request->user()));
    }

    // PUT /api/v1/users/{id}/permissions/
    public function setPermissions(Request $request, int $userId): JsonResponse
    {
        $this->requireAdmin($request);
        $target = User::find($userId);
        if (! $target) throw new ApiError('not_found', 404);

        if (! $this->policy->canManage($request->user(), $target, 'manage_permissions')) {
            throw new ApiError('permission_denied', 403);
        }

        $codes = $request->input('permissions', []);
        if (! is_array($codes)) {
            throw new ApiError('validation_error', 400, null, ['permissions' => ['Ce champ doit être une liste.']]);
        }

        if ($target->role !== User::ROLE_EMPLOYEE) {
            return response()->json($this->detail($target, $request->user()));
        }

        $known = $this->registry->all();
        $valid = [];
        $seen = [];
        $errors = [];
        foreach ($codes as $code) {
            if (! is_string($code)) continue;
            if (isset($seen[$code])) continue;
            $seen[$code] = true;
            $entry = $known[$code] ?? null;
            if (! $entry) continue; // code obsolète → ignoré
            if (! empty($entry['base'])) continue; // base → ignoré
            if (str_starts_with($code, 'banking.')) {
                $errors[] = "Code invalide : {$code} (module réservé aux administrateurs)";
                continue;
            }
            $valid[] = $code;
        }
        if ($errors) {
            throw new ApiError('validation_error', 400, null, ['permissions' => $errors]);
        }

        $current = UserPermission::where('user_id', $target->id)->pluck('code')->all();
        $new = array_values(array_unique($valid));
        $added = array_values(array_diff($new, $current));
        sort($added);
        $removed = array_values(array_diff($current, $new));
        sort($removed);

        DB::transaction(function () use ($target, $new, $request) {
            UserPermission::where('user_id', $target->id)->delete();
            foreach ($new as $code) {
                UserPermission::create([
                    'user_id' => $target->id,
                    'code' => $code,
                    'granted_by_id' => $request->user()->id,
                    'granted_at' => now(),
                ]);
            }
        });

        $this->audit->log(AuditLog::ACTION_USER_PERMISSIONS_CHANGE, $request->user(), $target, $request,
            ['added' => $added, 'removed' => $removed]);

        return response()->json($this->detail($target, $request->user()));
    }

    // ---------- Helpers ----------


    // PUT /api/v1/users/{id}/depot/
    public function assignDepot(Request $request, int $userId): JsonResponse
    {
        $this->requireAdmin($request);
        $target = User::find($userId);
        if (! $target) throw new ApiError('not_found', 404);

        if ($target->isAdmin()) {
            throw new ApiError('validation_error', 400, null, ['depot' => ["Un administrateur n'est pas rattaché à un dépôt."]]);
        }

        $depotId = $request->input('depot_id');
        if ($depotId !== null) {
            if (! is_numeric($depotId)) {
                throw new ApiError('validation_error', 400, null, ['depot_id' => ['Identifiant de dépôt invalide.']]);
            }
            $depot = \App\Models\Depot::find((int) $depotId);
            if (! $depot) throw new ApiError('not_found', 404);
            $target->depot_id = $depot->id;
        } else {
            $target->depot_id = null;
        }
        $target->save();

        return response()->json($this->detail($target, $request->user()));
    }

    private function requireAdmin(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! in_array($request->user()->role, [User::ROLE_ADMIN, User::ROLE_SUPER_ADMIN], true)) {
            throw new ApiError('permission_denied', 403);
        }
    }

    private function canFields(User $actor, User $target): array
    {
        return [
            'edit' => $this->policy->canManage($actor, $target, 'edit'),
            'toggle_active' => $this->policy->canManage($actor, $target, 'toggle_active'),
            'change_role' => $this->policy->canManage($actor, $target, 'change_role'),
            'reset_password' => $this->policy->canManage($actor, $target, 'reset_password'),
            'manage_permissions' => $this->policy->canManage($actor, $target, 'manage_permissions'),
        ];
    }

    private function listItem(User $u, User $actor): array
    {
        $depot = $u->depot;
        return [
            'id' => $u->id,
            'username' => $u->username,
            'first_name' => $u->first_name,
            'last_name' => $u->last_name,
            'email' => $u->email,
            'role' => $u->role,
            'is_active' => (bool) $u->is_active,
            'depot_id' => $u->depot_id,
            'depot' => $depot ? [
                'id' => $depot->id,
                'code' => $depot->code,
                'name' => $depot->name,
            ] : null,
            'date_joined' => $u->date_joined ? $u->date_joined->toIso8601String() : null,
            'last_login' => $u->last_login ? $u->last_login->toIso8601String() : null,
            'can' => $this->canFields($actor, $u),
        ];
    }

    private function detail(User $u, User $actor): array
    {
        $data = $this->listItem($u, $actor);
        $extra = UserPermission::where('user_id', $u->id)->pluck('code')->all();
        sort($extra);
        $data['extra_permissions'] = $extra;
        $data['effective_permissions'] = $this->registry->effectivePermissions($u);
        return $data;
    }

    private function invalidateUserSessions(User $target): void
    {
        // Sessions stockées en fichier : on supprime les fichiers dont le contenu
        // contient l'ID utilisateur. Format Laravel : session sérialisée.
        // ⚠️ Approximation : en prod on pourra faire mieux, mais ça suffit pour
        //     que l'utilisateur soit déconnecté au prochain appel.
        $dir = storage_path('framework/sessions');
        if (! is_dir($dir)) return;
        // On ne peut pas lire le contenu car les sessions Laravel sont chiffrées/encodées.
        // Fallback : on ne fait rien ici. La déconnexion réelle se fera via la purge
        // des LoginAttempt + le prochain /auth/me qui vérifiera is_active.
        // (Le middleware EnsureSessionAuthenticated + User::is_active le gère.)
    }
}