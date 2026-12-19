<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\BankAccount;
use App\Models\BankSequence;
use App\Models\BankTransaction;
use Illuminate\Support\Facades\DB;

class BankService
{
    public function nextReference(int $depotId, int $year, string $direction): string
    {
        $seq = BankSequence::where('year', $year)
            ->where('direction', $direction)
            ->where('depot_id', $depotId)
            ->lockForUpdate()->first();
        if (! $seq) {
            $seq = BankSequence::create([
                'year' => $year, 'direction' => $direction, 'depot_id' => $depotId,
                'last_value' => 0, 'updated_at' => now(),
            ]);
        }
        $seq->last_value += 1;
        $seq->updated_at = now();
        $seq->save();
        $suffix = $direction === BankTransaction::DIRECTION_DEPOSIT ? 'DEP' : 'WIT';
        return sprintf('BQ-%s-%d-%06d', $suffix, $year, $seq->last_value);
    }

    public function currentBalance(int $depotId): float
    {
        $deposits = (float) BankTransaction::where('depot_id', $depotId)
            ->where('direction', BankTransaction::DIRECTION_DEPOSIT)->sum('amount');
        $withdrawals = (float) BankTransaction::where('depot_id', $depotId)
            ->where('direction', BankTransaction::DIRECTION_WITHDRAWAL)->sum('amount');
        return $deposits - $withdrawals;
    }

    public function updateAccount(int $depotId, array $data): BankAccount
    {
        $account = BankAccount::forDepot($depotId);
        $allowed = ['bank_name', 'account_holder', 'account_number', 'extra_info', 'is_active'];
        foreach ($allowed as $f) {
            if (array_key_exists($f, $data)) {
                $account->$f = $data[$f];
            }
        }
        $account->save();
        return $account;
    }

    public function createDeposit(int $depotId, float $amount, string $description, string $externalReference, ?int $userId, ?string $attachment): BankTransaction
    {
        if ($amount <= 0) {
            throw new ApiError('validation_error', 400, null, ['amount' => ['Le montant doit etre strictement positif.']]);
        }
        return DB::transaction(function () use ($depotId, $amount, $description, $externalReference, $userId, $attachment) {
            $now = now();
            $reference = $this->nextReference($depotId, (int) $now->format('Y'), BankTransaction::DIRECTION_DEPOSIT);
            return BankTransaction::create([
                'depot_id' => $depotId,
                'reference' => $reference,
                'direction' => BankTransaction::DIRECTION_DEPOSIT,
                'amount' => $amount,
                'description' => trim($description),
                'external_reference' => trim($externalReference),
                'attachment' => $attachment,
                'reverses_id' => null,
                'cancel_reason' => '',
                'created_by_id' => $userId,
                'created_at' => $now,
            ]);
        });
    }

    public function createWithdrawal(int $depotId, float $amount, string $description, string $externalReference, ?int $userId, ?string $attachment): BankTransaction
    {
        if ($amount <= 0) {
            throw new ApiError('validation_error', 400, null, ['amount' => ['Le montant doit etre strictement positif.']]);
        }
        return DB::transaction(function () use ($depotId, $amount, $description, $externalReference, $userId, $attachment) {
            $balance = $this->currentBalance($depotId);
            if ($amount > $balance) {
                throw new ApiError('validation_error', 400, null, ['amount' => ["Solde insuffisant ({$balance} FCFA disponibles)."]]);
            }
            $now = now();
            $reference = $this->nextReference($depotId, (int) $now->format('Y'), BankTransaction::DIRECTION_WITHDRAWAL);
            return BankTransaction::create([
                'depot_id' => $depotId,
                'reference' => $reference,
                'direction' => BankTransaction::DIRECTION_WITHDRAWAL,
                'amount' => $amount,
                'description' => trim($description),
                'external_reference' => trim($externalReference),
                'attachment' => $attachment,
                'reverses_id' => null,
                'cancel_reason' => '',
                'created_by_id' => $userId,
                'created_at' => $now,
            ]);
        });
    }

    public function cancelTransaction(BankTransaction $t, string $reason, ?string $attachment, $actor): BankTransaction
    {
        if (! trim($reason)) {
            throw new ApiError('validation_error', 400, null, ['reason' => ["Le motif d'annulation est obligatoire."]]);
        }
        if ($t->reverses_id !== null) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Une contre-operation ne peut pas etre annulee.']]);
        }
        if ($t->reversedBy()->exists()) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Cette transaction a deja ete annulee.']]);
        }
        if (! $actor->isAdmin() && $t->created_by_id !== $actor->id) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Vous ne pouvez annuler que vos propres transactions.']]);
        }
        $opposite = $t->direction === BankTransaction::DIRECTION_DEPOSIT
            ? BankTransaction::DIRECTION_WITHDRAWAL
            : BankTransaction::DIRECTION_DEPOSIT;

        return DB::transaction(function () use ($t, $reason, $attachment, $actor, $opposite) {
            $now = now();
            $reference = $this->nextReference($t->depot_id, (int) $now->format('Y'), $opposite);
            return BankTransaction::create([
                'depot_id' => $t->depot_id,
                'reference' => $reference,
                'direction' => $opposite,
                'amount' => $t->amount,
                'description' => "Annulation de {$t->reference}",
                'external_reference' => '',
                'attachment' => $attachment,
                'reverses_id' => $t->id,
                'cancel_reason' => trim($reason),
                'created_by_id' => $actor->id,
                'created_at' => $now,
            ]);
        });
    }

    public function summary(int $depotId): array
    {
        $deposits = (float) BankTransaction::where('depot_id', $depotId)->where('direction', BankTransaction::DIRECTION_DEPOSIT)->sum('amount');
        $withdrawals = (float) BankTransaction::where('depot_id', $depotId)->where('direction', BankTransaction::DIRECTION_WITHDRAWAL)->sum('amount');
        $countDep = BankTransaction::where('depot_id', $depotId)->where('direction', BankTransaction::DIRECTION_DEPOSIT)->count();
        $countWit = BankTransaction::where('depot_id', $depotId)->where('direction', BankTransaction::DIRECTION_WITHDRAWAL)->count();

        return [
            'total_deposits' => $deposits,
            'total_withdrawals' => $withdrawals,
            'balance' => $deposits - $withdrawals,
            'count_deposits' => $countDep,
            'count_withdrawals' => $countWit,
        ];
    }
}