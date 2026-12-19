<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Depot;
use App\Services\DashboardService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function __construct(private DashboardService $service) {}

    public function summary(Request $request): JsonResponse
    {
        if (! $request->user()) {
            throw new ApiError('not_authenticated', 401);
        }

        $user = $request->user();
        $depotId = $this->resolveDepotIdOptional($request, $user);

        $period = (string) $request->query('period', 'today');
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        $data = $this->service->buildSummary($user, $depotId, $period, $dateFrom, $dateTo);
        return response()->json($data);
    }

    /**
     * Resout le depot :
     *  - EMPLOYEE : son depot (force)
     *  - ADMIN : ?depot=ID optionnel -> si absent, mode GLOBAL (null)
     */
    private function resolveDepotIdOptional(Request $request, $user): ?int
    {
        if (! $user->isAdmin()) {
            if (! $user->depot_id) {
                throw new ApiError('permission_denied', 403);
            }
            return (int) $user->depot_id;
        }
        $depotId = $request->query('depot');
        if (! $depotId || ! is_numeric($depotId)) {
            return null; // mode global
        }
        $depot = Depot::find((int) $depotId);
        if (! $depot) {
            throw new ApiError('not_found', 404);
        }
        return (int) $depot->id;
    }
}