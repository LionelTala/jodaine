<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\CashMovement;
use App\Models\CashSequence;
use App\Models\Order;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class CashService
{
    public function nextReference(int $depotId, int $year, string $direction): string
    {
        $seq = CashSequence::where('year', $year)
            ->where('direction', $direction)
            ->where('depot_id', $depotId)
            ->lockForUpdate()->first();
        if (! $seq) {
            $seq = CashSequence::create([
                'year' => $year, 'direction' => $direction, 'depot_id' => $depotId,
                'last_value' => 0, 'updated_at' => now(),
            ]);
        }
        $seq->last_value += 1;
        $seq->updated_at = now();
        $seq->save();
        return sprintf('CAI-%s-%d-%06d', $direction, $year, $seq->last_value);
    }

    public function createEntry(int $depotId, float $amount, string $description, ?int $userId, ?string $attachment = null): CashMovement
    {
        if ($amount <= 0) {
            throw new ApiError('validation_error', 400, null, ['amount' => ['Le montant doit etre strictement positif.']]);
        }
        return DB::transaction(function () use ($depotId, $amount, $description, $userId, $attachment) {
            $now = now();
            $reference = $this->nextReference($depotId, (int) $now->format('Y'), CashMovement::DIRECTION_IN);
            return CashMovement::create([
                'depot_id' => $depotId,
                'reference' => $reference,
                'direction' => CashMovement::DIRECTION_IN,
                'amount' => $amount,
                'expense_category' => null,
                'description' => trim($description) ?: 'Entree manuelle',
                'origin' => CashMovement::ORIGIN_MANUAL,
                'order_id' => null,
                'reverses_id' => null,
                'cancel_reason' => '',
                'attachment' => $attachment,
                'created_by_id' => $userId,
                'created_at' => $now,
            ]);
        });
    }

    public function createExpense(int $depotId, float $amount, string $expenseCategory, string $description, ?int $userId, ?string $attachment = null): CashMovement
    {
        if ($amount <= 0) {
            throw new ApiError('validation_error', 400, null, ['amount' => ['Le montant doit etre strictement positif.']]);
        }
        if (! array_key_exists($expenseCategory, CashMovement::expenseCategoryLabels())) {
            throw new ApiError('validation_error', 400, null, ['expense_category' => ['Categorie de depense invalide.']]);
        }
        return DB::transaction(function () use ($depotId, $amount, $expenseCategory, $description, $userId, $attachment) {
            $now = now();
            $reference = $this->nextReference($depotId, (int) $now->format('Y'), CashMovement::DIRECTION_OUT);
            return CashMovement::create([
                'depot_id' => $depotId,
                'reference' => $reference,
                'direction' => CashMovement::DIRECTION_OUT,
                'amount' => $amount,
                'expense_category' => $expenseCategory,
                'description' => trim($description) ?: 'Depense diverse',
                'origin' => CashMovement::ORIGIN_MANUAL,
                'order_id' => null,
                'reverses_id' => null,
                'cancel_reason' => '',
                'attachment' => $attachment,
                'created_by_id' => $userId,
                'created_at' => $now,
            ]);
        });
    }

    public function cancelMovement(CashMovement $movement, string $reason, User $actor): CashMovement
    {
        if (! trim($reason)) {
            throw new ApiError('validation_error', 400, null, ['reason' => ["Le motif d'annulation est obligatoire."]]);
        }
        if ($movement->reverses_id !== null) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Une contre-operation ne peut pas etre annulee.']]);
        }
        if ($movement->reversedBy()->exists()) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Ce mouvement a deja ete annule.']]);
        }
        if ($movement->origin === CashMovement::ORIGIN_ORDER) {
            throw new ApiError('validation_error', 400, null, ['detail' => ["Ce mouvement est lie a une commande : utilisez l'annulation de commande pour le regulariser."]]);
        }
        if (! $actor->isAdmin() && $movement->created_by_id !== $actor->id) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Vous ne pouvez annuler que vos propres operations.']]);
        }

        $opposite = $movement->direction === CashMovement::DIRECTION_IN
            ? CashMovement::DIRECTION_OUT
            : CashMovement::DIRECTION_IN;

        return DB::transaction(function () use ($movement, $reason, $actor, $opposite) {
            $now = now();
            $reference = $this->nextReference($movement->depot_id, (int) $now->format('Y'), $opposite);
            return CashMovement::create([
                'depot_id' => $movement->depot_id,
                'reference' => $reference,
                'direction' => $opposite,
                'amount' => $movement->amount,
                'expense_category' => null,
                'description' => "Annulation de {$movement->reference}",
                'origin' => CashMovement::ORIGIN_MANUAL,
                'order_id' => null,
                'reverses_id' => $movement->id,
                'cancel_reason' => trim($reason),
                'attachment' => null,
                'created_by_id' => $actor->id,
                'created_at' => $now,
            ]);
        });
    }

    public function createOrderEntry(Order $order, ?int $userId): ?CashMovement
    {
        $existing = CashMovement::where('origin', CashMovement::ORIGIN_ORDER)
            ->where('order_id', $order->id)->first();
        if ($existing) return $existing;
        if ((float) $order->total_paid <= 0) return null;

        return DB::transaction(function () use ($order, $userId) {
            $now = now();
            $reference = $this->nextReference($order->depot_id, (int) $now->format('Y'), CashMovement::DIRECTION_IN);
            return CashMovement::create([
                'depot_id' => $order->depot_id,
                'reference' => $reference,
                'direction' => CashMovement::DIRECTION_IN,
                'amount' => (float) $order->total_paid,
                'expense_category' => null,
                'description' => "Reglement commande {$order->reference}",
                'origin' => CashMovement::ORIGIN_ORDER,
                'order_id' => $order->id,
                'reverses_id' => null,
                'cancel_reason' => '',
                'attachment' => null,
                'created_by_id' => $userId,
                'created_at' => $now,
            ]);
        });
    }

    public function createCancelEntry(Order $order, string $reason, ?int $userId): ?CashMovement
    {
        $existing = CashMovement::where('origin', CashMovement::ORIGIN_MANUAL)
            ->where('description', 'like', "Annulation commande {$order->reference}%")->first();
        if ($existing) return $existing;
        if ((float) $order->total_paid <= 0) return null;

        return DB::transaction(function () use ($order, $reason, $userId) {
            $now = now();
            $reference = $this->nextReference($order->depot_id, (int) $now->format('Y'), CashMovement::DIRECTION_OUT);
            return CashMovement::create([
                'depot_id' => $order->depot_id,
                'reference' => $reference,
                'direction' => CashMovement::DIRECTION_OUT,
                'amount' => (float) $order->total_paid,
                'expense_category' => CashMovement::EXPENSE_AUTRES_DEPENSES,
                'description' => "Annulation commande {$order->reference} - {$reason}",
                'origin' => CashMovement::ORIGIN_MANUAL,
                'order_id' => null,
                'reverses_id' => null,
                'cancel_reason' => '',
                'attachment' => null,
                'created_by_id' => $userId,
                'created_at' => $now,
            ]);
        });
    }

    public function summary(int $depotId): array
    {
        $totalIn = (float) CashMovement::where('depot_id', $depotId)->where('direction', CashMovement::DIRECTION_IN)->sum('amount');
        $totalOut = (float) CashMovement::where('depot_id', $depotId)->where('direction', CashMovement::DIRECTION_OUT)->sum('amount');
        $countIn = CashMovement::where('depot_id', $depotId)->where('direction', CashMovement::DIRECTION_IN)->count();
        $countOut = CashMovement::where('depot_id', $depotId)->where('direction', CashMovement::DIRECTION_OUT)->count();

        return [
            'total_in' => $totalIn,
            'total_out' => $totalOut,
            'balance' => $totalIn - $totalOut,
            'count_in' => $countIn,
            'count_out' => $countOut,
        ];
    }
}