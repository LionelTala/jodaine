<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\LoginAttempt;
use App\Models\PasswordChangeAttempt;
use App\Models\User;
use App\Services\AuditService;
use App\Services\PermissionRegistry;
use App\Services\UserPolicy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private PermissionRegistry $registry,
        private UserPolicy $policy,
    ) {}

    public function csrf(Request $request): JsonResponse
    {
        $token = $request->cookie('csrftoken') ?: Str::random(40);
        $this->setCsrfCookie($token);
        return response()->json(['csrfToken' => $token]);
    }

    public function login(Request $request): JsonResponse
    {
        $this->purgeOldAttempts();

        $identifierRaw = $request->input('identifier');
        $password = $request->input('password');
        $errors = [];
        if (! $identifierRaw || ! trim((string) $identifierRaw)) $errors['identifier'] = ['Ce champ est obligatoire.'];
        if (! $password) $errors['password'] = ['Ce champ est obligatoire.'];
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        $identifier = trim($identifierRaw);
        $identifierKey = strtolower($identifier);
        $ip = $this->audit->clientIp($request);

        if ($this->loginBlocked($identifierKey, $ip)) {
            $this->audit->log(AuditLog::ACTION_LOGIN_BLOCKED, null, null, $request, ['identifier' => $identifierKey]);
            throw new ApiError('too_many_attempts', 429, null, null, (int) config('auth.window', 900));
        }

        $user = $this->findUser($identifier);
        $valid = false;
        if ($user) {
            $valid = Hash::check($password, $user->password);
            if ($valid && ! $user->is_active) $valid = false;
        } else {
            Hash::make($password);
        }

        if (! $valid) {
            LoginAttempt::create(['identifier_key' => $identifierKey, 'ip_address' => $ip, 'created_at' => now()]);
            $this->audit->log(AuditLog::ACTION_LOGIN_FAILURE, null, null, $request, ['identifier' => $identifierKey]);
            throw new ApiError('invalid_credentials', 401);
        }

        $request->session()->regenerate();
        Auth::login($user);
        $user->last_login = now();
        $user->save();

        $csrf = Str::random(40);
        $this->setCsrfCookie($csrf);

        LoginAttempt::where('identifier_key', $identifierKey)->delete();
        $this->audit->log(AuditLog::ACTION_LOGIN_SUCCESS, $user, null, $request);

        return response()->json([
            'user' => $this->userOut($user),
            'csrfToken' => $csrf,
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        if ($request->user()) {
            $this->audit->log(AuditLog::ACTION_LOGOUT, $request->user(), null, $request);
            Auth::logout();
            $request->session()->invalidate();
        }
        return response()->json(null, 204);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json(['user' => $this->userOut($request->user())]);
    }

    public function passwordChange(Request $request): JsonResponse
    {
        $user = $request->user();
        if (PasswordChangeAttempt::where('user_id', $user->id)
                ->where('created_at', '>=', now()->subSeconds((int) config('auth.window', 900)))
                ->count() >= (int) config('auth.max_failures', 5)) {
            throw new ApiError('too_many_attempts', 429, null, null, (int) config('auth.window', 900));
        }

        $old = $request->input('old_password');
        $new = $request->input('new_password');
        $confirm = $request->input('new_password_confirm');
        $errors = [];
        if (! $old) $errors['old_password'] = ['Ce champ est obligatoire.'];
        if (! $new) $errors['new_password'] = ['Ce champ est obligatoire.'];
        if (! $confirm) $errors['new_password_confirm'] = ['Ce champ est obligatoire.'];
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        if (! Hash::check($old, $user->password)) {
            PasswordChangeAttempt::create(['user_id' => $user->id, 'created_at' => now()]);
            $this->audit->log(AuditLog::ACTION_PASSWORD_CHANGE_FAILURE, $user, null, $request);
            throw new ApiError('validation_error', 400, null, ['old_password' => ['Ancien mot de passe incorrect.']]);
        }
        if ($new !== $confirm) {
            throw new ApiError('validation_error', 400, null, ['new_password_confirm' => ['Les mots de passe ne correspondent pas.']]);
        }
        if (strlen($new) < 6) {
            throw new ApiError('validation_error', 400, null, ['new_password' => ['Ce mot de passe est trop court. Il doit contenir au moins 6 caractères.']]);
        }

        $user->password = Hash::make($new);
        $user->save();
        $request->session()->regenerate();
        PasswordChangeAttempt::where('user_id', $user->id)->delete();
        $this->audit->log(AuditLog::ACTION_PASSWORD_CHANGE_SUCCESS, $user, $user, $request);

        return response()->json(['detail' => 'Votre mot de passe a été modifié.']);
    }

    public function resetPassword(Request $request, int $userId): JsonResponse
    {
        $target = User::find($userId);
        if (! $target) throw new ApiError('not_found', 404);

        if (! $this->policy->canResetPassword($request->user(), $target)) {
            $this->audit->log(AuditLog::ACTION_PASSWORD_RESET_DENIED, $request->user(), $target, $request);
            throw new ApiError('permission_denied', 403);
        }

        $new = $request->input('new_password');
        $confirm = $request->input('new_password_confirm');
        $errors = [];
        if (! $new) $errors['new_password'] = ['Ce champ est obligatoire.'];
        if (! $confirm) $errors['new_password_confirm'] = ['Ce champ est obligatoire.'];
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        if ($new !== $confirm) {
            throw new ApiError('validation_error', 400, null, ['new_password_confirm' => ['Les mots de passe ne correspondent pas.']]);
        }
        if (strlen($new) < 6) {
            throw new ApiError('validation_error', 400, null, ['new_password' => ['Ce mot de passe est trop court. Il doit contenir au moins 6 caractères.']]);
        }

        $target->password = Hash::make($new);
        $target->save();

        PasswordChangeAttempt::where('user_id', $target->id)->delete();
        LoginAttempt::where('identifier_key', strtolower($target->username))->delete();
        if ($target->email) {
            LoginAttempt::where('identifier_key', strtolower($target->email))->delete();
        }
        $this->audit->log(AuditLog::ACTION_PASSWORD_RESET_SUCCESS, $request->user(), $target, $request);

        return response()->json(['detail' => "Le mot de passe de « {$target->username} » a été réinitialisé."]);
    }

    private function findUser(string $identifier): ?User
    {
        if (str_contains($identifier, '@')) {
            return User::whereRaw('LOWER(email) = ?', [strtolower($identifier)])->first();
        }
        return User::whereRaw('LOWER(username) = ?', [strtolower($identifier)])->first();
    }

    private function loginBlocked(string $identifierKey, ?string $ip): bool
    {
        $since = now()->subSeconds((int) config('auth.window', 900));
        $max = (int) config('auth.max_failures', 5);
        if (LoginAttempt::where('identifier_key', $identifierKey)->where('created_at', '>=', $since)->count() >= $max) return true;
        if ($ip && LoginAttempt::where('ip_address', $ip)->where('created_at', '>=', $since)->count() >= $max) return true;
        return false;
    }

    private function purgeOldAttempts(): void
    {
        $cutoff = now()->subDays(7);
        LoginAttempt::where('created_at', '<', $cutoff)->delete();
        PasswordChangeAttempt::where('created_at', '<', $cutoff)->delete();
    }

    private function userOut(User $user): array
    {
        $depot = $user->depot;
        return [
            'id' => $user->id,
            'username' => $user->username,
            'email' => $user->email,
            'first_name' => $user->first_name,
            'last_name' => $user->last_name,
            'role' => $user->role,
            'permissions' => $this->registry->effectivePermissions($user),
            'depot' => $depot ? [
                'id' => $depot->id,
                'code' => $depot->code,
                'name' => $depot->name,
            ] : null,
        ];
    }

    private function setCsrfCookie(string $token): void
    {
        cookie()->queue(cookie(
    'csrftoken',
    $token,
    60 * 24 * 7,
    '/',
    config('session.domain'),
    (bool) config('session.secure'),
    false, // HttpOnly = false pour qu'Angular puisse le lire
    false,
    config('session.same_site', 'lax')
));
    }
}