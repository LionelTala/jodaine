<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Http\Request;
use App\Services\GeoContextService;

class AuditService
{
    public function __construct(private GeoContextService $geo) {}

    public function log(
        string $action,
        ?User $actor = null,
        ?User $target = null,
        ?Request $request = null,
        array $details = []
    ): AuditLog {
        $ip = $request ? $this->clientIp($request) : null;
        $ua = $request ? substr((string) $request->header('User-Agent', ''), 0, 255) : '';

        if (isset($details['identifier'])) {
            $raw = $details['identifier'];
            unset($details['identifier']);
            if ($raw) {
                $details['identifier_hash'] = substr(hash('sha256', (string) $raw), 0, 12);
            }
        }

        $context = $request ? $this->geo->buildContext($request) : null;

        return AuditLog::create([
            'action' => $action,
            'actor_id' => $actor?->id,
            'actor_label' => $actor ? substr($actor->username, 0, 150) : '',
            'target_id' => $target?->id,
            'target_label' => $target ? substr($target->username, 0, 150) : '',
            'ip_address' => $ip,
            'user_agent' => $ua,
            'details' => $details,
            'context' => $context,
            'created_at' => now(),
        ]);
    }

    public function clientIp(Request $request): ?string
    {
        if (config('app.behind_proxy', false)) {
            $xff = $request->header('X-Forwarded-For');
            if ($xff) {
                $parts = array_filter(array_map('trim', explode(',', $xff)));
                return end($parts) ?: null;
            }
        }
        return $request->ip();
    }
}