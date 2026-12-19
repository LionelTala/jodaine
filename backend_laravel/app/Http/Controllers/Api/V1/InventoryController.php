<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Depot;
use App\Models\Inventory;
use App\Models\InventoryLine;
use App\Models\Product;
use App\Models\StockLevel;
use App\Services\AuditService;
use App\Services\InventoryPolicy;
use App\Services\InventoryService;
use App\Services\StockService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class InventoryController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private InventoryPolicy $policy,
        private InventoryService $inventory,
        private StockService $stock,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->requireViewAny($request);
        $depotId = $this->resolveDepotId($request);

        $query = Inventory::query()
            ->with(['category', 'createdBy'])
            ->where('depot_id', $depotId)
            ->orderByDesc('created_at')->orderByDesc('id');

        if ($s = $request->query('status')) $query->where('status', $s);

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (Inventory $i) => $this->inventoryOut($i))->all(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->requireStart($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);

        $categoryId = $request->input('category');
        if ($categoryId !== null && $categoryId !== '') {
            if (! Category::find($categoryId)) {
                throw new ApiError('validation_error', 400, null, ['category' => ['Categorie inconnue.']]);
            }
            $categoryId = (int) $categoryId;
        } else {
            $categoryId = null;
        }
        $note = (string) $request->input('note', '');

        $inv = $this->inventory->create($depotId, $categoryId, $note, $request->user()->id);
        $this->audit->log('inventory_created', $request->user(), null, $request,
            ['inventory_id' => $inv->id, 'reference' => $inv->reference, 'depot_id' => $depotId, 'lines' => $inv->lines->count()]);

        return response()->json($this->inventoryOut($inv->fresh(['category', 'createdBy'])), 201);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $this->requireViewAny($request);
        $inv = Inventory::with(['category', 'createdBy', 'submittedBy', 'validatedBy', 'cancelledBy'])->find($id);
        if (! $inv) throw new ApiError('not_found', 404);
        $this->assertCanAccess($request, $inv);
        return response()->json($this->inventoryOut($inv));
    }

    public function lines(Request $request, int $id): JsonResponse
    {
        $this->requireViewAny($request);
        $inv = Inventory::find($id);
        if (! $inv) throw new ApiError('not_found', 404);
        $this->assertCanAccess($request, $inv);

        $query = $inv->lines()->with(['product.brand', 'product.category', 'countedBy']);

        if ($s = trim((string) $request->query('search', ''))) {
            foreach (preg_split('/\s+/', $s) as $w) {
                if ($w !== '') {
                    $query->whereHas('product', function ($q) use ($w) {
                        $q->where('name', 'like', "%{$w}%")->orWhere('reference', 'like', "%{$w}%");
                    });
                }
            }
        }
        $state = $request->query('state');
        if ($state === 'counted') $query->whereNotNull('counted_at');
        elseif ($state === 'uncounted') $query->whereNull('counted_at');
        elseif ($state === 'variance') $query->where('variance_bottles', '!=', 0)->whereNotNull('variance_bottles');
        elseif ($state === 'excluded') $query->where('excluded', true);

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (InventoryLine $l) => $this->lineOut($l, $inv->depot_id))->all(),
        ]);
    }

    public function count(Request $request, int $id, int $lineId): JsonResponse
    {
        $this->requireStart($request);
        $inv = Inventory::find($id);
        if (! $inv) throw new ApiError('not_found', 404);
        $this->assertCanAccess($request, $inv);
        $line = InventoryLine::where('inventory_id', $inv->id)->find($lineId);
        if (! $line) throw new ApiError('not_found', 404);

        $packs = (int) $request->input('packs', 0);
        $bottles = (int) $request->input('bottles', 0);
        $justif = (string) $request->input('justification', '');

        $line = $this->inventory->countLine($line, $packs, $bottles, $justif, $request->user()->id);
        return response()->json($this->lineOut($line->fresh(['product.brand', 'product.category', 'countedBy']), $inv->depot_id));
    }

    public function exclude(Request $request, int $id, int $lineId): JsonResponse
    {
        return $this->toggleExclusion($request, $id, $lineId, true);
    }

    public function include(Request $request, int $id, int $lineId): JsonResponse
    {
        return $this->toggleExclusion($request, $id, $lineId, false);
    }

    private function toggleExclusion(Request $request, int $id, int $lineId, bool $exclude): JsonResponse
    {
        $this->requireStart($request);
        $inv = Inventory::find($id);
        if (! $inv) throw new ApiError('not_found', 404);
        $this->assertCanAccess($request, $inv);
        if (! in_array($inv->status, [Inventory::STATUS_DRAFT, Inventory::STATUS_IN_PROGRESS], true)) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Exclusion impossible dans cet etat.']]);
        }
        $line = InventoryLine::where('inventory_id', $inv->id)->find($lineId);
        if (! $line) throw new ApiError('not_found', 404);
        $line->excluded = $exclude;
        $line->save();
        return response()->json($this->lineOut($line->fresh(['product.brand', 'product.category', 'countedBy']), $inv->depot_id));
    }

    public function start(Request $request, int $id): JsonResponse { return $this->transition($request, $id, 'start'); }
    public function submit(Request $request, int $id): JsonResponse { return $this->transition($request, $id, 'submit'); }
    public function validateInv(Request $request, int $id): JsonResponse { return $this->transition($request, $id, 'validate'); }
    public function reopen(Request $request, int $id): JsonResponse { return $this->transition($request, $id, 'reopen'); }
    public function cancel(Request $request, int $id): JsonResponse { return $this->transition($request, $id, 'cancel'); }

    private function transition(Request $request, int $id, string $action): JsonResponse
    {
        if (in_array($action, ['validate', 'reopen'], true)) {
            $this->requireValidate($request);
        } elseif ($action === 'cancel') {
            if (! $this->policy->canStart($request->user()) && ! $this->policy->canValidate($request->user())) {
                throw new ApiError('permission_denied', 403);
            }
        } else {
            $this->requireStart($request);
        }

        $inv = Inventory::find($id);
        if (! $inv) throw new ApiError('not_found', 404);
        $this->assertCanAccess($request, $inv);

        $reason = (string) $request->input('reason', '');

        $inv = match($action) {
            'start' => $this->inventory->start($inv),
            'submit' => $this->inventory->submit($inv, $request->user()->id),
            'validate' => $this->inventory->validate($inv, $request->user()->id),
            'reopen' => $this->inventory->reopen($inv, $reason, $request->user()->id),
            'cancel' => $this->inventory->cancel($inv, $reason, $request->user()->id),
        };

        $this->audit->log("inventory_{$action}", $request->user(), null, $request,
            ['inventory_id' => $inv->id, 'reference' => $inv->reference, 'depot_id' => $inv->depot_id]);

        return response()->json($this->inventoryOut($inv->fresh(['category', 'createdBy', 'submittedBy', 'validatedBy', 'cancelledBy'])));
    }

    // ---------- Helpers ----------

    private function requireViewAny(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canViewAny($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireStart(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canStart($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireValidate(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canValidate($request->user())) throw new ApiError('permission_denied', 403);
    }

    private function assertCanAccess(Request $request, Inventory $inv): void
    {
        $user = $request->user();
        if ($user->isAdmin()) return;
        if ((int) $user->depot_id !== $inv->depot_id) throw new ApiError('not_found', 404);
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

    private function inventoryOut(Inventory $inv): array
    {
        $lines = $inv->lines()->get();
        $surplus = $lines->filter(fn ($l) => ! $l->excluded)->sum(fn ($l) => max($l->variance_bottles ?? 0, 0));
        $shortage = $lines->filter(fn ($l) => ! $l->excluded)->sum(fn ($l) => max(-($l->variance_bottles ?? 0), 0));
        $labels = Inventory::statusLabels();

        return [
            'id' => $inv->id,
            'reference' => $inv->reference,
            'depot_id' => $inv->depot_id,
            'status' => $inv->status,
            'status_label' => $labels[$inv->status] ?? $inv->status,
            'category' => $inv->category ? ['id' => $inv->category->id, 'name' => $inv->category->name] : null,
            'note' => $inv->note,
            'created_by' => $inv->createdBy ? $this->userOut($inv->createdBy) : null,
            'created_at' => $inv->created_at?->toIso8601String(),
            'submitted_by' => $inv->submittedBy ? $this->userOut($inv->submittedBy) : null,
            'submitted_at' => $inv->submitted_at?->toIso8601String(),
            'validated_by' => $inv->validatedBy ? $this->userOut($inv->validatedBy) : null,
            'validated_at' => $inv->validated_at?->toIso8601String(),
            'cancelled_by' => $inv->cancelledBy ? $this->userOut($inv->cancelledBy) : null,
            'cancelled_at' => $inv->cancelled_at?->toIso8601String(),
            'cancel_reason' => $inv->cancel_reason,
            'summary' => [
                'lines_total' => $lines->count(),
                'lines_excluded' => $lines->where('excluded', true)->count(),
                'lines_counted' => $lines->filter(fn ($l) => $l->is_counted)->count(),
                'lines_with_variance' => $lines->filter(fn ($l) => ! $l->excluded && $l->is_counted && ($l->variance_bottles ?? 0) !== 0)->count(),
                'surplus_bottles' => $surplus,
                'shortage_bottles' => $shortage,
            ],
        ];
    }

    private function lineOut(InventoryLine $line, int $depotId): array
    {
        $product = $line->product;
        $theoretical = null;
        if ($line->theoretical_bottles !== null) {
            $theoretical = $this->stock->describeStock($line->theoretical_bottles, $line->units_per_pack, $product->packaging_type);
        }
        $counted = null;
        if ($line->counted_total_bottles !== null) {
            $counted = $this->stock->describeStock($line->counted_total_bottles, $line->units_per_pack, $product->packaging_type);
        }
        $variance = null;
        if ($line->is_counted && $line->variance_bottles !== null) {
            $v = $line->variance_bottles;
            if ($v === 0) $variance = ['bottles' => 0, 'direction' => 'NONE', 'label' => 'Aucun ecart'];
            else {
                $dir = $v > 0 ? 'SURPLUS' : 'SHORTAGE';
                $qty = abs($v);
                $desc = $this->stock->describeStock($qty, $line->units_per_pack, $product->packaging_type);
                $suffix = $dir === 'SURPLUS' ? 'en plus' : 'en moins';
                $variance = ['bottles' => $v, 'direction' => $dir, 'label' => "{$desc['label']} {$suffix}"];
            }
        }
        return [
            'id' => $line->id,
            'product' => [
                'id' => $product->id, 'reference' => $product->reference, 'name' => $product->name,
                'brand_name' => $product->brand?->name,
                'pack_label' => $product->pack_label,
                'packaging_type' => $product->packaging_type,
                'units_per_pack' => $product->units_per_pack,
            ],
            'excluded' => (bool) $line->excluded,
            'counted' => $line->is_counted,
            'theoretical' => $theoretical,
            'counted_stock' => $counted,
            'variance' => $variance,
            'justification' => $line->justification,
            'counted_by' => $line->countedBy ? $this->userOut($line->countedBy) : null,
            'counted_at' => $line->counted_at?->toIso8601String(),
            'adjustment_movement' => $line->adjustment_movement_id,
        ];
    }

    private function userOut($u): array
    {
        return [
            'id' => $u->id,
            'username' => $u->username,
            'display_name' => trim($u->first_name . ' ' . $u->last_name) ?: $u->username,
        ];
    }
}