<?php

namespace App\Services;

use App\Models\BankTransaction;
use App\Models\CashMovement;
use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderLine;
use App\Models\Product;
use App\Models\StockLevel;
use App\Models\StockMovement;
use App\Models\User;
use Carbon\Carbon;

class DashboardService
{
    public function __construct(private PermissionRegistry $registry) {}

    /**
     * Resout (label, date_from, date_to) selon period.
     */
    public function resolvePeriod(string $period, ?string $dateFrom, ?string $dateTo): array
    {
        $today = Carbon::today();
        $label = "Aujourd'hui";
        $df = $today->copy();
        $dt = $today->copy();

        switch ($period) {
            case 'today':
                $label = "Aujourd'hui";
                break;
            case 'yesterday':
                $label = 'Hier';
                $df = $today->copy()->subDay();
                $dt = $df->copy();
                break;
            case 'this_week':
                $label = 'Cette semaine';
                $df = $today->copy()->startOfWeek(Carbon::MONDAY);
                $dt = $today->copy();
                break;
            case 'this_month':
                $label = 'Ce mois';
                $df = $today->copy()->startOfMonth();
                $dt = $today->copy();
                break;
            case 'last_month':
                $label = 'Mois precedent';
                $first = $today->copy()->startOfMonth();
                $last = $first->copy()->subDay();
                $df = $last->copy()->startOfMonth();
                $dt = $last->copy();
                break;
            case 'this_year':
                $label = 'Cette annee';
                $df = $today->copy()->startOfYear();
                $dt = $today->copy();
                break;
            case 'custom':
                $label = 'Periode personnalisee';
                try {
                    $df = $dateFrom ? Carbon::parse($dateFrom) : $today->copy();
                    $dt = $dateTo ? Carbon::parse($dateTo) : $today->copy();
                } catch (\Throwable $e) {
                    $df = $today->copy();
                    $dt = $today->copy();
                }
                if ($df->gt($dt)) { [$df, $dt] = [$dt, $df]; }
                break;
            default:
                $label = 'Ce mois';
                $df = $today->copy()->startOfMonth();
                $dt = $today->copy();
        }

        return [$label, $df->toDateString(), $dt->toDateString()];
    }

    /**
     * Filtre une query par depot (si $depotId !== null).
     */
    private function applyDepot($query, ?int $depotId, string $column = 'depot_id')
    {
        if ($depotId !== null) {
            $query->where($column, $depotId);
        }
        return $query;
    }

    // ---------- Sales ----------

    public function salesSummary(?int $depotId, string $df, string $dt): array
    {
        $q = Order::query()
            ->where('status', Order::STATUS_VALIDATED)
            ->whereDate('created_at', '>=', $df)
            ->whereDate('created_at', '<=', $dt);
        $this->applyDepot($q, $depotId);

        $revenue = (float) (clone $q)->sum('total_paid');
        $count = (clone $q)->count();
        $average = $count > 0 ? round($revenue / $count, 2) : 0.0;

        // Top 5 produits (groupes par reference pour eviter les doublons en mode global)
        $orderIds = (clone $q)->pluck('id');
        $top = [];
        if ($orderIds->isNotEmpty()) {
            $rows = OrderLine::whereIn('order_id', $orderIds)
                ->join('catalog_product', 'catalog_product.id', '=', 'orders_orderline.product_id')
                ->selectRaw('catalog_product.reference as ref, catalog_product.name as name, sum(orders_orderline.quantity) as qty, sum(orders_orderline.line_total) as revenue')
                ->groupBy('catalog_product.reference', 'catalog_product.name')
                ->orderByDesc('qty')
                ->limit(5)
                ->get();
            foreach ($rows as $r) {
                $top[] = [
                    'reference' => $r->ref,
                    'name' => $r->name,
                    'quantity' => (int) $r->qty,
                    'revenue' => number_format((float) $r->revenue, 2, '.', ''),
                ];
            }
        }

        return [
            'revenue' => number_format($revenue, 2, '.', ''),
            'orders_count' => $count,
            'average_basket' => number_format($average, 2, '.', ''),
            'top_products' => $top,
        ];
    }

    // ---------- Customers ----------

    public function customersSummary(?int $depotId, string $df, string $dt): array
    {
        $qActive = Customer::query()->where('is_active', true);
        $this->applyDepot($qActive, $depotId);
        $totalActive = (clone $qActive)->count();

        $qCreated = Customer::query()
            ->whereDate('created_at', '>=', $df)
            ->whereDate('created_at', '<=', $dt);
        $this->applyDepot($qCreated, $depotId);
        $created = (clone $qCreated)->count();

        return [
            'total_active' => $totalActive,
            'created_in_period' => $created,
        ];
    }

    // ---------- Stock ----------

