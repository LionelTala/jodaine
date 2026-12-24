<?php

namespace App\Services;

use Illuminate\Http\Request;

class GeoContextService
{
    /**
     * Construit le contexte depuis la requete : IP + device/browser/os.
     * Pas de geolocalisation IP.
     */
    public function buildContext(Request $request): array
    {
        $ip = $this->clientIp($request);
        $ua = (string) $request->header('User-Agent', '');

        return [
            'ip' => $ip,
            'device' => $this->parseDevice($ua),
            'browser' => $this->parseBrowser($ua),
            'os' => $this->parseOs($ua),
        ];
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

    private function parseDevice(string $ua): string
    {
        if ($ua === '') return 'Unknown';
        if (preg_match('/iPad/i', $ua)) return 'Tablet (iPad)';
        if (preg_match('/Tablet|PlayBook|Silk/i', $ua)) return 'Tablet';
        if (preg_match('/Mobile|Android.*Mobile|iPhone|iPod|Opera Mini|IEMobile|BlackBerry/i', $ua)) return 'Mobile';
        return 'Desktop';
    }

    private function parseBrowser(string $ua): string
    {
        if ($ua === '') return 'Unknown';
        if (preg_match('/Edg\/(\d+)/i', $ua, $m)) return "Edge {$m[1]}";
        if (preg_match('/OPR\/(\d+)/i', $ua, $m)) return "Opera {$m[1]}";
        if (preg_match('/Chrome\/(\d+)/i', $ua, $m)) return "Chrome {$m[1]}";
        if (preg_match('/Firefox\/(\d+)/i', $ua, $m)) return "Firefox {$m[1]}";
        if (preg_match('/Safari\/(\d+)/i', $ua, $m)) return "Safari {$m[1]}";
        return 'Other';
    }

    private function parseOs(string $ua): string
    {
        if ($ua === '') return 'Unknown';
        if (preg_match('/Windows NT 10\.0/i', $ua)) return 'Windows 10/11';
        if (preg_match('/Windows NT 6\.3/i', $ua)) return 'Windows 8.1';
        if (preg_match('/Windows NT 6\.1/i', $ua)) return 'Windows 7';
        if (preg_match('/Mac OS X/i', $ua)) return 'macOS';
        if (preg_match('/Android/i', $ua)) return 'Android';
        if (preg_match('/iPhone|iPad|iPod/i', $ua)) return 'iOS';
        if (preg_match('/Linux/i', $ua)) return 'Linux';
        return 'Other';
    }
}