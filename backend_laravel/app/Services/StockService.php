<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\Category;
use App\Models\Product;
use App\Models\StockLevel;
use App\Models\StockMovement;
use Illuminate\Support\Facades\DB;

class StockService
{
    /**
     * Décompose un stock (en bouteilles) en packs + reliquat + libellé.
     * Retourne ['packs' => int, 'loose_bottles' => int, 'total_bottles' => int, 'label' => string]
     */
    public function describeStock(int $bottles, int $unitsPerPack, string $packagingType): array
    {
        $bottles = max($bottles, 0);
        $unitsPerPack = max($unitsPerPack, 1);
        $packs = intdiv($bottles, $unitsPerPack);
        $loose = $bottles - $packs * $unitsPerPack;

        $isCrate = $packagingType === Category::PACK_CRATE;
        $packSing = $isCrate ? 'casier' : 'carton';
        $packPlural = $isCrate ? 'casiers' : 'cartons';
        $halfLabel = $isCrate ? 'demi-casier' : null;

        if ($isCrate && $packs === 0 && $loose === intdiv($unitsPerPack, 2) && $unitsPerPack % 2 === 0) {
            $label = "1 {$halfLabel}";
        } elseif ($isCrate && $packs > 0 && $loose === intdiv($unitsPerPack, 2) && $unitsPerPack % 2 === 0) {
            $label = "{$packs} " . ($packs === 1 ? $packSing : $packPlural) . " et demi";
        } else {
            $parts = [];
            if ($packs > 0) {
                $parts[] = $packs === 1 ? "1 {$packSing}" : "{$packs} {$packPlural}";
            }
            if ($loose > 0) {
                $parts[] = $loose === 1 ? '1 bouteille' : "{$loose} bouteilles";
            }
            $label = empty($parts) ? '0' : implode(' et ', $parts);
        }

        return [
            'packs' => $packs,
            'loose_bottles' => $loose,
            'total_bottles' => $bottles,
            'label' => $label,
        ];
    }

    /**
     * Calcule l'état d'alerte : RUPTURE, NOT_CONFIGURED, CRITICAL, LOW, NORMAL.
     */
    public function stockState(int $bottles, ?int $thresholdPacks, int $unitsPerPack): array
    {
        if ($bottles === 0) return ['RUPTURE', 'Rupture'];
        if (! $thresholdPacks) return ['NOT_CONFIGURED', 'Non configuré'];
        $unitsPerPack = max($unitsPerPack, 1);
        $thresholdBottles = $thresholdPacks * $unitsPerPack;
        if ($bottles * 2 <= $thresholdBottles) return ['CRITICAL', 'Critique'];
        if ($bottles <= $thresholdBottles) return ['LOW', 'Faible'];
        return ['NORMAL', 'Normal'];
    }

    /**
     * Récupère ou crée le StockLevel pour (depot, product).
     */
    public function getOrCreateLevel(int $depotId, int $productId): StockLevel
    {
        return StockLevel::firstOrCreate(
            ['depot_id' => $depotId, 'product_id' => $productId],
            ['bottles' => 0, 'updated_at' => now()]
        );
    }

    /**
     * Retourne le StockLevel verrouillé (SELECT FOR UPDATE). Crée la ligne si absente.
     */
    private function lockedLevel(int $depotId, int $productId): StockLevel
    {
        $this->getOrCreateLevel($depotId, $productId);
        return StockLevel::where('depot_id', $depotId)
            ->where('product_id', $productId)
            ->lockForUpdate()
            ->firstOrFail();
    }

    /**
     * Enregistre un mouvement et met à jour le niveau. DOIT être appelé dans une transaction.
     */
    public function recordMovement(
        Product $product,
        int $depotId,
        string $kind,
        int $delta,
        string $reason,
        ?int $userId,
        string $sourceType = '',
        string $sourceId = '',
        ?int $reversesId = null,
        ?StockLevel $level = null
    ): StockMovement {
        if ($delta === 0) {
            throw new ApiError('validation_error', 400, null, ['detail' => ["La variation d'un mouvement ne peut pas être nulle."]]);
        }
        if (! $level) {
            $level = $this->lockedLevel($depotId, $product->id);
        }
        $newBalance = $level->bottles + $delta;
        if ($newBalance < 0) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Le stock disponible est insuffisant.']]);
        }
        $level->bottles = $newBalance;
        $level->updated_at = now();
        $level->save();

