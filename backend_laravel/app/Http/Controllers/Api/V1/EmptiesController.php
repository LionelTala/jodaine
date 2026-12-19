<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Brand;
use App\Models\Depot;
use App\Models\EmptyCount;
use App\Models\EmptyLevel;
use App\Models\EmptyMovement;
use App\Services\AuditService;
use App\Services\EmptiesPolicy;
use App\Services\EmptiesService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class EmptiesController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private EmptiesPolicy $policy,
        private EmptiesService $empties,
    ) {}

    public function levels(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = Brand::query()->orderBy('name');
        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            foreach (preg_split('/\s+/', $search) as $word) {
                if ($word !== '') $query->where('name', 'like', "%{$word}%");
            }
        }
        $rows = $query->get();
        $brandIds = $rows->pluck('id')->all();

        $levels = EmptyLevel::where('depot_id', $depotId)->whereIn('brand_id', $brandIds)->get()->keyBy('brand_id');

        $results = $rows->map(function (Brand $b) use ($levels) {
            $level = $levels->get($b->id);
            return [
                'brand' => ['id' => $b->id, 'name' => $b->name, 'is_active' => (bool) $b->is_active],
                'bottles' => $level?->bottles ?? 0,
                'updated_at' => $level?->updated_at?->toIso8601String(),
            ];
        })->all();

        $count = count($results);
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $start = ($page - 1) * $size;

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => array_slice($results, $start, $size),
        ]);
    }

    public function opening(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $brand = $this->resolveBrand($request->input('brand'), $depotId);
        $bottles = (int) $request->input('bottles', 0);

        $mv = $this->empties->opening($depotId, $brand->id, $bottles, $request->user()->id);
        $this->audit->log('empties_opening', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'brand_id' => $brand->id, 'depot_id' => $depotId, 'bottles' => $bottles]);

        return response()->json($this->movementOut($mv->fresh(['brand', 'createdBy'])), 201);
    }

    public function returnsToSupplier(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $brand = $this->resolveBrand($request->input('brand'), $depotId);
        $bottles = (int) $request->input('bottles', 0);
        $reason = (string) $request->input('reason', '');

        $mv = $this->empties->returnedToSupplier($depotId, $brand->id, $bottles, $reason, $request->user()->id);
        $this->audit->log('empties_return_supplier', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'brand_id' => $brand->id, 'depot_id' => $depotId]);

        return response()->json($this->movementOut($mv->fresh(['brand', 'createdBy'])), 201);
    }

    public function breakage(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $brand = $this->resolveBrand($request->input('brand'), $depotId);
        $bottles = (int) $request->input('bottles', 0);
        $reason = (string) $request->input('reason', '');

        $mv = $this->empties->breakage($depotId, $brand->id, $bottles, $reason, $request->user()->id);
        $this->audit->log('empties_breakage', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'brand_id' => $brand->id, 'depot_id' => $depotId]);

        return response()->json($this->movementOut($mv->fresh(['brand', 'createdBy'])), 201);
    }

    public function adjustments(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $brand = $this->resolveBrand($request->input('brand'), $depotId);
        $direction = (string) $request->input('direction', '');
        $bottles = (int) $request->input('bottles', 0);
        $reason = (string) $request->input('reason', '');

        $mv = $this->empties->adjust($depotId, $brand->id, $direction, $bottles, $reason, $request->user()->id);
        $this->audit->log('empties_adjust', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'brand_id' => $brand->id, 'depot_id' => $depotId]);

        return response()->json($this->movementOut($mv->fresh(['brand', 'createdBy'])), 201);
    }

    public function reverse(Request $request, int $movementId): JsonResponse
    {
        $this->requireManage($request);
        $mv = EmptyMovement::find($movementId);
        if (! $mv) throw new ApiError('not_found', 404);
        if (! $this->canAccessDepot($request, $mv->depot_id)) throw new ApiError('not_found', 404);
        $reason = (string) $request->input('reason', '');
        $new = $this->empties->reverseMovement($mv, $reason, $request->user()->id);
        $this->audit->log('empties_reverse', $request->user(), null, $request,
            ['movement_id' => $new->id, 'reverses' => $mv->id]);

        return response()->json($this->movementOut($new->fresh(['brand', 'createdBy'])), 201);
    }

    public function movements(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = EmptyMovement::query()
            ->with(['brand', 'createdBy'])
            ->where('depot_id', $depotId)
            ->orderByDesc('created_at')->orderByDesc('id');

        foreach (['brand' => 'brand_id', 'kind' => 'kind'] as $param => $field) {
            $v = $request->query($param);
            if ($v) $query->where($field, $v);
        }
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (EmptyMovement $m) => $this->movementOut($m))->all(),
        ]);
    }

    public function counts(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = EmptyCount::query()
            ->with(['brand', 'countedBy'])
            ->where('depot_id', $depotId)
            ->orderByDesc('counted_at')->orderByDesc('id');

        if ($v = $request->query('brand')) $query->where('brand_id', $v);
        if (in_array($request->query('with_variance'), ['true', 'True', '1'], true)) {
            $query->where('variance_bottles', '!=', 0);
        }

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (EmptyCount $c) => $this->countOut($c))->all(),
        ]);
    }

    public function recordCount(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $brand = $this->resolveBrand($request->input('brand'), $depotId);
        $counted = (int) $request->input('counted_bottles', 0);
        $justification = (string) $request->input('justification', '');

        $count = $this->empties->recordCount($depotId, $brand->id, $counted, $justification, $request->user()->id);
        $this->audit->log('empties_count', $request->user(), null, $request,
            ['count_id' => $count->id, 'brand_id' => $brand->id, 'depot_id' => $depotId, 'variance' => $count->variance_bottles]);

        return response()->json($this->countOut($count->fresh(['brand', 'countedBy'])), 201);
    }

    public function dashboard(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $brands = Brand::orderBy('name')->get();
        $levels = EmptyLevel::where('depot_id', $depotId)->get()->keyBy('brand_id');

        $results = $brands->map(function (Brand $b) use ($levels) {
            return [
                'brand' => ['id' => $b->id, 'name' => $b->name, 'is_active' => (bool) $b->is_active],
                'total_empty_bottles' => $levels->get($b->id)?->bottles ?? 0,
            ];
        })->all();

        return response()->json(['brands' => $results]);
    }

    // ---------- Helpers ----------

    private function requireView(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canView($request->user())) throw new ApiError('permission_denied', 403);
    }

    private function requireManage(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canManage($request->user())) throw new ApiError('permission_denied', 403);
    }

    private function canAccessDepot(Request $request, int $depotId): bool
    {
        $user = $request->user();
        if ($user->isAdmin()) return true;
        return (int) $user->depot_id === $depotId;
    }

    private function resolveDepotId(Request $request): int
    {
        $user = $request->user();
        if (! $user->isAdmin()) {
            if (! $user->depot_id) throw new ApiError('permission_denied', 403);
            return (int) $user->depot_id;
        }
        $depotId = $request->query('depot');
        if (! $depotId || ! is_numeric($depotId)) {
            throw new ApiError('validation_error', 400, null,
                ['depot' => ['Le parametre depot est obligatoire pour un administrateur.']]);
        }
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    private function resolveDepotIdFromPayloadOrQuery(Request $request): int
    {
        $user = $request->user();
        if (! $user->isAdmin()) {
            if (! $user->depot_id) throw new ApiError('permission_denied', 403);
            return (int) $user->depot_id;
        }
        $depotId = $request->input('depot_id') ?? $request->query('depot');
        if (! $depotId || ! is_numeric($depotId)) {
            throw new ApiError('validation_error', 400, null,
                ['depot_id' => ['Le champ depot_id est obligatoire pour un administrateur.']]);
        }
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    private function resolveBrand($brandId, int $depotId): Brand
    {
        if (! $brandId || ! is_numeric($brandId)) {
            throw new ApiError('validation_error', 400, null, ['brand' => ['Marque invalide.']]);
        }
        $brand = Brand::find((int) $brandId);
        if (! $brand) {
            throw new ApiError('validation_error', 400, null, ['brand' => ['Marque inconnue.']]);
        }
        return $brand;
    }

    private function movementOut(EmptyMovement $mv): array
    {
        $labels = EmptyMovement::kindLabels();
        return [
            'id' => $mv->id,
            'created_at' => $mv->created_at?->toIso8601String(),
            'kind' => $mv->kind,
            'kind_label' => $labels[$mv->kind] ?? $mv->kind,
            'brand' => ['id' => $mv->brand->id, 'name' => $mv->brand->name],
            'bottles_delta' => $mv->bottles_delta,
            'balance_after' => $mv->balance_after,
            'reason' => $mv->reason,
            'source_type' => $mv->source_type,
            'source_id' => $mv->source_id,
            'reverses' => $mv->reverses_id,
            'created_by' => $mv->createdBy ? [
                'id' => $mv->createdBy->id,
                'username' => $mv->createdBy->username,
                'display_name' => trim($mv->createdBy->first_name . ' ' . $mv->createdBy->last_name) ?: $mv->createdBy->username,
            ] : null,
        ];
    }

    private function countOut(EmptyCount $cnt): array
    {
        $v = $cnt->variance_bottles;
        if ($v === 0) $label = 'Aucun ecart';
        elseif ($v > 0) $label = "{$v} bouteille" . ($v > 1 ? 's' : '') . ' en plus';
        else $label = abs($v) . ' bouteille' . (abs($v) > 1 ? 's' : '') . ' en moins';

        return [
            'id' => $cnt->id,
            'brand' => ['id' => $cnt->brand->id, 'name' => $cnt->brand->name],
            'theoretical_bottles' => $cnt->theoretical_bottles,
            'counted_bottles' => $cnt->counted_bottles,
            'variance_bottles' => $v,
            'variance_label' => $label,
            'justification' => $cnt->justification,
            'movement' => $cnt->movement_id,
            'counted_by' => $cnt->countedBy ? [
                'id' => $cnt->countedBy->id,
                'username' => $cnt->countedBy->username,
            ] : null,
            'counted_at' => $cnt->counted_at?->toIso8601String(),
        ];
    }
}