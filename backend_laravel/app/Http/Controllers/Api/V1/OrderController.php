<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Depot;
use App\Models\Order;
use App\Models\OrderLine;
use App\Models\OrderLineEmptyReturn;
use App\Models\OrderPayment;
use App\Services\AuditService;
use App\Services\OrderPolicy;
use App\Services\OrderService;
use App\Services\PdfService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OrderController extends Controller
{
    private const ORDERING_WHITELIST = ['created_at', '-created_at', 'total_paid', '-total_paid', 'reference', '-reference'];

    public function __construct(
        private AuditService $audit,
        private OrderPolicy $policy,
        private OrderService $service,
        private PdfService $pdf,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = Order::query()
            ->with(['customer', 'createdBy', 'paymentRecordedBy'])
            ->where('depot_id', $depotId);

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            foreach (preg_split('/\s+/', $search) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('reference', 'like', "%{$w}%")
                      ->orWhereHas('customer', fn ($c) => $c->where('name', 'like', "%{$w}%")->orWhere('phone', 'like', "%{$w}%"));
                });
            }
        }
        if ($c = $request->query('customer')) { if (is_numeric($c)) $query->where('customer_id', (int) $c); }
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        if ($s = $request->query('status')) $query->where('status', $s);
        if ($ps = $request->query('payment_status')) $query->where('payment_status', $ps);

        $ordering = $request->query('ordering', '-created_at');
        if (! in_array($ordering, self::ORDERING_WHITELIST, true)) $ordering = '-created_at';
        $direction = str_starts_with($ordering, '-') ? 'desc' : 'asc';
        $column = ltrim($ordering, '-');
        $query->orderBy($column, $direction)->orderByDesc('id');

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (Order $o) => $this->orderOut($o))->all(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->requireCreate($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);

        $order = $this->service->createOrder($request->all(), $depotId, $request->user()->id);

        $this->audit->log('order_created', $request->user(), null, $request,
            ['order_id' => $order->id, 'reference' => $order->reference, 'depot_id' => $depotId, 'total_paid' => (string) $order->total_paid]);

        return response()->json($this->orderOut($order, true), 201);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $order = Order::with(['customer', 'createdBy', 'paymentRecordedBy', 'lines.product', 'lines.emptyReturns.brand'])->find($id);
        if (! $order) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessOrder($request->user(), $order)) throw new ApiError('not_found', 404);
        return response()->json($this->orderOut($order, true));
    }

    public function cancel(Request $request, int $id): JsonResponse
    {
        $this->requireCancel($request);
        $order = Order::find($id);
        if (! $order) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessOrder($request->user(), $order)) throw new ApiError('not_found', 404);

        $reason = (string) $request->input('reason', '');
        $order = $this->service->cancelOrder($order, $reason, $request->user()->id);

        $this->audit->log('order_cancelled', $request->user(), null, $request,
            ['order_id' => $order->id, 'reference' => $order->reference, 'reason' => $reason, 'depot_id' => $order->depot_id]);

        return response()->json($this->orderOut($order, true));
    }

    public function history(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $order = Order::find($id);
        if (! $order) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessOrder($request->user(), $order)) throw new ApiError('not_found', 404);

        $targetLabel = 'order:' . $order->id;
        $query = AuditLog::query()->with('actor')->where('target_label', $targetLabel)
            ->whereIn('action', ['order_created', 'order_cancelled'])
            ->orderByDesc('created_at')->orderByDesc('id');

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (AuditLog $log) => [
                'id' => $log->id,
                'action' => $log->action,
                'action_label' => $log->action === 'order_created' ? 'Commande creee' : 'Commande annulee',
                'actor' => $log->actor ? ['id' => $log->actor->id, 'username' => $log->actor->username] : null,
                'actor_label' => $log->actor_label,
                'details' => $log->details ?? [],
                'created_at' => $log->created_at?->toIso8601String(),
            ])->all(),
        ]);
    }

    public function byCustomer(Request $request, int $customerId): JsonResponse
    {
        $this->requireView($request);
        $user = $request->user();
        $query = Order::query()->with(['customer', 'createdBy', 'paymentRecordedBy'])->where('customer_id', $customerId);
        if (! $user->isAdmin()) $query->where('depot_id', $user->depot_id);

        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        $ordering = $request->query('ordering', '-created_at');
        if (! in_array($ordering, self::ORDERING_WHITELIST, true)) $ordering = '-created_at';
        $direction = str_starts_with($ordering, '-') ? 'desc' : 'asc';
        $column = ltrim($ordering, '-');
        $query->orderBy($column, $direction)->orderByDesc('id');

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (Order $o) => $this->orderOut($o))->all(),
        ]);
    }

    public function recordPayment(Request $request, int $id): JsonResponse
    {
        $this->requirePay($request);
        $order = Order::find($id);
        if (! $order) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessOrder($request->user(), $order)) throw new ApiError('not_found', 404);

        $amount = (float) $request->input('amount', 0);
        $method = (string) $request->input('method', 'CASH');
        $note = (string) $request->input('note', '');

        $order = $this->service->recordPayment($order, $amount, $method, $note, $request->user()->id);

        $this->audit->log('order_payment_recorded', $request->user(), null, $request,
            ['order_id' => $order->id, 'amount' => $amount, 'method' => $method, 'payment_status' => $order->payment_status]);

        return response()->json($this->orderOut($order->fresh(['customer', 'createdBy', 'paymentRecordedBy', 'lines.product', 'lines.emptyReturns.brand']), true));
    }

    public function listPayments(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $order = Order::find($id);
        if (! $order) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessOrder($request->user(), $order)) throw new ApiError('not_found', 404);

        $payments = $order->payments()->with('createdBy')->orderBy('created_at')->get();
        return response()->json($payments->map(fn (OrderPayment $p) => [
            'id' => $p->id,
            'amount' => (float) $p->amount,
            'method' => $p->method,
            'note' => $p->note,
            'created_by' => $p->createdBy ? ['id' => $p->createdBy->id, 'username' => $p->createdBy->username] : null,
            'created_at' => $p->created_at?->toIso8601String(),
        ])->all());
    }

    public function paid(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = Order::query()
            ->with(['customer', 'createdBy', 'paymentRecordedBy'])
            ->where('depot_id', $depotId)
            ->where('payment_status', Order::PAYMENT_PAID);

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            foreach (preg_split('/\s+/', $search) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('reference', 'like', "%{$w}%")
                      ->orWhereHas('customer', fn ($c) => $c->where('name', 'like', "%{$w}%")->orWhere('phone', 'like', "%{$w}%"));
                });
            }
        }
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        $query->orderByDesc('created_at')->orderByDesc('id');

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (Order $o) => $this->orderOut($o))->all(),
        ]);
    }

    public function debts(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = Order::query()
            ->with(['customer', 'createdBy', 'paymentRecordedBy'])
            ->where('depot_id', $depotId)
            ->whereIn('payment_status', [Order::PAYMENT_PARTIAL, Order::PAYMENT_UNPAID]);

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            foreach (preg_split('/\s+/', $search) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('reference', 'like', "%{$w}%")
                      ->orWhereHas('customer', fn ($c) => $c->where('name', 'like', "%{$w}%")->orWhere('phone', 'like', "%{$w}%"));
                });
            }
        }
        if ($c = $request->query('customer')) { if (is_numeric($c)) $query->where('customer_id', (int) $c); }
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        $query->orderByDesc('created_at')->orderByDesc('id');

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (Order $o) => $this->orderOut($o))->all(),
        ]);
    }

    public function dashboard(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $data = $this->service->dashboard(
            $depotId,
            $request->query('date_from'),
            $request->query('date_to')
        );
        return response()->json($data);
    }
    public function pdf(Request $request, int $id, string $docType)
    {
        $this->requireView($request);
        $order = Order::with(['customer', 'createdBy', 'paymentRecordedBy', 'lines.product'])->find($id);
        if (! $order) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessOrder($request->user(), $order)) throw new ApiError('not_found', 404);

        if ($docType !== 'invoice') {
            throw new ApiError('not_found', 404);
        }

        $pdf = $this->pdf->invoice($order);
        $filename = "facture_{$order->reference}.pdf";
        return $pdf->download($filename);
    }

    // ---------- Helpers ----------

    private function requireView(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canView($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireCreate(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canCreate($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requireCancel(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canCancel($request->user())) throw new ApiError('permission_denied', 403);
    }
    private function requirePay(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canPay($request->user())) throw new ApiError('permission_denied', 403);
    }

    private function resolveDepotId(Request $request): int
    {
        $user = $request->user();
        if (! $user->isAdmin()) {
            if (! $user->depot_id) throw new ApiError('permission_denied', 403);
            return (int) $user->depot_id;
        }
        $depotId = $request->query('depot');
        if (! $depotId || ! is_numeric($depotId)) {
            throw new ApiError('validation_error', 400, null,
                ['depot' => ['Le parametre depot est obligatoire pour un administrateur.']]);
        }
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    private function resolveDepotIdFromPayloadOrQuery(Request $request): int
    {
        $user = $request->user();
        if (! $user->isAdmin()) {
            if (! $user->depot_id) throw new ApiError('permission_denied', 403);
            return (int) $user->depot_id;
        }
        $depotId = $request->input('depot_id') ?? $request->query('depot');
        if (! $depotId || ! is_numeric($depotId)) {
            throw new ApiError('validation_error', 400, null,
                ['depot_id' => ['Le champ depot_id est obligatoire pour un administrateur.']]);
        }
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    private function orderOut(Order $o, bool $withLines = false): array
    {
        $data = [
            'id' => $o->id,
            'depot_id' => $o->depot_id,
            'reference' => $o->reference,
            'customer' => $o->customer ? ['id' => $o->customer->id, 'name' => $o->customer->name, 'phone' => $o->customer->phone] : null,
            'status' => $o->status,
            'payment_status' => $o->payment_status,
            'payment_recorded_at' => $o->payment_recorded_at?->toIso8601String(),
            'payment_recorded_by' => $o->paymentRecordedBy ? ['id' => $o->paymentRecordedBy->id, 'username' => $o->paymentRecordedBy->username] : null,
            'total_catalogue' => (float) $o->total_catalogue,
            'total_discount' => (float) $o->total_discount,
            'total_paid' => (float) $o->total_paid,
            'total_paid_amount' => $o->total_paid_amount,
            'balance_due' => $o->balance_due,
            'notes' => $o->notes,
            'created_by' => $o->createdBy ? ['id' => $o->createdBy->id, 'username' => $o->createdBy->username] : null,
            'created_at' => $o->created_at?->toIso8601String(),
        ];
        if ($withLines && $o->relationLoaded('lines')) {
            $labels = OrderLine::formatLabels();
            $data['lines'] = $o->lines->map(fn (OrderLine $ol) => [
                'id' => $ol->id,
                'product' => $ol->product ? ['id' => $ol->product->id, 'reference' => $ol->product->reference, 'name' => $ol->product->name] : null,
                'format' => $ol->format,
                'format_label' => $labels[$ol->format] ?? $ol->format,
                'quantity' => $ol->quantity,
                'units_per_pack_snapshot' => $ol->units_per_pack_snapshot,
                'packaging_type_snapshot' => $ol->packaging_type_snapshot,
                'catalogue_unit_price' => (float) $ol->catalogue_unit_price,
                'applied_unit_price' => (float) $ol->applied_unit_price,
                'unit_discount' => (float) $ol->unit_discount,
                'line_catalogue_total' => (float) $ol->line_catalogue_total,
                'line_discount_total' => (float) $ol->line_discount_total,
                'line_total' => (float) $ol->line_total,
                'empty_returns' => $ol->emptyReturns->map(fn (OrderLineEmptyReturn $er) => [
                    'brand' => $er->brand ? ['id' => $er->brand->id, 'name' => $er->brand->name] : null,
                    'bottles_returned' => $er->bottles_returned,
                ])->all(),
            ])->all();
        }
        return $data;
    }
}