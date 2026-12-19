<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Depot;
use App\Models\User;
use App\Services\AuditService;
use App\Services\UserPolicy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DepotController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private UserPolicy $policy,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->requireAdmin($request);

        $query = Depot::query()->orderBy('name');

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                  ->orWhere('code', 'like', "%{$search}%");
            });
        }

        $count = (clone $query)->count();
        $page  = max(1, (int) $request->query('page', 1));
        $size  = max(1, min((int) $request->query('page_size', 20), 100));
        $rows  = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count,
            'page' => $page,
            'page_size' => $size,
            'results' => $rows->map(fn (Depot $d) => $this->toArray($d))->all(),
        ]);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $depot = Depot::find($id);
        if (! $depot) throw new ApiError('not_found', 404);

        if (! $this->policy->canAccessDepot($request->user(), $depot->id)) {
            throw new ApiError('permission_denied', 403);
        }

        return response()->json($this->toArray($depot));
    }

    public function store(Request $request): JsonResponse
    {
        if (! $this->policy->canManageDepots($request->user())) {
            throw new ApiError('permission_denied', 403);
        }

        $code = trim((string) $request->input('code', ''));
        $name = trim((string) $request->input('name', ''));
        $address = $request->input('address');

        $errors = [];
        if ($code === '') $errors['code'] = ['Ce champ est obligatoire.'];
        if ($name === '') $errors['name'] = ['Ce champ est obligatoire.'];
        if ($code !== '' && Depot::whereRaw('LOWER(code) = ?', [strtolower($code)])->exists()) {
            $errors['code'] = ['Ce code est déjà utilisé.'];
        }
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        $depot = Depot::create([
            'code' => $code,
            'name' => $name,
            'address' => $address,
            'created_by_id' => $request->user()->id,
        ]);

        $this->audit->log('depot_created', $request->user(), null, $request,
            ['depot_id' => $depot->id, 'code' => $depot->code]);

        return response()->json($this->toArray($depot), 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        if (! $this->policy->canManageDepots($request->user())) {
            throw new ApiError('permission_denied', 403);
        }

        $depot = Depot::find($id);
        if (! $depot) throw new ApiError('not_found', 404);

        $errors = [];

        if ($request->has('code')) {
            $code = trim((string) $request->input('code'));
            if ($code === '') $errors['code'] = ['Ce champ est obligatoire.'];
            elseif (Depot::whereRaw('LOWER(code) = ?', [strtolower($code)])->where('id', '!=', $depot->id)->exists()) {
                $errors['code'] = ['Ce code est déjà utilisé.'];
            } else $depot->code = $code;
        }
        if ($request->has('name')) {
            $name = trim((string) $request->input('name'));
            if ($name === '') $errors['name'] = ['Ce champ est obligatoire.'];
            else $depot->name = $name;
        }
        if ($request->has('address')) {
            $depot->address = $request->input('address');
        }

        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        $depot->save();

        $this->audit->log('depot_updated', $request->user(), null, $request,
            ['depot_id' => $depot->id]);

        return response()->json($this->toArray($depot));
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        if (! $this->policy->canDeleteDepot($request->user())) {
            throw new ApiError('permission_denied', 403);
        }

        $depot = Depot::find($id);
        if (! $depot) throw new ApiError('not_found', 404);

        // Bloqué si données liées (sera complété au fur et à mesure des modules)
        $linkedCounts = $this->countLinkedData($depot->id);
        $linked = array_filter($linkedCounts);
        if (! empty($linked)) {
            throw new ApiError(
                'conflict', 400,
                null,
                ['depot' => ['Impossible de supprimer ce dépôt : des données y sont rattachées.']]
            );
        }

        $depot->delete();

        $this->audit->log('depot_deleted', $request->user(), null, $request,
            ['depot_id' => $id, 'code' => $depot->code]);

        return response()->json(null, 204);
    }

    // ---------- Helpers ----------

    private function requireAdmin(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $request->user()->isAdmin()) throw new ApiError('permission_denied', 403);
    }

    private function toArray(Depot $d): array
    {
        return [
            'id' => $d->id,
            'code' => $d->code,
            'name' => $d->name,
            'address' => $d->address,
            'created_at' => $d->created_at?->toIso8601String(),
            'updated_at' => $d->updated_at?->toIso8601String(),
        ];
    }

    /**
     * Compte les données liées à un dépôt.
     * Complété au fur et à mesure de la migration des modules.
     * Retourne un tableau [table => count].
     */
    private function countLinkedData(int $depotId): array
    {
        // Pour l'instant : seul les users sont liés (colonne depot_id)
        return [
            'users' => User::where('depot_id', $depotId)->count(),
            // À ajouter quand les modules existeront :
            // 'products' => Product::where('depot_id', $depotId)->count(),
            // 'orders' => Order::where('depot_id', $depotId)->count(),
            // 'stock_items' => StockItem::where('depot_id', $depotId)->count(),
            // 'cash_movements' => CashMovement::where('depot_id', $depotId)->count(),
            // 'banking_transactions' => BankingTransaction::where('depot_id', $depotId)->count(),
        ];
    }
}