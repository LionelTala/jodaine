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
use App\Services\PermissionRegistry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CatalogController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private CatalogPolicy $policy,
        private PermissionRegistry $registry,
    ) {}

    // ==================== BRANDS ====================

    public function brandsIndex(Request $request): JsonResponse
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
        $isActive = $request->query('is_active');
        if (in_array($isActive, ['true', 'True', '1'], true)) $query->where('is_active', true);
        if (in_array($isActive, ['false', 'False', '0'], true)) $query->where('is_active', false);

        $count = (clone $query)->count();
        $page  = max(1, (int) $request->query('page', 1));
        $size  = max(1, min((int) $request->query('page_size', 20), 100));
        $rows  = $query->skip(($page - 1) * $size)->take($size)->get();

        $brandIds = $rows->pluck('id')->all();
        $counts = [];
        if (! empty($brandIds)) {
            $counts = Product::where('depot_id', $depotId)
                ->whereIn('brand_id', $brandIds)
                ->selectRaw('brand_id, COUNT(*) as c')
                ->groupBy('brand_id')
                ->pluck('c', 'brand_id')->all();
        }

        return response()->json([
            'count' => $count,
            'page' => $page,
            'page_size' => $size,
            'results' => $rows->map(fn (Brand $b) => [
                'id' => $b->id,
                'name' => $b->name,
                'is_active' => (bool) $b->is_active,
                'product_count' => $counts[$b->id] ?? 0,
            ])->all(),
        ]);
    }

    public function brandsStore(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $name = trim((string) $request->input('name', ''));
        if ($name === '') {
            throw new ApiError('validation_error', 400, null, ['name' => ['Ce champ est obligatoire.']]);
        }
        $name = preg_replace('/\s+/', ' ', $name);
        if (Brand::whereRaw('LOWER(name) = ?', [mb_strtolower($name)])->exists()) {
            throw new ApiError('validation_error', 400, null, ['name' => ['Une marque avec ce nom existe déjà.']]);
        }
        $brand = Brand::create([
            'name' => $name,
            'is_active' => (bool) $request->input('is_active', true),
        ]);
        $this->audit->log('brand_created', $request->user(), null, $request,
            ['id' => $brand->id, 'name' => $brand->name]);
        return response()->json([
            'id' => $brand->id, 'name' => $brand->name,
            'is_active' => (bool) $brand->is_active, 'product_count' => 0,
        ], 201);
    }

    public function brandsUpdate(Request $request, int $brandId): JsonResponse
    {
        $this->requireManage($request);
        $brand = Brand::find($brandId);
        if (! $brand) throw new ApiError('not_found', 404);

        $errors = [];
        if ($request->has('name')) {
            $name = preg_replace('/\s+/', ' ', trim((string) $request->input('name')));
            if ($name === '') $errors['name'] = ['Ce champ est obligatoire.'];
            elseif ($name !== $brand->name && Brand::whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
                    ->where('id', '!=', $brand->id)->exists()) {
                $errors['name'] = ['Une marque avec ce nom existe déjà.'];
            } else $brand->name = $name;
        }
        if ($request->has('is_active')) $brand->is_active = (bool) $request->input('is_active');
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        $brand->save();
        $this->audit->log('brand_updated', $request->user(), null, $request,
            ['id' => $brand->id, 'name' => $brand->name]);
        $depotId = $this->resolveDepotId($request);
        $count = Product::where('depot_id', $depotId)->where('brand_id', $brand->id)->count();
        return response()->json([
            'id' => $brand->id, 'name' => $brand->name,
            'is_active' => (bool) $brand->is_active, 'product_count' => $count,
        ]);
    }

    // ==================== CATEGORIES ====================

    public function categoriesIndex(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = Category::query()->orderBy('name');
        $isActive = $request->query('is_active');
        if (in_array($isActive, ['true', 'True', '1'], true)) $query->where('is_active', true);
        if (in_array($isActive, ['false', 'False', '0'], true)) $query->where('is_active', false);

        $cats = $query->get();

        $catIds = $cats->pluck('id')->all();
        $productCounts = [];
        if (! empty($catIds)) {
            $productCounts = Product::where('depot_id', $depotId)
                ->whereIn('category_id', $catIds)
                ->selectRaw('category_id, COUNT(*) as c')
                ->groupBy('category_id')
                ->pluck('c', 'category_id')->all();
        }

        return response()->json($cats->map(fn (Category $c) => [
            'id' => $c->id, 'name' => $c->name, 'code' => $c->code,
            'packaging_type' => $c->packaging_type,
            'allow_mixed_packaging' => (bool) $c->allow_mixed_packaging,
            'pack_label' => $c->packaging_type === Category::PACK_CRATE ? 'Casier' : 'Carton',
            'sells_half_pack' => $c->packaging_type === Category::PACK_CRATE,
            'is_active' => (bool) $c->is_active,
            'product_count' => $productCounts[$c->id] ?? 0,
            'subcategory_count' => $c->subcategories()->count(),
        ])->all());
    }

    public function categoriesStore(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $name = preg_replace('/\s+/', ' ', trim((string) $request->input('name', '')));
        $code = strtoupper(trim((string) $request->input('code', '')));
        $packagingType = $request->input('packaging_type');
        $errors = [];

        if ($name === '') $errors['name'] = ['Ce champ est obligatoire.'];
        if (! (strlen($code) >= 2 && strlen($code) <= 4 && ctype_alpha($code))) {
            $errors['code'] = ['Le code doit contenir 2 à 4 lettres majuscules.'];
        }
        if (! in_array($packagingType, [Category::PACK_CRATE, Category::PACK_CARTON], true)) {
            $errors['packaging_type'] = ['Type de conditionnement invalide.'];
        }
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        if (Category::whereRaw('LOWER(name) = ?', [mb_strtolower($name)])->exists()
            || Category::whereRaw('LOWER(code) = ?', [strtolower($code)])->exists()) {
            throw new ApiError('validation_error', 400, null,
                ['__all__' => ['Une catégorie avec ce nom ou ce code existe déjà.']]);
        }

        $cat = Category::create([
            'name' => $name, 'code' => $code, 'packaging_type' => $packagingType,
            'allow_mixed_packaging' => (bool) $request->input('allow_mixed_packaging', false),
            'is_active' => true,
        ]);
        $this->audit->log('category_created', $request->user(), null, $request,
            ['id' => $cat->id, 'name' => $cat->name, 'code' => $cat->code]);

        return response()->json([
            'id' => $cat->id, 'name' => $cat->name, 'code' => $cat->code,
            'packaging_type' => $cat->packaging_type,
            'allow_mixed_packaging' => (bool) $cat->allow_mixed_packaging,
            'pack_label' => $cat->packaging_type === Category::PACK_CRATE ? 'Casier' : 'Carton',
            'sells_half_pack' => $cat->packaging_type === Category::PACK_CRATE,
            'is_active' => (bool) $cat->is_active,
            'product_count' => 0, 'subcategory_count' => 0,
        ], 201);
    }

    public function categoriesUpdate(Request $request, int $catId): JsonResponse
    {
        $this->requireManage($request);
        $cat = Category::find($catId);
        if (! $cat) throw new ApiError('not_found', 404);

        $errors = [];
        if ($request->has('code') && strtoupper(trim((string) $request->input('code'))) !== $cat->code) {
            $errors['code'] = ['Ce champ ne peut pas être modifié.'];
        }
        if ($request->has('packaging_type') && $request->input('packaging_type') !== $cat->packaging_type) {
            $errors['packaging_type'] = ['Ce champ ne peut pas être modifié.'];
        }
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        if ($request->has('name')) {
            $name = preg_replace('/\s+/', ' ', trim((string) $request->input('name')));
            if ($name === '') throw new ApiError('validation_error', 400, null, ['name' => ['Ce champ est obligatoire.']]);
            if ($name !== $cat->name && Category::whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
                    ->where('id', '!=', $cat->id)->exists()) {
                throw new ApiError('validation_error', 400, null, ['name' => ['Une catégorie avec ce nom existe déjà.']]);
            }
            $cat->name = $name;
        }
        if ($request->has('allow_mixed_packaging')) $cat->allow_mixed_packaging = (bool) $request->input('allow_mixed_packaging');
        if ($request->has('is_active')) $cat->is_active = (bool) $request->input('is_active');
        $cat->save();

        $this->audit->log('category_updated', $request->user(), null, $request, ['id' => $cat->id]);
        $depotId = $this->resolveDepotId($request);
        $count = Product::where('depot_id', $depotId)->where('category_id', $cat->id)->count();
        return response()->json([
            'id' => $cat->id, 'name' => $cat->name, 'code' => $cat->code,
            'packaging_type' => $cat->packaging_type,
            'allow_mixed_packaging' => (bool) $cat->allow_mixed_packaging,
            'pack_label' => $cat->packaging_type === Category::PACK_CRATE ? 'Casier' : 'Carton',
            'sells_half_pack' => $cat->packaging_type === Category::PACK_CRATE,
            'is_active' => (bool) $cat->is_active,
            'product_count' => $count,
            'subcategory_count' => $cat->subcategories()->count(),
        ]);
    }

    // ==================== SUBCATEGORIES ====================

    public function subcategoriesIndex(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = Subcategory::query()->orderBy('reference_price');
        $categoryId = $request->query('category');
        if ($categoryId) {
            if (! is_numeric($categoryId)) throw new ApiError('validation_error', 400, null, ['category' => ['Paramètre invalide.']]);
            $query->where('category_id', (int) $categoryId);
        }
        $hasProducts = $request->query('has_products');
        if (in_array($hasProducts, ['true', 'True', '1'], true)) {
            $query->whereHas('products', fn ($q) => $q->where('depot_id', $depotId));
        }

        $subs = $query->get();
        $subIds = $subs->pluck('id')->all();
        $counts = [];
        if (! empty($subIds)) {
            $counts = Product::where('depot_id', $depotId)
                ->whereIn('subcategory_id', $subIds)
                ->selectRaw('subcategory_id, COUNT(*) as c')
                ->groupBy('subcategory_id')
                ->pluck('c', 'subcategory_id')->all();
        }

        return response()->json($subs->map(fn (Subcategory $s) => [
            'id' => $s->id,
            'category' => $s->category_id,
            'packaging_type' => $s->packaging_type,
            'pack_label' => Subcategory::packLabel($s->packaging_type),
            'reference_price' => $s->reference_price,
            'name' => $s->name,
            'product_count' => $counts[$s->id] ?? 0,
        ])->all());
    }

    public function subcategoryPreview(Request $request): JsonResponse
    {
        $this->requireView($request);
        $categoryId = $request->query('category');
        $price = $request->query('price');
        $packType = $request->query('packaging_type');

        if (! $categoryId || ! $price) {
            throw new ApiError('validation_error', 400, null,
                ['__all__' => ['Paramètres « category » et « price » requis.']]);
        }
        $cat = Category::find((int) $categoryId);
        if (! $cat) throw new ApiError('validation_error', 400, 'Catégorie inconnue.');
        $priceInt = (int) $price;
        if ($priceInt <= 0) throw new ApiError('validation_error', 400, 'Le prix doit être un entier strictement positif.');

        $type = $packType ?: $cat->packaging_type;
        if (! in_array($type, [Category::PACK_CRATE, Category::PACK_CARTON], true)) {
            throw new ApiError('validation_error', 400, 'Type de conditionnement invalide.');
        }
        $label = Subcategory::packLabel($type);
        $name = $label . ' à ' . Subcategory::formatFcfa($priceInt);
        $existing = Subcategory::where('category_id', $cat->id)
            ->where('packaging_type', $type)->where('reference_price', $priceInt)->first();

        return response()->json([
            'name' => $name,
            'exists' => $existing !== null,
            'id' => $existing?->id,
        ]);
    }

    // ==================== HELPERS ====================

    private function requireView(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canViewProducts($request->user())) throw new ApiError('permission_denied', 403);
    }

    private function requireManage(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canManageProducts($request->user())) throw new ApiError('permission_denied', 403);
    }

    /**
     * Résout le dépôt courant :
     *  - Employé : son dépôt (forcé, ?depot ignoré)
     *  - Admin : ?depot=ID obligatoire, sinon 400 depot_required
     */
    private function resolveDepotId(Request $request): int
    {
        $user = $request->user();
        if (! $user->isAdmin()) {
            if (! $user->depot_id) {
                throw new ApiError('permission_denied', 403, null, ['depot' => ['Aucun dépôt associé à votre compte.']]);
            }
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
}