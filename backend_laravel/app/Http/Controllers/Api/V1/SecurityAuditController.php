<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\LoginAttempt;
use App\Services\SecurityAuditPolicy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SecurityAuditController extends Controller
{
    public function __construct(private SecurityAuditPolicy $policy) {}

    private function requireSuperAdmin(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canView($request->user())) throw new ApiError('permission_denied', 403);
    }

    public function security(Request $request): JsonResponse
    {
        $this->requireSuperAdmin($request);

        $query = AuditLog::query()
            ->whereIn('action', [
                'login_success', 'login_failure', 'login_blocked', 'logout',
                'password_change_success', 'password_change_failure',
                'password_reset_success', 'password_reset_denied',
            ])
            ->orderByDesc('created_at')->orderByDesc('id');

        $this->applyFilters($query, $request);
        return $this->paginate($query, $request);
    }

    public function loginAttempts(Request $request): JsonResponse
    {
        $this->requireSuperAdmin($request);

        $query = LoginAttempt::query()->orderByDesc('created_at')->orderByDesc('id');

        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        if ($ip = $request->query('ip')) $query->where('ip_address', $ip);
        if ($id = trim((string) $request->query('identifier', ''))) {
            $query->where('identifier_key', 'like', "%{$id}%");
        }

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (LoginAttempt $a) => [
                'id' => $a->id,
                'identifier_key' => $a->identifier_key,
                'ip_address' => $a->ip_address,
                'created_at' => $a->created_at?->toIso8601String(),
            ])->all(),
        ]);
    }

    public function activity(Request $request): JsonResponse
    {
        $this->requireSuperAdmin($request);

        $query = AuditLog::query()
            ->whereNotIn('action', [
                'login_success', 'login_failure', 'login_blocked', 'logout',
                'password_change_success', 'password_change_failure',
                'password_reset_success', 'password_reset_denied',
            ])
            ->orderByDesc('created_at')->orderByDesc('id');

        $this->applyFilters($query, $request);
        return $this->paginate($query, $request);
    }

    private function applyFilters($query, Request $request): void
    {
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        if ($act = $request->query('action')) $query->where('action', $act);
        if ($actor = $request->query('actor')) { if (is_numeric($actor)) $query->where('actor_id', (int) $actor); }
        if ($ip = $request->query('ip')) $query->where('ip_address', $ip);
        if ($s = trim((string) $request->query('search', ''))) {
            foreach (preg_split('/\s+/', $s) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('actor_label', 'like', "%{$w}%")
                      ->orWhere('target_label', 'like', "%{$w}%")
                      ->orWhere('action', 'like', "%{$w}%");
                });
            }
        }
    }

    private function paginate($query, Request $request): JsonResponse
    {
        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (AuditLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'actor' => $log->actor_id ? ['id' => $log->actor_id, 'username' => $log->actor_label] : null,
                'actor_label' => $log->actor_label,
                'target' => $log->target_id ? ['id' => $log->target_id, 'username' => $log->target_label] : null,
                'target_label' => $log->target_label,
                'ip_address' => $log->ip_address,
                'user_agent' => $log->user_agent,
                'details' => $log->details ?? [],
                'context' => $log->context ?? null,
                'created_at' => $log->created_at?->toIso8601String(),
            ])->all(),
        ]);
    }
}