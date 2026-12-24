<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Depot;
use App\Models\Product;
use App\Models\Subcategory;
use App\Services\AuditService;
use App\Services\CatalogPolicy;
use App\Services\CatalogService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ProductController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private CatalogPolicy $policy,
        private CatalogService $catalog,
    ) {}

    // GET /api/v1/catalog/products/?depot=ID (admin) ou sans (employé)
    public function index(Request $request): JsonResponse
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canViewProducts($request->user())) throw new ApiError('permission_denied', 403);

        $depotId = $this->resolveDepotId($request);

        $query = Product::query()
            ->with(['brand', 'category', 'subcategory'])
            ->where('depot_id', $depotId);

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            foreach (preg_split('/\s+/', $search) as $word) {
                if ($word === '') continue;
                $query->where(function ($q) use ($word) {
                    $q->where('name', 'like', "%{$word}%")
                      ->orWhere('reference', 'like', "%{$word}%")
                      ->orWhereHas('brand', fn ($b) => $b->where('name', 'like', "%{$word}%"));
                });
            }
        }
        foreach (['category' => 'category_id', 'subcategory' => 'subcategory_id', 'brand' => 'brand_id'] as $param => $field) {
            $val = $request->query($param);
            if ($val && is_numeric($val)) $query->where($field, (int) $val);
        }
        $isActive = $request->query('is_active');
        if (in_array($isActive, ['true', 'True', '1'], true)) $query->where('is_active', true);
        if (in_array($isActive, ['false', 'False', '0'], true)) $query->where('is_active', false);

        $ordering = $request->query('ordering', '');
        $allowed = ['name', '-name', 'reference', '-reference', 'sale_price_pack', '-sale_price_pack', '-created_at'];
        if (in_array($ordering, $allowed, true)) $query->orderBy($ordering);
        else $query->orderBy('name');

        $count = (clone $query)->count();
        $page  = max(1, (int) $request->query('page', 1));
        $size  = max(1, min((int) $request->query('page_size', 20), 100));
        $rows  = $query->skip(($page - 1) * $size)->take($size)->get();

        $includePurchase = $this->policy->canManageProducts($request->user());

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (Product $p) => $this->productOut($p, $includePurchase))->all(),
        ]);
    }

    // POST /api/v1/catalog/products/
    public function store(Request $request): JsonResponse
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canManageProducts($request->user())) throw new ApiError('permission_denied', 403);

        $depotId = $this->resolveDepotIdFromPayload($request);

        $data = $request->all();
        $errors = [];

        $name = preg_replace('/\s+/', ' ', trim((string) ($data['name'] ?? '')));
        if ($name === '') $errors['name'] = ['Ce champ est obligatoire.'];

        $brand = Brand::find($data['brand'] ?? 0);
        if (! $brand) $errors['brand'] = ['Marque inconnue.'];
        elseif (! $brand->is_active) $errors['brand'] = ['La marque est inactive.'];

        $category = Category::find($data['category'] ?? 0);
        if (! $category) $errors['category'] = ['Catégorie inconnue.'];
        elseif (! $category->is_active) $errors['category'] = ['La catégorie est inactive.'];

        $volumeCl = (int) ($data['volume_cl'] ?? 0);
        if ($volumeCl < 1) $errors['volume_cl'] = ['La contenance doit être supérieure ou égale à 1.'];

        $units = (int) ($data['units_per_pack'] ?? 0);
        if ($units < 2) $errors['units_per_pack'] = ['Le nombre de bouteilles doit être au moins 2.'];

        foreach (['purchase_price_pack', 'sale_price_pack', 'sale_price_unit'] as $f) {
            if ((int) ($data[$f] ?? 0) < 1) $errors[$f] = ['Ce champ doit être un entier positif.'];
        }
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        [$packagingType, $pkgErrors] = $this->catalog->resolvePackagingType($data['packaging_type'] ?? null, $category);
        if ($pkgErrors) throw new ApiError('validation_error', 400, null, $pkgErrors);

        $businessErrors = $this->catalog->validateBusiness($data, $packagingType);
        if ($businessErrors) throw new ApiError('validation_error', 400, null, $businessErrors);

        $emptyReturn = $data['empty_return_required'] ?? ($packagingType === Category::PACK_CRATE);

        // Signature unique dans le dépôt (validation en code)
        $exists = Product::where('depot_id', $depotId)
            ->where('category_id', $category->id)
            ->where('brand_id', $brand->id)
            ->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
            ->where('volume_cl', $volumeCl)
            ->where('units_per_pack', $units)
            ->exists();
        if ($exists) {
            throw new ApiError('validation_error', 400, null,
                ['__all__' => ['Un produit avec cette signature existe déjà dans ce dépôt.']]);
        }

        $product = DB::transaction(function () use ($request, $depotId, $name, $brand, $category, $volumeCl, $units, $packagingType, $data, $emptyReturn) {
            $reference = $this->catalog->nextReference($depotId, $category->code);
            $subcategory = Subcategory::forPrice($category->id, (int) $data['sale_price_pack'], $packagingType);

            $p = Product::create([
                'depot_id' => $depotId,
                'reference' => $reference,
                'name' => $name,
                'brand_id' => $brand->id,
                'volume_cl' => $volumeCl,
                'category_id' => $category->id,
                'packaging_type' => $packagingType,
                'subcategory_id' => $subcategory->id,
                'units_per_pack' => $units,
                'empty_return_required' => (bool) $emptyReturn,
                'purchase_price_pack' => (int) $data['purchase_price_pack'],
                'sale_price_pack' => (int) $data['sale_price_pack'],
                'sale_price_half_pack' => isset($data['sale_price_half_pack']) ? (int) $data['sale_price_half_pack'] : null,
                'sale_price_unit' => (int) $data['sale_price_unit'],
                'is_active' => (bool) ($data['is_active'] ?? true),
                'created_by_id' => $request->user()->id,
            ]);

            $this->catalog->createPriceVersion($p, $request->user()->id, (string) ($data['change_note'] ?? ''));
            $this->audit->log('product_created', $request->user(), null, $request,
                ['id' => $p->id, 'reference' => $p->reference, 'depot_id' => $depotId]);

            return $p;
        });

        return response()->json($this->productOut($product->fresh(['brand', 'category', 'subcategory', 'depot']), true), 201);
    }

    // GET /api/v1/catalog/products/{id}/
    // Pas de ?depot= : le produit porte son depot_id.
    // Anti-cross-depot :
    //   - EMPLOYEE ne peut voir que les produits de son dépôt
    //   - ADMIN voit tous les produits (tous dépôts confondus)
    public function show(Request $request, int $productId): JsonResponse
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canViewProducts($request->user())) throw new ApiError('permission_denied', 403);

        $product = Product::with(['brand', 'category', 'subcategory', 'depot'])->find($productId);
        if (! $product) throw new ApiError('not_found', 404);

        if (! $this->policy->canAccessProduct($request->user(), $product)) {
            throw new ApiError('not_found', 404);
        }

        return response()->json($this->productOut($product, $this->policy->canManageProducts($request->user())));
    }

    // PATCH /api/v1/catalog/products/{id}/
    public function update(Request $request, int $productId): JsonResponse
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canManageProducts($request->user())) throw new ApiError('permission_denied', 403);

        $depotId = $this->resolveDepotIdOptional($request);
        $product = Product::with(['brand', 'category', 'subcategory', 'depot'])->find($productId);
        if (! $product) throw new ApiError('not_found', 404);
        // Anti-cross-depot : si un depot est fourni, il doit correspondre
        if ($depotId !== null && $product->depot_id !== $depotId) {
            throw new ApiError('not_found', 404);
        }
        // Pour un EMPLOYEE, le produit doit appartenir a son depot
        if (! $request->user()->isAdmin() && $product->depot_id !== (int) $request->user()->depot_id) {
            throw new ApiError('not_found', 404);
        }

        $data = $request->all();
        if (isset($data['category']) && (int) $data['category'] !== $product->category_id) {
            throw new ApiError('validation_error', 400, null, ['category' => ['Ce champ ne peut pas être modifié.']]);
        }
        if (isset($data['reference']) && $data['reference'] !== $product->reference) {
            throw new ApiError('validation_error', 400, null, ['reference' => ['Ce champ ne peut pas être modifié.']]);
        }
        if (isset($data['packaging_type']) && $data['packaging_type'] !== $product->packaging_type) {
            throw new ApiError('validation_error', 400, null, ['packaging_type' => ['Ce champ ne peut pas être modifié.']]);
        }
        if ($product->has_stock_history) {
            if (isset($data['units_per_pack']) && (int) $data['units_per_pack'] !== $product->units_per_pack) {
                throw new ApiError('validation_error', 400, null,
                    ['units_per_pack' => ['Ce produit a déjà des mouvements de stock : ce champ ne peut plus être modifié.']]);
            }
            if (isset($data['empty_return_required']) && (bool) $data['empty_return_required'] !== $product->empty_return_required) {
                throw new ApiError('validation_error', 400, null,
                    ['empty_return_required' => ['Ce produit a déjà des mouvements de stock : ce champ ne peut plus être modifié.']]);
            }
        }

        $businessErrors = $this->catalog->validateBusiness($data, $product->packaging_type, $product);
        if ($businessErrors) throw new ApiError('validation_error', 400, null, $businessErrors);

        $priceFields = ['purchase_price_pack', 'sale_price_pack', 'sale_price_half_pack', 'sale_price_unit', 'units_per_pack'];
        $priceChanged = false;

        DB::transaction(function () use ($request, $product, $data, $priceFields, &$priceChanged) {
            foreach (['name', 'volume_cl', 'is_active', 'empty_return_required'] as $f) {
                if (array_key_exists($f, $data)) $product->$f = $f === 'name' ? preg_replace('/\s+/', ' ', trim((string) $data[$f])) : $data[$f];
            }
            if (array_key_exists('brand', $data)) {
                $brand = Brand::find($data['brand']);
                if (! $brand) throw new ApiError('validation_error', 400, null, ['brand' => ['Marque inconnue.']]);
                $product->brand_id = $brand->id;
            }
            foreach ($priceFields as $f) {
                if (array_key_exists($f, $data)) {
                    $newVal = $data[$f] === null ? null : (int) $data[$f];
                    if ($newVal !== $product->$f) $priceChanged = true;
                    $product->$f = $newVal;
                }
            }
            $product->save();

            // Si le prix de vente pack a changé → nouvelle sous-catégorie + version
            if ($priceChanged) {
                $sub = Subcategory::forPrice($product->category_id, $product->sale_price_pack, $product->packaging_type);
                $product->subcategory_id = $sub->id;
                $product->save();
                $this->catalog->createPriceVersion($product, $request->user()->id, (string) ($data['change_note'] ?? ''));
            }
            $this->audit->log('product_updated', $request->user(), null, $request,
                ['id' => $product->id, 'reference' => $product->reference]);
        });

        return response()->json($this->productOut($product->fresh(['brand', 'category', 'subcategory', 'depot']), true));
    }

    // GET /api/v1/catalog/products/{id}/price-history/
    // Pas de ?depot= : le produit porte son depot_id.
    // Anti-cross-depot via policy.
    public function priceHistory(Request $request, int $productId): JsonResponse
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canViewProducts($request->user())) throw new ApiError('permission_denied', 403);

        $product = Product::find($productId);
        if (! $product) throw new ApiError('not_found', 404);

        if (! $this->policy->canAccessProduct($request->user(), $product)) {
            throw new ApiError('not_found', 404);
        }

        $query = $product->versions()->with(['changedBy', 'subcategory'])->orderByDesc('effective_from')->orderByDesc('id');
        $count = (clone $query)->count();
        $page  = max(1, (int) $request->query('page', 1));
        $size  = max(1, min((int) $request->query('page_size', 20), 100));
        $rows  = $query->skip(($page - 1) * $size)->take($size)->get();

        $includePurchase = $this->policy->canManageProducts($request->user());

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn ($v) => [
                'id' => $v->id,
                'effective_from' => $v->effective_from?->toIso8601String(),
                'changed_by' => $v->changedBy ? [
                    'id' => $v->changedBy->id,
                    'username' => $v->changedBy->username,
                    'display_name' => trim($v->changedBy->first_name . ' ' . $v->changedBy->last_name) ?: $v->changedBy->username,
                ] : null,
                'purchase_price_pack' => $includePurchase ? $v->purchase_price_pack : null,
                'sale_price_pack' => $v->sale_price_pack,
                'sale_price_half_pack' => $v->sale_price_half_pack,
                'sale_price_unit' => $v->sale_price_unit,
                'units_per_pack' => $v->units_per_pack,
                'subcategory' => ['id' => $v->subcategory->id, 'name' => $v->subcategory->name],
                'note' => $v->note,
            ])->all(),
        ]);
    }

    // ==================== HELPERS ====================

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

    private function resolveDepotIdFromPayload(Request $request): int
    {
        $user = $request->user();
        if (! $user->isAdmin()) {
            if (! $user->depot_id) throw new ApiError('permission_denied', 403);
            return (int) $user->depot_id;
        }
        $depotId = $request->input('depot_id');
        if (! $depotId || ! is_numeric($depotId)) {
            throw new ApiError('validation_error', 400, null,
                ['depot_id' => ['Le champ « depot_id » est obligatoire pour un administrateur.']]);
        }
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    private function productOut(Product $p, bool $includePurchase): array
    {
        $depot = $p->depot;
        return [
            'id' => $p->id,
            'reference' => $p->reference,
            'name' => $p->name,
            'depot_id' => $p->depot_id,
            'depot' => $depot ? ['id' => $depot->id, 'code' => $depot->code, 'name' => $depot->name] : null,
            'brand' => ['id' => $p->brand->id, 'name' => $p->brand->name, 'is_active' => (bool) $p->brand->is_active],
            'volume_cl' => $p->volume_cl,
            'volume_label' => Product::formatVolume($p->volume_cl),
            'category' => [
                'id' => $p->category->id, 'name' => $p->category->name, 'code' => $p->category->code,
                'packaging_type' => $p->category->packaging_type,
                'allow_mixed_packaging' => (bool) $p->category->allow_mixed_packaging,
                'pack_label' => $p->category->packaging_type === Category::PACK_CRATE ? 'Casier' : 'Carton',
                'sells_half_pack' => $p->category->packaging_type === Category::PACK_CRATE,
            ],
            'packaging_type' => $p->packaging_type,
            'pack_label' => $p->pack_label,
            'sells_half_pack' => $p->sells_half_pack,
            'empty_return_required' => (bool) $p->empty_return_required,
            'subcategory' => [
                'id' => $p->subcategory->id,
                'name' => $p->subcategory->name,
                'reference_price' => $p->subcategory->reference_price,
                'packaging_type' => $p->subcategory->packaging_type,
                'pack_label' => Subcategory::packLabel($p->subcategory->packaging_type),
            ],
            'units_per_pack' => $p->units_per_pack,
            'purchase_price_pack' => $includePurchase ? $p->purchase_price_pack : null,
            'sale_price_pack' => $p->sale_price_pack,
            'sale_price_half_pack' => $p->sale_price_half_pack,
            'sale_price_unit' => $p->sale_price_unit,
            'formats' => $p->formats,
            'is_active' => (bool) $p->is_active,
            'created_at' => $p->created_at?->toIso8601String(),
            'updated_at' => $p->updated_at?->toIso8601String(),
        ];
    }
}