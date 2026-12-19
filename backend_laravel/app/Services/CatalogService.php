<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductPriceVersion;
use App\Models\Subcategory;
use Illuminate\Support\Facades\DB;

class CatalogService
{
    /**
     * Génère la référence suivante pour une catégorie DANS UN DÉPÔT.
     * Format : {code}-{NNNN} (4 chiffres).
     */
    public function nextReference(int $depotId, string $categoryCode): string
    {
        $prefix = $categoryCode . '-';
        $refs = Product::where('depot_id', $depotId)
            ->where('reference', 'like', $prefix . '%')
            ->pluck('reference');

        $max = 0;
        foreach ($refs as $ref) {
            $num = (int) substr($ref, strlen($prefix));
            if ($num > $max) $max = $num;
        }
        return $prefix . str_pad($max + 1, 4, '0', STR_PAD_LEFT);
    }

    /**
     * Valide les règles métier (CRATE vs CARTON, units, etc.)
     * Retourne un tableau d'erreurs (vide si OK).
     */
    public function validateBusiness(array $data, string $packagingType, ?Product $existing = null): array
    {
        $errors = [];
        $isCrate = $packagingType === Category::PACK_CRATE;
        $half = $data['sale_price_half_pack'] ?? ($existing?->sale_price_half_pack);
        $units = $data['units_per_pack'] ?? ($existing?->units_per_pack);

        if ($isCrate) {
            if ($half === null) {
                $errors['sale_price_half_pack'] = ['Le prix du demi-casier est obligatoire pour un casier.'];
            }
            if ($units !== null && $units % 2 !== 0) {
                $errors['units_per_pack'] = ['Le nombre de bouteilles par casier doit être pair.'];
            }
        } else {
            if ($half !== null) {
                $errors['sale_price_half_pack'] = ['Un carton ne peut pas avoir de prix de demi-casier.'];
            }
        }
        return $errors;
    }

    /**
     * Résout le packaging_type en fonction de la catégorie + allow_mixed_packaging.
     * Retourne [packaging_type|null, errors|null].
     */
    public function resolvePackagingType(?string $requested, Category $category): array
    {
        if ($requested) {
            if (! in_array($requested, [Category::PACK_CRATE, Category::PACK_CARTON], true)) {
                return [null, ['packaging_type' => ['Type de conditionnement invalide.']]];
            }
            if ($requested !== $category->packaging_type && ! $category->allow_mixed_packaging) {
                return [null, ['packaging_type' => ["Cette catégorie n'autorise pas de conditionnement différent du sien."]]];
            }
            return [$requested, null];
        }
        return [$category->packaging_type, null];
    }

    /**
     * Crée une version tarifaire (append-only).
     */
    public function createPriceVersion(Product $product, ?int $userId, string $note = ''): ProductPriceVersion
    {
        return ProductPriceVersion::create([
            'product_id' => $product->id,
            'purchase_price_pack' => $product->purchase_price_pack,
            'sale_price_pack' => $product->sale_price_pack,
            'sale_price_half_pack' => $product->sale_price_half_pack,
            'sale_price_unit' => $product->sale_price_unit,
            'units_per_pack' => $product->units_per_pack,
            'subcategory_id' => $product->subcategory_id,
            'effective_from' => now(),
            'changed_by_id' => $userId,
            'note' => $note,
        ]);
    }
}