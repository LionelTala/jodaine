<?php

namespace App\Services;

use App\Models\BankAccount;
use App\Models\CashMovement;
use App\Models\Order;
use Barryvdh\DomPDF\Facade\Pdf;

class PdfService
{
    public function invoice(Order $order)
    {
        $order->load(['customer', 'lines.product', 'paymentRecordedBy', 'depot']);
        $depot = $order->depot;
        return Pdf::loadView('pdf.invoice', ['order' => $order, 'depot' => $depot])
            ->setPaper('A4', 'portrait');
    }

    public function cashReport(
        iterable $movements,
        float $totalIn,
        float $totalOut,
        float $balance,
        int $countIn,
        int $countOut,
        array $filters,
        string $generatedBy,
        string $generatedAt,
        ?\App\Models\Depot $depot = null
    ) {
        return Pdf::loadView('pdf.cash-report', [
            'movements' => $movements,
            'total_in' => $totalIn,
            'total_out' => $totalOut,
            'balance' => $balance,
            'count_in' => $countIn,
            'count_out' => $countOut,
            'filters' => $filters,
            'generated_by' => $generatedBy,
            'generated_at' => $generatedAt,
            'depot' => $depot,
        ])->setPaper('A4', 'portrait');
    }

    public function bankReport(
        iterable $transactions,
        float $opening,
        float $totalDeposits,
        float $totalWithdrawals,
        float $closing,
        int $totalCount,
        array $filters,
        ?BankAccount $account,
        string $generatedBy,
        string $generatedAt
    ) {
        return Pdf::loadView('pdf.bank-report', [
            'transactions' => $transactions,
            'opening' => $opening,
            'total_deposits' => $totalDeposits,
            'total_withdrawals' => $totalWithdrawals,
            'closing' => $closing,
            'total_count' => $totalCount,
            'filters' => $filters,
            'account' => $account,
            'generated_by' => $generatedBy,
            'generated_at' => $generatedAt,
        ])->setPaper('A4', 'portrait');
    }
    public function procurementPdf(
        array $lines,
        int $totalPacks,
        ?\App\Models\Depot $depot,
        string $reference,
        string $generatedBy,
        string $generatedAt
    ) {
        return Pdf::loadView('pdf.procurement', [
            'lines' => $lines,
            'totalPacks' => $totalPacks,
            'depot' => $depot,
            'reference' => $reference,
            'generated_by' => $generatedBy,
            'generated_at' => $generatedAt,
        ])->setPaper('A4', 'portrait');
    }

    public function financeReport(
        array $summary,
        array $byFormatRows,
        array $productRows,
        array $topProducts,
        array $period,
        string $scope,
        ?int $depotId,
        string $generatedBy,
        string $generatedAt
    ) {
        return Pdf::loadView('pdf.finance-report', [
            'summary' => $summary,
            'byFormatRows' => $byFormatRows,
            'productRows' => $productRows,
            'topProducts' => $topProducts,
            'period' => $period,
            'scope' => $scope,
            'depotId' => $depotId,
            'generatedBy' => $generatedBy,
            'generatedAt' => $generatedAt,
        ])->setPaper('A4', 'portrait');
    }
}