<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\Brand;
use App\Models\CashMovement;
use App\Models\Category;
use App\Models\Customer;
use App\Models\EmptyMovement;
use App\Models\Order;
use App\Models\OrderLine;
use App\Models\OrderLineEmptyReturn;
use App\Models\OrderPayment;
use App\Models\OrderSequence;
use App\Models\Product;
use App\Models\StockMovement;
use Illuminate\Support\Facades\DB;

class OrderService
{
    public function __construct(
        private StockService $stock,
        private EmptiesService $empties,
        private CashService $cash,
    ) {}

    public function nextReference(int $depotId, int $year): string
    {
        $seq = OrderSequence::where('year', $year)->where('depot_id', $depotId)
            ->lockForUpdate()->first();
        if (! $seq) {
            $seq = OrderSequence::create([
                'year' => $year, 'depot_id' => $depotId,
                'last_value' => 0, 'updated_at' => now(),
            ]);
        }
        $seq->last_value += 1;
        $seq->updated_at = now();
        $seq->save();
        return sprintf('CMD-%d-%06d', $year, $seq->last_value);
    }

    /**
     * Convertit (format, quantity) en (packs, bottles) pour le stock.
     */
    public function formatToStock(Product $product, string $format, int $quantity): array
    {
        $upp = $product->units_per_pack;
        if ($format === OrderLine::FORMAT_PACK) return [$quantity, 0];
        if ($format === OrderLine::FORMAT_HALF) {
            $half = intdiv($upp, 2);
            $totalBottles = $quantity * $half;
            $packs = intdiv($totalBottles, $upp);
            $loose = $totalBottles - $packs * $upp;
            return [$packs, $loose];
        }
        if ($format === OrderLine::FORMAT_UNIT) {
            $packs = intdiv($quantity, $upp);
            $loose = $quantity - $packs * $upp;
            return [$packs, $loose];
        }
        throw new ApiError('validation_error', 400, null, ['format' => ["Format inconnu : {$format}"]]);
    }

    public function catalogueUnitPrice(Product $product, string $format): float
    {
        if ($format === OrderLine::FORMAT_PACK) return (float) $product->sale_price_pack;
        if ($format === OrderLine::FORMAT_HALF) {
            if ($product->packaging_type !== Category::PACK_CRATE || ! $product->sale_price_half_pack) {
                throw new ApiError('validation_error', 400, null, ['format' => ['Demi-conditionnement indisponible pour ce produit.']]);
            }
            return (float) $product->sale_price_half_pack;
        }
        if ($format === OrderLine::FORMAT_UNIT) return (float) $product->sale_price_unit;
        throw new ApiError('validation_error', 400, null, ['format' => ["Format inconnu : {$format}"]]);
    }

