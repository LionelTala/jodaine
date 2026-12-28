<?php

namespace App\Services;

use App\Models\Order;
use App\Models\OrderLine;

class FinanceService
{
    /**
     * Resume global des benefices sur une periode.
     * Le cout est calcule proportionnellement au format vendu
     * (PACK, HALF, UNIT) a partir du purchase_price_pack_snapshot.
     */
    public function summary(?int $depotId, string $df, string $dt): array
    {
        $orders = Order::query()
            ->where('status', Order::STATUS_VALIDATED)
            ->whereDate('created_at', '>=', $df)
            ->whereDate('created_at', '<=', $dt);
        if ($depotId !== null) $orders->where('depot_id', $depotId);
        $orderIds = (clone $orders)->pluck('id');

        $lines = OrderLine::query()->whereIn('order_id', $orderIds)->with('product.brand')->get();

        $totalRevenue = 0.0;
        $totalCost = 0.0;
        $byProduct = [];
        $byFormat = [
            'PACK' => ['quantity' => 0, 'revenue' => 0.0, 'cost' => 0.0, 'profit' => 0.0],
            'HALF' => ['quantity' => 0, 'revenue' => 0.0, 'cost' => 0.0, 'profit' => 0.0],
            'UNIT' => ['quantity' => 0, 'revenue' => 0.0, 'cost' => 0.0, 'profit' => 0.0],
        ];

        foreach ($lines as $l) {
            $revenue = (float) $l->line_total;
            $cost = $this->lineCost($l);
            $totalRevenue += $revenue;
            $totalCost += $cost;

            $fmt = $l->format;
            if (isset($byFormat[$fmt])) {
                $byFormat[$fmt]['quantity'] += (int) $l->quantity;
                $byFormat[$fmt]['revenue'] += $revenue;
                $byFormat[$fmt]['cost'] += $cost;
            }

            $pid = $l->product_id;
            if (! isset($byProduct[$pid])) {
                $p = $l->product;
                $byProduct[$pid] = [
                    'product_id' => $pid,
                    'reference' => $p?->reference,
                    'name' => $p?->name,
                    'brand' => $p?->brand?->name,
                    'quantity_sold' => 0,
                    'revenue' => 0.0,
                    'cost' => 0.0,
                    'profit' => 0.0,
                ];
            }
            $byProduct[$pid]['quantity_sold'] += (int) $l->quantity;
            $byProduct[$pid]['revenue'] += $revenue;
            $byProduct[$pid]['cost'] += $cost;
        }
        foreach ($byProduct as &$bp) {
            $bp['profit'] = $bp['revenue'] - $bp['cost'];
            $bp['margin_percent'] = $bp['revenue'] > 0 ? round(($bp['profit'] / $bp['revenue']) * 100, 2) : 0.0;
        }
        unset($bp);

        foreach ($byFormat as &$bf) {
            $bf['profit'] = $bf['revenue'] - $bf['cost'];
            $bf['margin_percent'] = $bf['revenue'] > 0 ? round(($bf['profit'] / $bf['revenue']) * 100, 2) : 0.0;
        }
        unset($bf);

        $totalProfit = $totalRevenue - $totalCost;
        $marginPercent = $totalRevenue > 0 ? round(($totalProfit / $totalRevenue) * 100, 2) : 0.0;

        usort($byProduct, fn ($a, $b) => $b['profit'] <=> $a['profit']);
        $topProducts = array_slice($byProduct, 0, 10);

        return [
            'period' => ['date_from' => $df, 'date_to' => $dt],
            'total_revenue' => round($totalRevenue, 2),
            'total_cost' => round($totalCost, 2),
            'total_profit' => round($totalProfit, 2),
            'margin_percent' => $marginPercent,
            'orders_count' => (clone $orders)->count(),
            'lines_count' => $lines->count(),
            'by_format' => $byFormat,
            'top_products' => $topProducts,
        ];
    }

    public function byProduct(?int $depotId, string $df, string $dt, int $page, int $size): array
    {
        $orders = Order::query()
            ->where('status', Order::STATUS_VALIDATED)
            ->whereDate('created_at', '>=', $df)
            ->whereDate('created_at', '<=', $dt);
        if ($depotId !== null) $orders->where('depot_id', $depotId);
        $orderIds = (clone $orders)->pluck('id');

        $lines = OrderLine::query()->whereIn('order_id', $orderIds)->with(['product.brand'])->get();

        $byProduct = [];
        foreach ($lines as $l) {
            $pid = $l->product_id;
            if (! isset($byProduct[$pid])) {
                $p = $l->product;
                $byProduct[$pid] = [
                    'product_id' => $pid,
                    'reference' => $p?->reference,
                    'name' => $p?->name,
                    'brand' => $p?->brand?->name,
                    'quantity_sold' => 0,
                    'revenue' => 0.0,
                    'cost' => 0.0,
                    'profit' => 0.0,
                ];
            }
            $byProduct[$pid]['quantity_sold'] += (int) $l->quantity;
            $byProduct[$pid]['revenue'] += (float) $l->line_total;
            $byProduct[$pid]['cost'] += $this->lineCost($l);
        }
        foreach ($byProduct as &$bp) {
            $bp['profit'] = $bp['revenue'] - $bp['cost'];
            $bp['margin_percent'] = $bp['revenue'] > 0 ? round(($bp['profit'] / $bp['revenue']) * 100, 2) : 0.0;
        }
        unset($bp);

        usort($byProduct, fn ($a, $b) => $b['profit'] <=> $a['profit']);

        $count = count($byProduct);
        $start = ($page - 1) * $size;
        $rows = array_slice($byProduct, $start, $size);

        return ['count' => $count, 'page' => $page, 'page_size' => $size, 'results' => $rows];
    }

