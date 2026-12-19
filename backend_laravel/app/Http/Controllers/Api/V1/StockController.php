<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Depot;
use App\Models\Product;
use App\Models\StockLevel;
use App\Models\StockMovement;
use App\Services\AuditService;
use App\Services\StockPolicy;
use App\Services\StockService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class StockController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private StockPolicy $policy,
        private StockService $stock,
    ) {}

    // GET /stock/levels?depot=ID (obligatoire admin)
    public function levels(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = Product::query()
            ->with(['brand', 'category'])
            ->where('is_active', true);

        // Charger les StockLevel pour CE dépôt uniquement
        $query->leftJoin('stock_level', function ($join) use ($depotId) {
            $join->on('stock_level.product_id', '=', 'catalog_product.id')
                 ->where('stock_level.depot_id', '=', $depotId);
        })
        ->select('catalog_product.*', 'stock_level.bottles as level_bottles', 'stock_level.threshold_packs as level_threshold_packs')
        ->orderBy('catalog_product.name');

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            foreach (preg_split('/\s+/', $search) as $word) {
                if ($word === '') continue;
                $query->where(function ($q) use ($word) {
                    $q->where('catalog_product.name', 'like', "%{$word}%")
                      ->orWhere('catalog_product.reference', 'like', "%{$word}%")
                      ->orWhereHas('brand', fn ($b) => $b->where('name', 'like', "%{$word}%"));
                });
            }
        }
        foreach (['category' => 'category_id', 'brand' => 'brand_id'] as $param => $field) {
            $v = $request->query($param);
            if ($v && is_numeric($v)) $query->where("catalog_product.{$field}", (int) $v);
        }

        $count = (clone $query)->count();
        $page  = max(1, (int) $request->query('page', 1));
        $size  = max(1, min((int) $request->query('page_size', 20), 100));
        $rows  = $query->skip(($page - 1) * $size)->take($size)->get();

        $stateFilter = $request->query('state');
        $results = $rows->map(fn ($p) => $this->levelOut($p, $p->level_bottles ?? 0, $p->level_threshold_packs))->all();
        if ($stateFilter) {
            $results = array_values(array_filter($results, fn ($r) => $r['state'] === $stateFilter));
        }

        return response()->json([
            'count' => $stateFilter ? count($results) : $count,
            'page' => $page, 'page_size' => $size, 'results' => $results,
        ]);
    }

    // GET /stock/levels/{productId}?depot=ID (optionnel admin - le product porte son depot)
    public function levelDetail(Request $request, int $productId): JsonResponse
    {
        $this->requireView($request);
        $product = Product::with(['brand', 'category'])->find($productId);
        if (! $product) throw new ApiError('not_found', 404);

        $depotId = $this->resolveDepotIdOptional($request);
        if ($depotId === null) {
            // Le product porte son depot
            $depotId = $product->depot_id;
        } else {
            // Anti-cross-depot
            if ($product->depot_id !== $depotId) throw new ApiError('not_found', 404);
        }

        $level = StockLevel::where('depot_id', $depotId)->where('product_id', $product->id)->first();
        return response()->json($this->levelOut($product, $level?->bottles ?? 0, $level?->threshold_packs));
    }

    // PUT /stock/levels/{productId}/threshold?depot=ID
    public function threshold(Request $request, int $productId): JsonResponse
    {
        $this->requireThresholds($request);
        $product = Product::find($productId);
        if (! $product) throw new ApiError('not_found', 404);

        $depotId = $this->resolveDepotId($request);
        if (! $this->policy->canAccessDepot($request->user(), $depotId)) throw new ApiError('permission_denied', 403);
        if ($product->depot_id !== $depotId) throw new ApiError('not_found', 404);

        $threshold = $request->input('threshold_packs');
        if ($threshold !== null) {
            $threshold = (int) $threshold;
            if ($threshold < 1) {
                throw new ApiError('validation_error', 400, null, ['threshold_packs' => ['La valeur doit être supérieure ou égale à 1.']]);
            }
        }

        $level = $this->stock->getOrCreateLevel($depotId, $product->id);
        $old = $level->threshold_packs;
        $level->threshold_packs = $threshold;
        $level->updated_at = now();
        $level->save();

        $this->audit->log('stock_threshold_changed', $request->user(), null, $request,
            ['product_id' => $product->id, 'depot_id' => $depotId, 'old' => $old, 'new' => $threshold]);

        return response()->json($this->levelOut($product, $level->bottles, $level->threshold_packs));
    }

    // GET /stock/alerts?depot=ID
    public function alerts(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $products = Product::with(['brand', 'category'])
            ->where('is_active', true)
            ->get()
            ->filter(fn (Product $p) => $p->depot_id === $depotId);

        $results = [];
        foreach ($products as $p) {
            $level = StockLevel::where('depot_id', $depotId)->where('product_id', $p->id)->first();
            $out = $this->levelOut($p, $level?->bottles ?? 0, $level?->threshold_packs);
            if (in_array($out['state'], ['RUPTURE', 'CRITICAL', 'LOW'], true)) {
                $results[] = $out;
            }
        }
        $order = ['RUPTURE' => 0, 'CRITICAL' => 1, 'LOW' => 2];
        usort($results, fn ($a, $b) => [$order[$a['state']], $a['product']['name']] <=> [$order[$b['state']], $b['product']['name']]);

        $count = count($results);
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $start = ($page - 1) * $size;

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => array_slice($results, $start, $size),
        ]);
    }

    // GET /stock/summary?depot=ID
    public function summary(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $products = Product::where('is_active', true)->where('depot_id', $depotId)->get();
        $counts = ['NORMAL' => 0, 'LOW' => 0, 'CRITICAL' => 0, 'RUPTURE' => 0, 'NOT_CONFIGURED' => 0];
        $total = 0;
        foreach ($products as $p) {
            $total++;
            $level = StockLevel::where('depot_id', $depotId)->where('product_id', $p->id)->first();
            [$state] = $this->stock->stockState($level?->bottles ?? 0, $level?->threshold_packs, $p->units_per_pack);
            $counts[$state]++;
        }
        return response()->json(['total_products' => $total, 'counts' => $counts]);
    }

    // POST /stock/receipts
    public function receipts(Request $request): JsonResponse
    {
        $this->requireReceive($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $product = $this->resolveProduct($request->input('product'), $depotId);

        $packs = (int) $request->input('packs', 0);
        $reason = (string) $request->input('reason', '');

        $mv = $this->stock->receive($product, $depotId, $packs, $reason, $request->user()->id);
        $this->audit->log('stock_receipt', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'product_id' => $product->id, 'depot_id' => $depotId, 'bottles_delta' => $mv->bottles_delta]);

        return response()->json($this->movementOut($mv->fresh(['product', 'createdBy'])), 201);
    }

    // POST /stock/issues
    public function issues(Request $request): JsonResponse
    {
        $this->requireIssue($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $product = $this->resolveProduct($request->input('product'), $depotId);

        $kind = (string) $request->input('kind');
        $packs = (int) $request->input('packs', 0);
        $bottles = (int) $request->input('bottles', 0);
        $reason = (string) $request->input('reason', '');

        $mv = $this->stock->issue($product, $depotId, $kind, $packs, $bottles, $reason, $request->user()->id);
        $this->audit->log('stock_issue', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'product_id' => $product->id, 'depot_id' => $depotId, 'bottles_delta' => $mv->bottles_delta]);

        return response()->json($this->movementOut($mv->fresh(['product', 'createdBy'])), 201);
    }

    // POST /stock/opening
    public function opening(Request $request): JsonResponse
    {
        $this->requireAdjust($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $product = $this->resolveProduct($request->input('product'), $depotId);

        $packs = (int) $request->input('packs', 0);
        $bottles = (int) $request->input('bottles', 0);

        $mv = $this->stock->opening($product, $depotId, $packs, $bottles, $request->user()->id);
        $this->audit->log('stock_opening', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'depot_id' => $depotId]);

        return response()->json($this->movementOut($mv->fresh(['product', 'createdBy'])), 201);
    }

    // POST /stock/adjustments
    public function adjustments(Request $request): JsonResponse
    {
        $this->requireAdjust($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $product = $this->resolveProduct($request->input('product'), $depotId);

        $direction = (string) $request->input('direction');
        $packs = (int) $request->input('packs', 0);
        $bottles = (int) $request->input('bottles', 0);
        $reason = (string) $request->input('reason', '');

        $mv = $this->stock->adjust($product, $depotId, $direction, $packs, $bottles, $reason, $request->user()->id);
        $this->audit->log('stock_adjust', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'depot_id' => $depotId]);

        return response()->json($this->movementOut($mv->fresh(['product', 'createdBy'])), 201);
    }

    // POST /stock/movements/{id}/reverse
    public function reverse(Request $request, int $movementId): JsonResponse
    {
        $this->requireAdjust($request);
        $movement = StockMovement::find($movementId);
        if (! $movement) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessDepot($request->user(), $movement->depot_id)) {
            throw new ApiError('not_found', 404);
        }
        $reason = (string) $request->input('reason', '');
        $mv = $this->stock->reverseMovement($movement, $reason, $request->user()->id);
        $this->audit->log('stock_reverse', $request->user(), null, $request,
            ['movement_id' => $mv->id, 'reverses' => $movement->id]);

        return response()->json($this->movementOut($mv->fresh(['product', 'createdBy'])), 201);
    }

    // GET /stock/movements?depot=ID
    public function movements(Request $request): JsonResponse
    {
        $this->requireHistory($request);
        $depotId = $this->resolveDepotId($request);

        $query = StockMovement::query()
            ->with(['product', 'createdBy'])
            ->where('depot_id', $depotId)
            ->orderByDesc('created_at')->orderByDesc('id');

        foreach (['product' => 'product_id', 'kind' => 'kind'] as $param => $field) {
            $v = $request->query($param);
            if ($v) $query->where($field, $v);
        }
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        if ($uid = $request->query('user')) {
            if (is_numeric($uid)) $query->where('created_by_id', (int) $uid);
        }

        $count = (clone $query)->count();
        $page  = max(1, (int) $request->query('page', 1));
        $size  = max(1, min((int) $request->query('page_size', 20), 100));
        $rows  = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (StockMovement $m) => $this->movementOut($m))->all(),
        ]);
    }

    // ---------- Helpers ----------

    private function requireView(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canViewStock($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireReceive(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canReceive($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireIssue(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canIssue($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireAdjust(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canAdjust($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireHistory(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canViewHistory($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireThresholds(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canChangeThresholds($request->user())) throw new ApiError('permission_denied', 403);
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
                ['depot' => ['Le paramètre « depot » est obligatoire pour un administrateur.']]);
        }
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    private function resolveDepotIdOptional(Request $request): ?int
    {
        $user = $request->user();
        if (! $user->isAdmin()) {
            if (! $user->depot_id) throw new ApiError('permission_denied', 403);
            return (int) $user->depot_id;
        }
        $depotId = $request->query('depot');
        if (! $depotId || ! is_numeric($depotId)) return null;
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
                ['depot_id' => ['Le champ « depot_id » est obligatoire pour un administrateur.']]);
        }
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    private function resolveProduct($productId, int $depotId): Product
    {
        if (! $productId || ! is_numeric($productId)) {
            throw new ApiError('validation_error', 400, null, ['product' => ['Produit invalide.']]);
        }
        $product = Product::find((int) $productId);
        if (! $product) {
            throw new ApiError('validation_error', 400, null, ['product' => ['Produit inconnu.']]);
        }
        if ($product->depot_id !== $depotId) {
            throw new ApiError('not_found', 404);
        }
        return $product;
    }

    private function levelOut(Product $p, int $bottles, ?int $threshold): array
    {
        $stock = $this->stock->describeStock($bottles, $p->units_per_pack, $p->packaging_type);
        [$state, $stateLabel] = $this->stock->stockState($bottles, $threshold, $p->units_per_pack);

        return [
            'product' => [
                'id' => $p->id, 'reference' => $p->reference, 'name' => $p->name,
                'brand_name' => $p->brand?->name,
                'category_name' => $p->category?->name,
                'packaging_type' => $p->packaging_type,
                'pack_label' => $p->pack_label,
                'units_per_pack' => $p->units_per_pack,
                'volume_label' => Product::formatVolume($p->volume_cl),
                'is_active' => (bool) $p->is_active,
            ],
            'stock' => $stock,
            'threshold_packs' => $threshold,
            'state' => $state,
            'state_label' => $stateLabel,
        ];
    }

    private function movementOut(StockMovement $mv): array
    {
        $product = $mv->product;
        $labels = StockMovement::kindLabels();
        $qty = abs($mv->bottles_delta);
        $qtyDesc = $this->stock->describeStock($qty, $mv->units_per_pack, $product->packaging_type);
        $balanceDesc = $this->stock->describeStock($mv->balance_after, $mv->units_per_pack, $product->packaging_type);

        return [
            'id' => $mv->id,
            'created_at' => $mv->created_at?->toIso8601String(),
            'kind' => $mv->kind,
            'kind_label' => $labels[$mv->kind] ?? $mv->kind,
            'product' => [
                'id' => $product->id,
                'reference' => $product->reference,
                'name' => $product->name,
                'pack_label' => $product->pack_label,
            ],
            'bottles_delta' => $mv->bottles_delta,
            'quantity' => $qtyDesc,
            'balance_after' => $balanceDesc,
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
}