    /**
     * Crée une commande complète : Order + Lines + stock + retours + paiement initial.
     * Transaction atomique.
     */
    public function createOrder(array $data, int $depotId, ?int $userId): Order
    {
        $customerId = $data['customer'] ?? null;
        $linesData = $data['lines'] ?? [];
        if (! $customerId) throw new ApiError('validation_error', 400, null, ['customer' => ['Le client est obligatoire.']]);
        if (empty($linesData)) throw new ApiError('validation_error', 400, null, ['lines' => ['La commande doit contenir au moins une ligne.']]);

        $customer = Customer::find($customerId);
        if (! $customer) throw new ApiError('validation_error', 400, null, ['customer' => ['Client inconnu.']]);
        if (! $customer->is_active) throw new ApiError('validation_error', 400, null, ['customer' => ['Le client est inactif.']]);
        if ((int) $customer->depot_id !== $depotId) throw new ApiError('not_found', 404);

        $productIds = array_unique(array_map(fn ($l) => (int) ($l['product'] ?? 0), $linesData));
        $products = Product::whereIn('id', $productIds)->get()->keyBy('id');

        $errors = [];
        foreach ($linesData as $i => $line) {
            $pid = (int) ($line['product'] ?? 0);
            if (! $products->has($pid)) { $errors['lines'] = ['Produit inconnu dans une ligne.']; break; }
            $p = $products->get($pid);
            if (! $p->is_active) { $errors['lines'] = ["Produit inactif : {$p->reference}."]; break; }
            if ((int) ($line['quantity'] ?? 0) <= 0) { $errors['lines'] = ['Quantite invalide.']; break; }
            if (! in_array($line['format'] ?? '', [OrderLine::FORMAT_PACK, OrderLine::FORMAT_HALF, OrderLine::FORMAT_UNIT], true)) {
                $errors['lines'] = ['Format invalide.']; break;
            }
            try { $this->catalogueUnitPrice($p, $line['format']); }
            catch (ApiError $e) { $errors['lines'] = [$e->apiDetail]; break; }
        }
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        $initialPayment = (float) ($data['initial_payment'] ?? 0);
        $paidFull = (bool) ($data['paid_full'] ?? false);
        $notes = trim((string) ($data['notes'] ?? ''));

        return DB::transaction(function () use ($depotId, $customer, $linesData, $products, $userId, $initialPayment, $paidFull, $notes) {
            $now = now();
            $reference = $this->nextReference($depotId, (int) $now->format('Y'));

            $order = Order::create([
                'depot_id' => $depotId,
                'reference' => $reference,
                'customer_id' => $customer->id,
                'status' => Order::STATUS_VALIDATED,
                'payment_status' => Order::PAYMENT_UNPAID,
                'payment_recorded_at' => $now,
                'payment_recorded_by_id' => $userId,
                'notes' => $notes,
                'created_by_id' => $userId,
                'created_at' => $now,
            ]);

            $totalCatalogue = 0;
            $totalDiscount = 0;
            $totalPaid = 0;
            $createdLines = [];

            foreach ($linesData as $line) {
                $p = $products->get((int) $line['product']);
                $cataloguePrice = $this->catalogueUnitPrice($p, $line['format']);
                $applied = (float) $line['applied_unit_price'];
                if ($applied <= 0) throw new ApiError('validation_error', 400, null, ['applied_unit_price' => ['Le prix applique doit etre strictement positif.']]);
                $unitDiscount = max($cataloguePrice - $applied, 0);

                $ol = OrderLine::create([
                    'order_id' => $order->id,
                    'product_id' => $p->id,
                    'format' => $line['format'],
                    'quantity' => (int) $line['quantity'],
                    'units_per_pack_snapshot' => $p->units_per_pack,
                    'packaging_type_snapshot' => $p->packaging_type,
                    'catalogue_unit_price' => $cataloguePrice,
                    'applied_unit_price' => $applied,
                    'unit_discount' => $unitDiscount,
                    'line_catalogue_total' => $cataloguePrice * $line['quantity'],
                    'line_discount_total' => $unitDiscount * $line['quantity'],
                    'line_total' => $applied * $line['quantity'],
                ]);
                $createdLines[] = $ol;
                $totalCatalogue += $ol->line_catalogue_total;
                $totalDiscount += $ol->line_discount_total;
                $totalPaid += $ol->line_total;
            }

            Order::where('id', $order->id)->update([
                'total_catalogue' => $totalCatalogue,
                'total_discount' => $totalDiscount,
                'total_paid' => $totalPaid,
            ]);
            $order->refresh();

            // Sortie de stock (idempotent via source_type=sale + source_id=order)
            foreach ($createdLines as $ol) {
                $p = $products->get($ol->product_id);
                [$packs, $bottles] = $this->formatToStock($p, $ol->format, $ol->quantity);
                $qty = $packs * $p->units_per_pack + $bottles;
                $this->stock->recordMovement(
                    $p, $depotId, StockMovement::KIND_SALE, -$qty,
                    "Vente {$order->reference}", $userId, 'sale', (string) $order->id
                );
            }

            // Retours d'emballages attendus
            $returnsByBrand = [];
            foreach ($createdLines as $ol) {
                $p = $products->get($ol->product_id);
                $returned = $this->requiredEmpties($p, $ol->format, $ol->quantity);
                if ($returned > 0 && $p->brand_id) {
                    $brand = Brand::find($p->brand_id);
                    if (! $brand) throw new ApiError('validation_error', 400, null, ['empties' => ["Marque introuvable pour le produit {$p->reference}."]]);
                    $returnsByBrand[$brand->id] = ($returnsByBrand[$brand->id] ?? 0) + $returned;
                    OrderLineEmptyReturn::create([
                        'order_line_id' => $ol->id,
                        'brand_id' => $brand->id,
                        'bottles_returned' => $returned,
                    ]);
                }
            }
            foreach ($returnsByBrand as $brandId => $totalReturned) {
                $this->empties->recordMovement(
                    $depotId, $brandId, EmptyMovement::KIND_RETURN_FROM_CLIENT,
                    $totalReturned, "Retour de vente {$order->reference}", $userId,
                    'order', (string) $order->id
                );
            }

            // Paiement initial : paid_full => tout payer, sinon initial_payment
            $paymentAmount = $paidFull ? $totalPaid : $initialPayment;
            if ($paymentAmount > 0) {
                OrderPayment::create([
                    'order_id' => $order->id,
                    'amount' => $paymentAmount,
                    'method' => $data['payment_method'] ?? 'CASH',
                    'note' => $paidFull ? 'Paiement complet' : ($data['payment_note'] ?? ''),
                    'created_by_id' => $userId,
                    'created_at' => $now,
                ]);
            }

            $order = $this->recomputePaymentStatus($order);
            // Entree de caisse automatique pour la vente
            $this->cash->createOrderEntry($order, $userId);
            return $order->fresh(['customer', 'createdBy', 'paymentRecordedBy', 'lines.product', 'lines.emptyReturns.brand']);
        });
    }

