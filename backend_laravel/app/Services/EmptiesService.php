<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\Brand;
use App\Models\EmptyCount;
use App\Models\EmptyLevel;
use App\Models\EmptyMovement;
use Illuminate\Support\Facades\DB;

class EmptiesService
{
    public function getOrCreateLevel(int $depotId, int $brandId): EmptyLevel
    {
        return EmptyLevel::firstOrCreate(
            ['depot_id' => $depotId, 'brand_id' => $brandId],
            ['bottles' => 0, 'updated_at' => now()]
        );
    }

    private function lockedLevel(int $depotId, int $brandId): EmptyLevel
    {
        $this->getOrCreateLevel($depotId, $brandId);
        return EmptyLevel::where('depot_id', $depotId)
            ->where('brand_id', $brandId)
            ->lockForUpdate()
            ->firstOrFail();
    }

    public function recordMovement(
        int $depotId, int $brandId, string $kind, int $delta,
        string $reason, ?int $userId,
        string $sourceType = '', string $sourceId = '',
        ?int $reversesId = null, ?EmptyLevel $level = null
    ): EmptyMovement {
        if ($delta === 0) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['La variation ne peut pas être nulle.']]);
        }
        if (! $level) {
            $level = $this->lockedLevel($depotId, $brandId);
        }
        $newBalance = $level->bottles + $delta;
        if ($newBalance < 0) {
            throw new ApiError('validation_error', 400, null, ['detail' => ["Le solde d'emballages vides est insuffisant."]]);
        }
        $level->bottles = $newBalance;
        $level->updated_at = now();
        $level->save();

        return EmptyMovement::create([
            'depot_id' => $depotId,
            'brand_id' => $brandId,
            'kind' => $kind,
            'bottles_delta' => $delta,
            'balance_after' => $newBalance,
            'reason' => $reason,
            'source_type' => $sourceType,
            'source_id' => $sourceId,
            'reverses_id' => $reversesId,
            'created_by_id' => $userId,
            'created_at' => now(),
        ]);
    }

    public function opening(int $depotId, int $brandId, int $bottles, ?int $userId): EmptyMovement
    {
        if ($bottles <= 0) {
            throw new ApiError('validation_error', 400, null, ['bottles' => ['La quantité doit être strictement positive.']]);
        }
        if (EmptyMovement::where('depot_id', $depotId)->where('brand_id', $brandId)
                ->where('kind', EmptyMovement::KIND_OPENING)->exists()) {
            throw new ApiError('validation_error', 400, null,
                ['detail' => ["Le solde d'ouverture a déjà été enregistré pour cette marque dans ce dépôt."]]);
        }

        return DB::transaction(function () use ($depotId, $brandId, $bottles, $userId) {
            return $this->recordMovement($depotId, $brandId, EmptyMovement::KIND_OPENING, $bottles, "Solde d'ouverture", $userId);
        });
    }

    public function returnedToSupplier(int $depotId, int $brandId, int $bottles, string $reason, ?int $userId): EmptyMovement
    {
        if ($bottles <= 0) {
            throw new ApiError('validation_error', 400, null, ['bottles' => ['La quantité doit être strictement positive.']]);
        }
        return DB::transaction(function () use ($depotId, $brandId, $bottles, $reason, $userId) {
            return $this->recordMovement($depotId, $brandId, EmptyMovement::KIND_RETURNED_TO_SUPPLIER, -$bottles, $reason, $userId);
        });
    }

    public function breakage(int $depotId, int $brandId, int $bottles, string $reason, ?int $userId): EmptyMovement
    {
        if (! $reason) {
            throw new ApiError('validation_error', 400, null, ['reason' => ['Le motif est obligatoire pour une casse.']]);
        }
        if ($bottles <= 0) {
            throw new ApiError('validation_error', 400, null, ['bottles' => ['La quantité doit être strictement positive.']]);
        }
        return DB::transaction(function () use ($depotId, $brandId, $bottles, $reason, $userId) {
            return $this->recordMovement($depotId, $brandId, EmptyMovement::KIND_BREAKAGE, -$bottles, $reason, $userId);
        });
    }

    public function adjust(int $depotId, int $brandId, string $direction, int $bottles, string $reason, ?int $userId): EmptyMovement
    {
        if (! in_array($direction, ['IN', 'OUT'], true)) {
            throw new ApiError('validation_error', 400, null, ['direction' => ['Direction invalide.']]);
        }
        if (! $reason) {
            throw new ApiError('validation_error', 400, null, ['reason' => ['Le motif est obligatoire pour un ajustement.']]);
        }
        if ($bottles <= 0) {
            throw new ApiError('validation_error', 400, null, ['bottles' => ['La quantité doit être strictement positive.']]);
        }
        $kind = $direction === 'IN' ? EmptyMovement::KIND_ADJUSTMENT_IN : EmptyMovement::KIND_ADJUSTMENT_OUT;
        $delta = $direction === 'IN' ? $bottles : -$bottles;

        return DB::transaction(function () use ($depotId, $brandId, $kind, $delta, $reason, $userId) {
            return $this->recordMovement($depotId, $brandId, $kind, $delta, $reason, $userId);
        });
    }

    public function reverseMovement(EmptyMovement $movement, string $reason, ?int $userId): EmptyMovement
    {
        if (! $reason) {
            throw new ApiError('validation_error', 400, null, ['reason' => ['Le motif est obligatoire pour une correction.']]);
        }
        if ($movement->kind === EmptyMovement::KIND_CORRECTION) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Un mouvement de correction ne peut pas être corrigé.']]);
        }
        if (EmptyMovement::where('reverses_id', $movement->id)->where('kind', EmptyMovement::KIND_CORRECTION)->exists()) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Ce mouvement a déjà été corrigé.']]);
        }

        return DB::transaction(function () use ($movement, $reason, $userId) {
            $level = $this->lockedLevel($movement->depot_id, $movement->brand_id);
            return $this->recordMovement(
                $movement->depot_id, $movement->brand_id, EmptyMovement::KIND_CORRECTION,
                -$movement->bottles_delta, $reason, $userId,
                '', '', $movement->id, $level
            );
        });
    }

    public function recordCount(int $depotId, int $brandId, int $countedBottles, string $justification, ?int $userId): EmptyCount
    {
        $level = $this->lockedLevel($depotId, $brandId);
        $theoretical = $level->bottles;
        $variance = $countedBottles - $theoretical;

        if ($variance !== 0 && strlen(trim($justification)) < 3) {
            throw new ApiError('validation_error', 400, null,
                ['justification' => ['La justification (>= 3 caracteres) est obligatoire en cas d ecart.']]);
        }

        return DB::transaction(function () use ($depotId, $brandId, $countedBottles, $theoretical, $variance, $justification, $userId, $level) {
            $movement = null;
            if ($variance !== 0) {
                $kind = $variance > 0 ? EmptyMovement::KIND_ADJUSTMENT_IN : EmptyMovement::KIND_ADJUSTMENT_OUT;
                $movement = $this->recordMovement(
                    $depotId, $brandId, $kind, $variance, $justification ?: 'Comptage',
                    $userId, '', '', null, $level
                );
            }
            return EmptyCount::create([
                'depot_id' => $depotId,
                'brand_id' => $brandId,
                'theoretical_bottles' => $theoretical,
                'counted_bottles' => $countedBottles,
                'variance_bottles' => $variance,
                'justification' => $justification,
                'movement_id' => $movement?->id,
                'counted_by_id' => $userId,
                'counted_at' => now(),
            ]);
        });
    }
}