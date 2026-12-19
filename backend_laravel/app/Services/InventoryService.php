<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\Category;
use App\Models\Inventory;
use App\Models\InventoryLine;
use App\Models\Product;
use App\Models\StockLevel;
use App\Models\StockMovement;
use Illuminate\Support\Facades\DB;

class InventoryService
{
    public function __construct(private StockService $stock) {}

    public function nextReference(int $depotId): string
    {
        $last = Inventory::where('depot_id', $depotId)
            ->orderByDesc('id')->lockForUpdate()->first();

        $num = 1;
        if ($last && preg_match('/^INV-(\d+)$/', $last->reference, $m)) {
            $num = (int) $m[1] + 1;
        }
        return sprintf('INV-%04d', $num);
    }

    public function create(int $depotId, ?int $categoryId, string $note, ?int $userId): Inventory
    {
        $products = Product::where('depot_id', $depotId)->where('is_active', true);
        if ($categoryId !== null) {
            $products->where('category_id', $categoryId);
        }
        $products = $products->get();

        if ($products->isEmpty()) {
            throw new ApiError('validation_error', 400, null,
                ['detail' => ['Aucun produit actif dans le perimetre selectionne.']]);
        }

        $productIds = $products->pluck('id')->all();

        // Chercher les conflits DANS CE DEPOT uniquement
        $conflicts = InventoryLine::whereIn('product_id', $productIds)
            ->whereHas('inventory', function ($q) use ($depotId) {
                $q->where('depot_id', $depotId)
                  ->whereIn('status', [Inventory::STATUS_DRAFT, Inventory::STATUS_IN_PROGRESS, Inventory::STATUS_TO_VALIDATE]);
            })
            ->with('inventory')
            ->get();

        if ($conflicts->isNotEmpty()) {
            $refs = $conflicts->pluck('inventory.reference')->unique()->sort()->values()->all();
            throw new ApiError('validation_error', 400, null,
                ['detail' => ['Certains produits sont deja dans un inventaire ouvert : ' . implode(', ', $refs)]]);
        }

        return DB::transaction(function () use ($depotId, $categoryId, $note, $userId, $products) {
            $inv = Inventory::create([
                'reference' => $this->nextReference($depotId),
                'depot_id' => $depotId,
                'status' => Inventory::STATUS_DRAFT,
                'category_id' => $categoryId,
                'note' => $note,
                'created_by_id' => $userId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            foreach ($products as $p) {
                InventoryLine::create([
                    'inventory_id' => $inv->id,
                    'product_id' => $p->id,
                    'units_per_pack' => $p->units_per_pack,
                ]);
            }
            return $inv->fresh(['lines']);
        });
    }

    public function start(Inventory $inv): Inventory
    {
        if ($inv->status !== Inventory::STATUS_DRAFT) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Seul un brouillon peut etre demarre.']]);
        }
        $inv->status = Inventory::STATUS_IN_PROGRESS;
        $inv->updated_at = now();
        $inv->save();
        return $inv;
    }

    public function countLine(InventoryLine $line, int $packs, int $bottles, string $justification, ?int $userId): InventoryLine
    {
        $inv = $line->inventory;
        if ($inv->status !== Inventory::STATUS_IN_PROGRESS) {
            throw new ApiError('validation_error', 400, null, ['detail' => ["Le comptage n'est possible qu'en cours d'inventaire."]]);
        }
        if ($line->excluded) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Cette ligne est exclue de l\'inventaire.']]);
        }
        if ($bottles >= $line->units_per_pack) {
            throw new ApiError('validation_error', 400, null,
                ['detail' => ['Les bouteilles restantes doivent etre inferieures au nombre de bouteilles par conditionnement.']]);
        }
        $total = $packs * $line->units_per_pack + $bottles;

        $level = $this->stock->getOrCreateLevel($inv->depot_id, $line->product_id);
        $theoretical = $level->bottles;

        $line->theoretical_bottles = $theoretical;
        $line->counted_packs = $packs;
        $line->counted_loose_bottles = $bottles;
        $line->counted_total_bottles = $total;
        $line->variance_bottles = $total - $theoretical;
        $line->justification = $justification;
        $line->counted_by_id = $userId;
        $line->counted_at = now();
        $line->save();

        return $line;
    }

    public function submit(Inventory $inv, ?int $userId): Inventory
    {
        if ($inv->status !== Inventory::STATUS_IN_PROGRESS) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Seul un inventaire en cours peut etre soumis.']]);
        }
        $lines = $inv->lines()->get()->filter(fn ($l) => ! $l->excluded);
        if ($lines->isEmpty()) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Aucune ligne non exclue a soumettre.']]);
        }
        $uncounted = $lines->filter(fn ($l) => ! $l->is_counted)->map(fn ($l) => $l->product->reference)->all();
        if (! empty($uncounted)) {
            throw new ApiError('validation_error', 400, null,
                ['detail' => ['Lignes non comptees : ' . implode(', ', $uncounted)]]);
        }
        $missingJustif = $lines->filter(fn ($l) => ($l->variance_bottles ?? 0) !== 0 && strlen(trim($l->justification)) < 3)
            ->map(fn ($l) => $l->product->reference)->all();
        if (! empty($missingJustif)) {
            throw new ApiError('validation_error', 400, null,
                ['detail' => ['Justification obligatoire pour un ecart : ' . implode(', ', $missingJustif)]]);
        }

        $inv->status = Inventory::STATUS_TO_VALIDATE;
        $inv->submitted_by_id = $userId;
        $inv->submitted_at = now();
        $inv->updated_at = now();
        $inv->save();
        return $inv;
    }

    public function validate(Inventory $inv, ?int $userId): Inventory
    {
        if ($inv->status === Inventory::STATUS_VALIDATED) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Cet inventaire est deja valide.']]);
        }
        if ($inv->status !== Inventory::STATUS_TO_VALIDATE) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Seul un inventaire a valider peut etre valide.']]);
        }

        $lines = $inv->lines()->with('product')->get()
            ->filter(fn ($l) => ! $l->excluded && ($l->variance_bottles ?? 0) !== 0)
            ->sortBy('product_id')->values();

        return DB::transaction(function () use ($inv, $lines, $userId) {
            $negatives = [];
            foreach ($lines as $line) {
                $level = $this->stock->getOrCreateLevel($inv->depot_id, $line->product_id);
                if ($level->bottles + $line->variance_bottles < 0) {
                    $negatives[] = $line->product->reference;
                }
            }
            if (! empty($negatives)) {
                throw new ApiError('validation_error', 400, null,
                    ['detail' => ['Validation impossible, stock negatif pour : ' . implode(', ', $negatives)]]);
            }

            foreach ($lines as $line) {
                $kind = $line->variance_bottles > 0
                    ? StockMovement::KIND_ADJUSTMENT_IN
                    : StockMovement::KIND_ADJUSTMENT_OUT;
                $reason = "Inventaire {$inv->reference} : {$line->justification}";
                $mv = $this->stock->recordMovement(
                    $line->product,
                    $inv->depot_id,
                    $kind,
                    $line->variance_bottles,
                    $reason,
                    $userId,
                    'inventory',
                    (string) $inv->id
                );
                $line->adjustment_movement_id = $mv->id;
                $line->save();
            }

            $inv->status = Inventory::STATUS_VALIDATED;
            $inv->validated_by_id = $userId;
            $inv->validated_at = now();
            $inv->updated_at = now();
            $inv->save();
            return $inv;
        });
    }

    public function reopen(Inventory $inv, string $reason, ?int $userId): Inventory
    {
        if ($inv->status !== Inventory::STATUS_TO_VALIDATE) {
            throw new ApiError('validation_error', 400, null,
                ['detail' => ['Seul un inventaire a valider peut etre renvoye en comptage.']]);
        }
        $inv->status = Inventory::STATUS_IN_PROGRESS;
        $inv->submitted_by_id = null;
        $inv->submitted_at = null;
        $inv->updated_at = now();
        $inv->save();
        return $inv;
    }

    public function cancel(Inventory $inv, string $reason, ?int $userId): Inventory
    {
        if ($inv->status === Inventory::STATUS_VALIDATED) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Un inventaire valide ne peut pas etre annule.']]);
        }
        $inv->status = Inventory::STATUS_CANCELLED;
        $inv->cancelled_by_id = $userId;
        $inv->cancelled_at = now();
        $inv->cancel_reason = $reason;
        $inv->updated_at = now();
        $inv->save();
        return $inv;
    }
}