    /**
     * Enregistre un paiement supplémentaire et recalcule le statut.
     */
    public function recordPayment(Order $order, float $amount, string $method, string $note, ?int $userId): Order
    {
        if ($order->status === Order::STATUS_CANCELLED) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Impossible de payer une commande annulee.']]);
        }
        if ($amount <= 0) {
            throw new ApiError('validation_error', 400, null, ['amount' => ['Le montant doit etre strictement positif.']]);
        }
        $balance = (float) $order->total_paid - (float) $order->payments()->sum('amount');
        if ($amount > $balance + 0.01) {
            throw new ApiError('validation_error', 400, null, ['amount' => ["Le montant depasse le solde du ({$balance})."]]);
        }

        return DB::transaction(function () use ($order, $amount, $method, $note, $userId) {
            OrderPayment::create([
                'order_id' => $order->id,
                'amount' => $amount,
                'method' => $method,
                'note' => $note,
                'created_by_id' => $userId,
                'created_at' => now(),
            ]);
            return $this->recomputePaymentStatus($order);
        });
    }

    /**
     * Recalcule payment_status en fonction des paiements enregistrés.
     */
    public function recomputePaymentStatus(Order $order): Order
    {
        $paid = (float) $order->payments()->sum('amount');
        $due = (float) $order->total_paid;
        if ($order->status === Order::STATUS_CANCELLED) {
            $status = Order::PAYMENT_REFUNDED;
        } elseif ($paid <= 0) {
            $status = Order::PAYMENT_UNPAID;
        } elseif ($paid + 0.01 < $due) {
            $status = Order::PAYMENT_PARTIAL;
        } else {
            $status = Order::PAYMENT_PAID;
        }
        $order->payment_status = $status;
        $order->save();
        return $order;
    }

    /**
     * Retourne le nombre de bouteilles vides attendues pour (product, format, quantity).
     */
    public function requiredEmpties(Product $product, string $format, int $quantity): int
    {
        if (! $product->empty_return_required) return 0;
        if ($format === OrderLine::FORMAT_PACK) return $quantity * $product->units_per_pack;
        if ($format === OrderLine::FORMAT_HALF) return $quantity * intdiv($product->units_per_pack, 2);
        if ($format === OrderLine::FORMAT_UNIT) return $quantity;
        return 0;
    }

    /**
     * Annule une commande : restaure le stock, retire les retours d'emballages,
     * passe CANCELLED + REFUNDED.
     */
    public function cancelOrder(Order $order, string $reason, ?int $userId): Order
    {
        if (! trim($reason)) {
            throw new ApiError('validation_error', 400, null, ['reason' => ["Le motif d'annulation est obligatoire."]]);
        }
        if ($order->status === Order::STATUS_CANCELLED) {
            throw new ApiError('validation_error', 400, null, ['detail' => ['Cette commande est deja annulee.']]);
        }

        return DB::transaction(function () use ($order, $reason, $userId) {
            // Restaure le stock (re-crée un mouvement inverse par ligne)
            foreach ($order->lines as $ol) {
                $p = $ol->product;
                [$packs, $bottles] = $this->formatToStock($p, $ol->format, $ol->quantity);
                $qty = $packs * $p->units_per_pack + $bottles;
                $this->stock->recordMovement(
                    $p, $order->depot_id, StockMovement::KIND_CORRECTION, $qty,
                    "Annulation {$order->reference} : {$reason}", $userId,
                    'sale_cancel', (string) $order->id
                );
            }

            // Retire les retours d'emballages (mouvement inverse par marque)
            $returnsByBrand = [];
            foreach ($order->lines as $ol) {
                foreach ($ol->emptyReturns as $er) {
                    $returnsByBrand[$er->brand_id] = ($returnsByBrand[$er->brand_id] ?? 0) + $er->bottles_returned;
                }
            }
            foreach ($returnsByBrand as $brandId => $totalReturned) {
                $this->empties->recordMovement(
                    $order->depot_id, $brandId, EmptyMovement::KIND_CORRECTION,
                    -$totalReturned, "Annulation {$order->reference}", $userId,
                    'sale_cancel', (string) $order->id
                );
            }

            $order->status = Order::STATUS_CANCELLED;
            $order->payment_status = Order::PAYMENT_REFUNDED;
            $order->save();

            // Depense compensatoire pour annuler l'entree de caisse
            $this->cash->createCancelEntry($order, $reason, $userId);

            return $order->fresh(['customer', 'createdBy', 'paymentRecordedBy', 'lines.product', 'lines.emptyReturns.brand']);
        });
    }

    /**
     * Dette totale d'un client : SUM(order.total_paid pour VALIDATED) - SUM(payments).
     */
    public function customerBalance(int $customerId): array
    {
        $orders = Order::where('customer_id', $customerId)
            ->where('status', Order::STATUS_VALIDATED)->get();
        $totalDue = (float) $orders->sum('total_paid');
        $totalPaid = (float) OrderPayment::whereIn('order_id', $orders->pluck('id'))->sum('amount');
        return [
            'total_due' => $totalDue,
            'total_paid' => $totalPaid,
            'balance' => $totalDue - $totalPaid,
        ];
    }

    /**
     * Statistiques agrégées d'un client sur une période (utilisé par /customers/{id}/statistics).
     */
    public function customerStatistics(int $customerId, ?string $dateFrom, ?string $dateTo): array
    {
        $query = Order::where('customer_id', $customerId)
            ->where('status', Order::STATUS_VALIDATED);
        if ($dateFrom) $query->whereDate('created_at', '>=', $dateFrom);
        if ($dateTo) $query->whereDate('created_at', '<=', $dateTo);

        $orders = $query->get();
        $totalOrders = $orders->count();
        $totalAmount = (float) $orders->sum('total_paid');
        $totalDiscount = (float) $orders->sum('total_discount');
        $lastOrderAt = $orders->max('created_at');
        $average = $totalOrders > 0 ? round($totalAmount / $totalOrders, 2) : 0;

        $orderIds = $orders->pluck('id');
        $distinctProducts = OrderLine::whereIn('order_id', $orderIds)->distinct('product_id')->count('product_id');

        $topProducts = OrderLine::whereIn('order_id', $orderIds)
            ->selectRaw('product_id, format, sum(quantity) as qty, sum(line_total) as amount, count(distinct order_id) as order_count')
            ->groupBy('product_id', 'format')
            ->orderByDesc('qty')->orderByDesc('amount')
            ->limit(10)->get()
            ->map(function ($row) {
                $p = Product::with('brand')->find($row->product_id);
                $labels = OrderLine::formatLabels();
                return [
                    'product_id' => $row->product_id,
                    'product_reference' => $p?->reference,
                    'product_name' => $p?->name,
                    'brand_name' => $p?->brand?->name,
                    'format' => $row->format,
                    'format_label' => $labels[$row->format] ?? $row->format,
                    'quantity' => (int) $row->qty,
                    'amount_fcfa' => number_format((float) $row->amount, 2, '.', ''),
                    'order_count' => (int) $row->order_count,
                ];
            })->all();

        return [
            'summary' => [
                'total_orders' => $totalOrders,
                'total_amount_fcfa' => number_format($totalAmount, 2, '.', ''),
                'average_order_amount_fcfa' => number_format($average, 2, '.', ''),
                'total_discount_fcfa' => number_format($totalDiscount, 2, '.', ''),
                'last_order_at' => $lastOrderAt?->toIso8601String(),
                'distinct_products_count' => $distinctProducts,
            ],
            'top_products' => $topProducts,
        ];
    }
    /**
     * Tableau de bord ventes sur une periode (defaut : aujourd'hui).
     */
    public function dashboard(int $depotId, ?string $dateFrom, ?string $dateTo): array
    {
        $from = $dateFrom ?: now()->toDateString();
        $to = $dateTo ?: now()->toDateString();

        $orders = Order::where('depot_id', $depotId)
            ->whereDate('created_at', '>=', $from)
            ->whereDate('created_at', '<=', $to)
            ->get();

        $ordersPaid = $orders->where('payment_status', Order::PAYMENT_PAID);
        $ordersDebt = $orders->whereIn('payment_status', [Order::PAYMENT_PARTIAL, Order::PAYMENT_UNPAID]);

        $paidTotal = (float) $ordersPaid->sum('total_paid');
        $debtTotalDue = (float) $ordersDebt->sum('total_paid');
        $debtTotalPaid = (float) OrderPayment::whereIn('order_id', $ordersDebt->pluck('id'))->sum('amount');

        $customerIdsWithDebt = $ordersDebt->pluck('customer_id')->unique()->values()->all();
        $customerIds = $orders->pluck('customer_id')->unique()->values()->all();

        // Top produits sur la periode
        $orderIds = $orders->pluck('id');
        $topProducts = OrderLine::whereIn('order_id', $orderIds)
            ->selectRaw('product_id, format, sum(quantity) as qty, sum(line_total) as amount, count(distinct order_id) as order_count')
            ->groupBy('product_id', 'format')
            ->orderByDesc('qty')
            ->limit(10)->get()
            ->map(function ($row) {
                $p = Product::with('brand')->find($row->product_id);
                $labels = OrderLine::formatLabels();
                return [
                    'product_id' => $row->product_id,
                    'product_reference' => $p?->reference,
                    'product_name' => $p?->name,
                    'brand_name' => $p?->brand?->name,
                    'format' => $row->format,
                    'format_label' => $labels[$row->format] ?? $row->format,
                    'quantity' => (int) $row->qty,
                    'amount_fcfa' => number_format((float) $row->amount, 2, '.', ''),
                    'order_count' => (int) $row->order_count,
                ];
            })->all();

        // Etat de chaque client sur la periode
        $customersStatus = [];
        foreach ($customerIds as $cid) {
            $c = \App\Models\Customer::find($cid);
            if (! $c) continue;
            $bal = $this->customerBalance($c->id);
            $status = $bal['balance'] > 0.01 ? 'DEBTOR' : 'CLEAR';
            $customersStatus[] = [
                'id' => $c->id,
                'name' => $c->name,
                'phone' => $c->phone,
                'total_due' => $bal['total_due'],
                'total_paid' => $bal['total_paid'],
                'balance' => $bal['balance'],
                'status' => $status,
            ];
        }
        usort($customersStatus, fn ($a, $b) => $b['balance'] <=> $a['balance']);

        return [
            'period' => ['date_from' => $from, 'date_to' => $to],
            'orders_count' => $orders->count(),
            'orders_paid_count' => $ordersPaid->count(),
            'orders_paid_total' => $paidTotal,
            'orders_debt_count' => $ordersDebt->count(),
            'orders_debt_total' => $debtTotalDue,
            'orders_debt_remaining' => $debtTotalDue - $debtTotalPaid,
            'customers_count' => count($customerIds),
            'customers_with_debt_count' => count($customerIdsWithDebt),
            'top_products' => $topProducts,
            'customers_status' => $customersStatus,
        ];
    }
}