    /**
     * Cout d'une ligne de commande, proportionnel au format vendu.
     * Le purchase_price_pack_snapshot = prix d'achat d'un casier complet.
     *  PACK : purchase * quantity
     *  HALF : (purchase / 2) * quantity
     *  UNIT : (purchase / units_per_pack_snapshot) * quantity
     */
    private function lineCost(OrderLine $l): float
    {
        $purchase = (float) ($l->purchase_price_pack_snapshot ?? 0);
        // Fallback : si pas de snapshot (vieille commande), on utilise le prix actuel
        if ($purchase <= 0 && $l->product) {
            $purchase = (float) $l->product->purchase_price_pack;
        }
        $qty = (int) $l->quantity;
        $upp = max((int) $l->units_per_pack_snapshot, 1);

        return match ($l->format) {
            OrderLine::FORMAT_PACK => $purchase * $qty,
            OrderLine::FORMAT_HALF => ($purchase / 2) * $qty,
            OrderLine::FORMAT_UNIT => ($purchase / $upp) * $qty,
            default => 0.0,
        };
    }
    /**
     * Evolution des benefices par granularite (jour/semaine/mois).
     */
    public function evolution(?int $depotId, string $df, string $dt, string $granularity = 'day'): array
    {
        $orders = Order::query()
            ->where('status', Order::STATUS_VALIDATED)
            ->whereDate('created_at', '>=', $df)
            ->whereDate('created_at', '<=', $dt);
        if ($depotId !== null) $orders->where('depot_id', $depotId);
        $orderIds = (clone $orders)->pluck('id');

        $lines = OrderLine::query()
            ->join('orders_order', 'orders_order.id', '=', 'orders_orderline.order_id')
            ->whereIn('orders_orderline.order_id', $orderIds)
            ->selectRaw('orders_orderline.*, DATE(orders_order.created_at) as order_day')
            ->get();

        // Grouper par granularite
        $grouped = [];
        foreach ($lines as $l) {
            $day = $l->order_day;
            $key = match ($granularity) {
                'week' => date('Y-W', strtotime($day)),
                'month' => date('Y-m', strtotime($day)),
                default => $day,
            };
            if (! isset($grouped[$key])) {
                $grouped[$key] = ['date' => $key, 'revenue' => 0.0, 'cost' => 0.0, 'profit' => 0.0, 'orders_count' => 0, '_order_ids' => []];
            }
            $grouped[$key]['revenue'] += (float) $l->line_total;
            $grouped[$key]['cost'] += $this->lineCost($l);
            $grouped[$key]['_order_ids'][$l->order_id] = true;
        }

        $series = [];
        foreach ($grouped as $key => $data) {
            $series[] = [
                'date' => $data['date'],
                'revenue' => round($data['revenue'], 2),
                'cost' => round($data['cost'], 2),
                'profit' => round($data['revenue'] - $data['cost'], 2),
                'orders_count' => count($data['_order_ids']),
            ];
        }
        usort($series, fn ($a, $b) => strcmp($a['date'], $b['date']));

        $totalRevenue = array_sum(array_column($series, 'revenue'));
        $totalCost = array_sum(array_column($series, 'cost'));
        $totalProfit = $totalRevenue - $totalCost;

        // Meilleur / pire jour
        $bestDay = null;
        $worstDay = null;
        foreach ($series as $s) {
            if ($bestDay === null || $s['profit'] > $bestDay['profit']) $bestDay = $s;
            if ($worstDay === null || $s['profit'] < $worstDay['profit']) $worstDay = $s;
        }

        // Tendance vs periode precedente
        $days = (strtotime($dt) - strtotime($df)) / 86400 + 1;
        $prevDf = date('Y-m-d', strtotime($df) - $days * 86400);
        $prevDt = date('Y-m-d', strtotime($df) - 86400);
        $prevOrders = Order::query()
            ->where('status', Order::STATUS_VALIDATED)
            ->whereDate('created_at', '>=', $prevDf)
            ->whereDate('created_at', '<=', $prevDt);
        if ($depotId !== null) $prevOrders->where('depot_id', $depotId);
        $prevOrderIds = (clone $prevOrders)->pluck('id');
        $prevLines = OrderLine::query()->whereIn('order_id', $prevOrderIds)->get();
        $prevProfit = 0.0;
        foreach ($prevLines as $l) {
            $prevProfit += (float) $l->line_total - $this->lineCost($l);
        }
        $changePercent = $prevProfit != 0 ? round((($totalProfit - $prevProfit) / abs($prevProfit)) * 100, 2) : 0.0;
        $direction = $changePercent > 5 ? 'up' : ($changePercent < -5 ? 'down' : 'stable');

        // Benefice moyen par point (jour/semaine/mois)
        $averageProfit = count($series) > 0 ? round(array_sum(array_column($series, 'profit')) / count($series), 2) : 0.0;

        return [
            'period' => ['date_from' => $df, 'date_to' => $dt],
            'granularity' => $granularity,
            'series' => $series,
            'totals' => [
                'revenue' => round($totalRevenue, 2),
                'cost' => round($totalCost, 2),
                'profit' => round($totalProfit, 2),
            ],
            'trend' => [
                'profit_direction' => $direction,
                'profit_change_percent' => $changePercent,
                'previous_profit' => round($prevProfit, 2),
                'average_profit' => $averageProfit,
                'best_day' => $bestDay,
                'worst_day' => $worstDay,
            ],
        ];
    }
}