    public function stockSummary(?int $depotId, string $df, string $dt): array
    {
        $qLevel = StockLevel::query();
        $this->applyDepot($qLevel, $depotId);
        $levels = (clone $qLevel)->with(['product'])->get();

        $rupture = 0;
        $alert = 0;
        $totalBottles = 0;
        foreach ($levels as $l) {
            $totalBottles += (int) $l->bottles;
            if ((int) $l->bottles === 0) {
                $rupture++;
            } elseif ($l->threshold_packs) {
                $upp = $l->product?->units_per_pack ?: 1;
                $threshold = (int) $l->threshold_packs * $upp;
                if ((int) $l->bottles <= $threshold) {
                    $alert++;
                }
            }
        }

        $qMov = StockMovement::query()
            ->whereDate('created_at', '>=', $df)
            ->whereDate('created_at', '<=', $dt);
        $this->applyDepot($qMov, $depotId);
        $recentMovements = (clone $qMov)->count();

        return [
            'products_in_rupture' => $rupture,
            'products_in_alert' => $alert,
            'recent_movements_count' => $recentMovements,
            'total_bottles' => $totalBottles,
        ];
    }

    // ---------- Cash ----------

    public function cashSummary(?int $depotId, string $df, string $dt): array
    {
        $qPeriod = CashMovement::query()
            ->whereDate('created_at', '>=', $df)
            ->whereDate('created_at', '<=', $dt);
        $this->applyDepot($qPeriod, $depotId);

        $totalIn = (float) (clone $qPeriod)->where('direction', CashMovement::DIRECTION_IN)->sum('amount');
        $totalOut = (float) (clone $qPeriod)->where('direction', CashMovement::DIRECTION_OUT)->sum('amount');

        $qAll = CashMovement::query();
        $this->applyDepot($qAll, $depotId);
        $allIn = (float) (clone $qAll)->where('direction', CashMovement::DIRECTION_IN)->sum('amount');
        $allOut = (float) (clone $qAll)->where('direction', CashMovement::DIRECTION_OUT)->sum('amount');

        return [
            'total_in' => number_format($totalIn, 2, '.', ''),
            'total_out' => number_format($totalOut, 2, '.', ''),
            'balance' => number_format($totalIn - $totalOut, 2, '.', ''),
            'balance_all_time' => number_format($allIn - $allOut, 2, '.', ''),
        ];
    }

    // ---------- Banking ----------

    public function bankingSummary(?int $depotId, string $df, string $dt): array
    {
        $qPeriod = BankTransaction::query()
            ->whereDate('created_at', '>=', $df)
            ->whereDate('created_at', '<=', $dt);
        $this->applyDepot($qPeriod, $depotId);

        $dep = (float) (clone $qPeriod)->where('direction', BankTransaction::DIRECTION_DEPOSIT)->sum('amount');
        $wit = (float) (clone $qPeriod)->where('direction', BankTransaction::DIRECTION_WITHDRAWAL)->sum('amount');
        $depCount = (clone $qPeriod)->where('direction', BankTransaction::DIRECTION_DEPOSIT)->count();
        $witCount = (clone $qPeriod)->where('direction', BankTransaction::DIRECTION_WITHDRAWAL)->count();

        $qAll = BankTransaction::query();
        $this->applyDepot($qAll, $depotId);
        $allIn = (float) (clone $qAll)->where('direction', BankTransaction::DIRECTION_DEPOSIT)->sum('amount');
        $allOut = (float) (clone $qAll)->where('direction', BankTransaction::DIRECTION_WITHDRAWAL)->sum('amount');

        return [
            'deposits_in_period' => number_format($dep, 2, '.', ''),
            'withdrawals_in_period' => number_format($wit, 2, '.', ''),
            'balance_all_time' => number_format($allIn - $allOut, 2, '.', ''),
            'deposits_count' => $depCount,
            'withdrawals_count' => $witCount,
        ];
    }

    // ---------- Agregat global ----------

    /**
     * @param int|null $depotId  null = mode global (tous depots), int = depot specifique
     */
    public function buildSummary(User $user, ?int $depotId, string $period, ?string $dateFrom, ?string $dateTo): array
    {
        [$label, $df, $dt] = $this->resolvePeriod($period, $dateFrom, $dateTo);

        $modules = [
            'sales' => null,
            'customers' => null,
            'stock' => null,
            'cash' => null,
            'banking' => null,
        ];

        if ($this->registry->userHasPermission($user, 'orders.view')) {
            $modules['sales'] = $this->salesSummary($depotId, $df, $dt);
        }
        if ($this->registry->userHasPermission($user, 'customers.view')) {
            $modules['customers'] = $this->customersSummary($depotId, $df, $dt);
        }
        if ($this->registry->userHasPermission($user, 'stock.view')) {
            $modules['stock'] = $this->stockSummary($depotId, $df, $dt);
        }
        if ($this->registry->userHasPermission($user, 'cash.view')) {
            $modules['cash'] = $this->cashSummary($depotId, $df, $dt);
        }
        // Banking : permission ET role admin (defense en profondeur, comme Django)
        if ($this->registry->userHasPermission($user, 'banking.view')
            && in_array($user->role, [User::ROLE_ADMIN, User::ROLE_SUPER_ADMIN], true)) {
            $modules['banking'] = $this->bankingSummary($depotId, $df, $dt);
        }

        return [
            'period' => [
                'code' => $period,
                'label' => $label,
                'date_from' => $df,
                'date_to' => $dt,
            ],
            'depot_id' => $depotId,
            'scope' => $depotId === null ? 'GLOBAL' : 'DEPOT',
            'modules' => $modules,
        ];
    }
}