        return StockMovement::create([
            'depot_id' => $depotId,
            'product_id' => $product->id,
            'kind' => $kind,
            'bottles_delta' => $delta,
            'units_per_pack' => $product->units_per_pack,
            'balance_after' => $newBalance,
            'reason' => $reason,
            'source_type' => $sourceType,
            'source_id' => $sourceId,
            'reverses_id' => $reversesId,
            'created_by_id' => $userId,
            'created_at' => now(),
        ]);
    }

    /**
     * Convertit (packs, bottles) en un total en bouteilles.
     * Vérifie : packs >= 0, bottles >= 0, bottles < units_per_pack, pas les deux à 0.
     */
    public function packsToBottles(Product $product, int $packs, int $bottles): int
    {
        if ($packs < 0 || $bottles < 0) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Les quantités doivent être positives.']]);
        }
        if ($packs === 0 && $bottles === 0) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['La quantité doit être strictement positive.']]);
        }
        if ($bottles >= $product->units_per_pack) {
            throw new ApiError('validation_error', 400, null,
                ['detail' => ['Le reliquat en bouteilles doit être inférieur au nombre de bouteilles par conditionnement.']]);
        }
        return $packs * $product->units_per_pack + $bottles;
    }

    /**
     * Entrée (en packs complets).
     */
    public function receive(Product $product, int $depotId, int $packs, string $reason, ?int $userId): StockMovement
    {
        if (! $product->is_active) {
            throw new ApiError('validation_error', 400, null, ['product' => ['Le produit est inactif : aucune entrée n\'est possible.']]);
        }
        if ($packs < 1) {
            throw new ApiError('validation_error', 400, null, ['packs' => ['Une entrée doit porter sur au moins un conditionnement complet.']]);
        }
        $delta = $packs * $product->units_per_pack;

        return DB::transaction(function () use ($product, $depotId, $delta, $reason, $userId) {
            return $this->recordMovement($product, $depotId, StockMovement::KIND_RECEIPT, $delta, $reason, $userId);
        });
    }

    /**
     * Sortie (casse, endommagé, perte, autre).
     */
    public function issue(Product $product, int $depotId, string $kind, int $packs, int $bottles, string $reason, ?int $userId): StockMovement
    {
        if (! in_array($kind, [StockMovement::KIND_BREAKAGE, StockMovement::KIND_DAMAGED, StockMovement::KIND_LOSS, StockMovement::KIND_OTHER_OUT], true)) {
            throw new ApiError('validation_error', 400, null, ['kind' => ['Nature de sortie invalide.']]);
        }
        if (! $reason) {
            throw new ApiError('validation_error', 400, null, ['reason' => ['Le motif est obligatoire pour une sortie.']]);
        }
        $qty = $this->packsToBottles($product, $packs, $bottles);

        return DB::transaction(function () use ($product, $depotId, $kind, $qty, $reason, $userId) {
            return $this->recordMovement($product, $depotId, $kind, -$qty, $reason, $userId);
        });
    }

    /**
     * Stock d'ouverture (une seule fois par (depot, product), stock actuel doit être nul).
     */
    public function opening(Product $product, int $depotId, int $packs, int $bottles, ?int $userId): StockMovement
    {
        return DB::transaction(function () use ($product, $depotId, $packs, $bottles, $userId) {
            $level = $this->lockedLevel($depotId, $product->id);
            if ($level->bottles !== 0) {
                throw new ApiError('validation_error', 400, null,
                    ['detail' => ["Le stock d'ouverture n'est possible que si le stock actuel est nul."]]);
            }
            if (StockMovement::where('depot_id', $depotId)->where('product_id', $product->id)
                    ->where('kind', StockMovement::KIND_OPENING)->exists()) {
                throw new ApiError('validation_error', 400, null,
                    ['detail' => ["Le stock d'ouverture a déjà été enregistré pour ce produit dans ce dépôt."]]);
            }
            $qty = $this->packsToBottles($product, $packs, $bottles);
            return $this->recordMovement($product, $depotId, StockMovement::KIND_OPENING, $qty, "Stock d'ouverture", $userId, '', '', null, $level);
        });
    }

    /**
     * Ajustement manuel.
     */
    public function adjust(Product $product, int $depotId, string $direction, int $packs, int $bottles, string $reason, ?int $userId): StockMovement
    {
        if (! in_array($direction, ['IN', 'OUT'], true)) {
            throw new ApiError('validation_error', 400, null, ['direction' => ["Direction d'ajustement invalide."]]);
        }
        if (! $reason) {
            throw new ApiError('validation_error', 400, null, ['reason' => ['Le motif est obligatoire pour un ajustement.']]);
        }
        $qty = $this->packsToBottles($product, $packs, $bottles);
        $kind = $direction === 'IN' ? StockMovement::KIND_ADJUSTMENT_IN : StockMovement::KIND_ADJUSTMENT_OUT;
        $delta = $direction === 'IN' ? $qty : -$qty;

        return DB::transaction(function () use ($product, $depotId, $kind, $delta, $reason, $userId) {
            return $this->recordMovement($product, $depotId, $kind, $delta, $reason, $userId);
        });
    }

    /**
     * Corrige un mouvement en créant l'inverse.
     */
    public function reverseMovement(StockMovement $movement, string $reason, ?int $userId): StockMovement
    {
        if (! $reason) {
            throw new ApiError('validation_error', 400, null, ['reason' => ['Le motif est obligatoire pour une correction.']]);
        }
        if ($movement->kind === StockMovement::KIND_CORRECTION) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Un mouvement de correction ne peut pas être corrigé.']]);
        }
        if (StockMovement::where('reverses_id', $movement->id)->where('kind', StockMovement::KIND_CORRECTION)->exists()) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Ce mouvement a déjà été corrigé.']]);
        }

        return DB::transaction(function () use ($movement, $reason, $userId) {
            $level = $this->lockedLevel($movement->depot_id, $movement->product_id);
            $product = Product::findOrFail($movement->product_id);
            return $this->recordMovement(
                $product, $movement->depot_id, StockMovement::KIND_CORRECTION,
                -$movement->bottles_delta, $reason, $userId,
                '', '', $movement->id, $level
            );
        });
    }

    public function hasAnyMovement(int $productId): bool
    {
        return StockMovement::where('product_id', $productId)->exists();
    }
}