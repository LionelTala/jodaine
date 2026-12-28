<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Depot;
use App\Services\FinanceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class FinanceController extends Controller
{
    public function __construct(private FinanceService $service) {}

    private function requireAdmin(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $request->user()->isAdmin()) throw new ApiError('permission_denied', 403);
    }

    private function resolveDepotIdOptional(Request $request): ?int
    {
        $depotId = $request->query('depot');
        if (! $depotId || ! is_numeric($depotId)) return null;
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    public function summary(Request $request): JsonResponse
    {
        $this->requireAdmin($request);
        $depotId = $this->resolveDepotIdOptional($request);

        $period = (string) $request->query('period', 'today');
        [$label, $df, $dt] = $this->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $data = $this->service->summary($depotId, $df, $dt);
        $data['period']['code'] = $period;
        $data['period']['label'] = $label;
        $data['depot_id'] = $depotId;
        $data['scope'] = $depotId === null ? 'GLOBAL' : 'DEPOT';

        return response()->json($data);
    }

    public function byProduct(Request $request): JsonResponse
    {
        $this->requireAdmin($request);
        $depotId = $this->resolveDepotIdOptional($request);

        $period = (string) $request->query('period', 'today');
        [, $df, $dt] = $this->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));

        $data = $this->service->byProduct($depotId, $df, $dt, $page, $size);
        return response()->json($data);
    }

    private function resolvePeriod(string $period, ?string $dateFrom, ?string $dateTo): array
    {
        $today = now()->toDateString();
        $df = $today; $dt = $today; $label = "Aujourd'hui";
        switch ($period) {
            case 'today': $label = "Aujourd'hui"; break;
            case 'yesterday': $df = now()->subDay()->toDateString(); $dt = $df; $label = 'Hier'; break;
            case 'this_week': $df = now()->startOfWeek()->toDateString(); $dt = $today; $label = 'Cette semaine'; break;
            case 'this_month': $df = now()->startOfMonth()->toDateString(); $dt = $today; $label = 'Ce mois'; break;
            case 'last_month':
                $first = now()->startOfMonth()->subDay();
                $df = $first->copy()->startOfMonth()->toDateString();
                $dt = $first->copy()->endOfMonth()->toDateString();
                $label = 'Mois precedent';
                break;
            case 'this_year': $df = now()->startOfYear()->toDateString(); $dt = $today; $label = 'Cette annee'; break;
            case 'custom':
                $label = 'Periode personnalisee';
                $df = $dateFrom ?: $today;
                $dt = $dateTo ?: $today;
                if ($df > $dt) { [$df, $dt] = [$dt, $df]; }
                break;
        }
        return [$label, $df, $dt];
    }

    public function evolution(Request $request): JsonResponse
    {
        $this->requireAdmin($request);
        $depotId = $this->resolveDepotIdOptional($request);

        $period = (string) $request->query('period', 'this_month');
        [$label, $df, $dt] = $this->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $granularity = (string) $request->query('granularity', 'day');
        if (! in_array($granularity, ['day', 'week', 'month'], true)) $granularity = 'day';

        $data = $this->service->evolution($depotId, $df, $dt, $granularity);
        $data['period']['code'] = $period;
        $data['period']['label'] = $label;
        $data['depot_id'] = $depotId;

        return response()->json($data);
    }
}