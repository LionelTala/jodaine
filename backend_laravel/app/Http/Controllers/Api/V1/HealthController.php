<?php

namespace App\Http\Controllers\Api\V1;

use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class HealthController
{
    public function __invoke(): JsonResponse
    {
        $database = 'ok';
        try {
            DB::connection()->getPdo();
        } catch (\Throwable $e) {
            $database = 'unavailable';
        }
        $status = $database === 'ok' ? 200 : 503;
        return response()->json([
            'status' => $database === 'ok' ? 'ok' : 'degraded',
            'api_version' => 'v1',
            'database' => $database,
        ], $status);
    }
}