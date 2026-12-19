<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\Depot;
use App\Models\Order;
use App\Services\AuditService;
use App\Services\CustomerPolicy;
use App\Services\CustomerService;
use App\Services\OrderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CustomerController extends Controller
{
    private const ORDERING_WHITELIST = [
        'name', '-name', 'city', '-city',
        'created_at', '-created_at', 'updated_at', '-updated_at',
    ];

    public function __construct(
        private AuditService $audit,
        private CustomerPolicy $policy,
        private CustomerService $service,
        private OrderService $orderService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = Customer::query()->with('createdBy')->where('depot_id', $depotId);

        $search = trim((string) $request->query('search', ''));
        if ($search !== '') {
            foreach (preg_split('/\s+/', $search) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('name', 'like', "%{$w}%")
                      ->orWhere('phone', 'like', "%{$w}%")
                      ->orWhere('contact_name', 'like', "%{$w}%")
                      ->orWhere('city', 'like', "%{$w}%")
                      ->orWhere('district', 'like', "%{$w}%");
                });
            }
        }
        if ($t = $request->query('customer_type')) $query->where('customer_type', $t);
        if ($c = trim((string) $request->query('city', ''))) $query->where('city', 'like', "%{$c}%");
        $isActive = $request->query('is_active');
        if (in_array($isActive, ['true', 'True', '1'], true)) $query->where('is_active', true);
        if (in_array($isActive, ['false', 'False', '0'], true)) $query->where('is_active', false);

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
            'results' => $rows->map(fn (Customer $c) => $this->customerOut($c))->all(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);

        $customer = $this->service->create($request->all(), $depotId, $request->user()->id);

        $this->audit->log('customer_created', $request->user(), null, $request,
            ['customer_id' => $customer->id, 'name' => $customer->name, 'depot_id' => $depotId]);

        return response()->json($this->customerOut($customer->fresh('createdBy')), 201);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $customer = Customer::with('createdBy')->find($id);
        if (! $customer) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessCustomer($request->user(), $customer)) throw new ApiError('not_found', 404);

        return response()->json($this->customerOut($customer));
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $this->requireManage($request);
        $customer = Customer::find($id);
        if (! $customer) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessCustomer($request->user(), $customer)) throw new ApiError('not_found', 404);

        $data = $request->all();
        $newActive = $data['is_active'] ?? null;
        unset($data['is_active']);

        if (! empty($data)) {
            $customer = $this->service->update($customer, $data);
            $this->audit->log('customer_updated', $request->user(), null, $request,
                ['customer_id' => $customer->id, 'changed' => array_keys($data), 'depot_id' => $customer->depot_id]);
        }
        if ($newActive !== null && (bool) $newActive !== $customer->is_active) {
            $customer = $this->service->setActive($customer, (bool) $newActive);
            $action = $customer->is_active ? 'customer_activated' : 'customer_deactivated';
            $this->audit->log($action, $request->user(), null, $request,
                ['customer_id' => $customer->id, 'is_active' => $customer->is_active, 'depot_id' => $customer->depot_id]);
        }

        return response()->json($this->customerOut($customer->fresh('createdBy')));
    }

    public function statistics(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $customer = Customer::find($id);
        if (! $customer) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessCustomer($request->user(), $customer)) throw new ApiError('not_found', 404);

        $data = $this->orderService->customerStatistics(
            $customer->id,
            $request->query('date_from'),
            $request->query('date_to')
        );
        return response()->json($data);
    }

    public function orders(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $customer = Customer::find($id);
        if (! $customer) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessCustomer($request->user(), $customer)) throw new ApiError('not_found', 404);

        $user = $request->user();
        $query = Order::query()->where('customer_id', $customer->id)->where('status', Order::STATUS_VALIDATED);
        if (! $user->isAdmin()) $query->where('depot_id', $user->depot_id);
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        $query->orderByDesc('created_at')->orderByDesc('id');

        $count = (clone $query)->count();
        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));
        $rows = $query->skip(($page - 1) * $size)->take($size)->get();

        return response()->json([
            'count' => $count, 'page' => $page, 'page_size' => $size,
            'results' => $rows->map(fn (Order $o) => [
                'id' => $o->id, 'reference' => $o->reference,
                'created_at' => $o->created_at?->toIso8601String(),
                'status' => $o->status, 'payment_status' => $o->payment_status,
                'total_paid' => (float) $o->total_paid,
                'total_discount' => (float) $o->total_discount,
                'detail_url' => "/api/v1/orders/{$o->id}",
            ])->all(),
        ]);
    }

    public function balance(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $customer = Customer::find($id);
        if (! $customer) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessCustomer($request->user(), $customer)) throw new ApiError('not_found', 404);

        $balance = $this->orderService->customerBalance($customer->id);
        return response()->json([
            'customer_id' => $customer->id,
            'total_due' => $balance['total_due'],
            'total_paid' => $balance['total_paid'],
            'balance' => $balance['balance'],
            'credit_limit' => $customer->credit_limit,
        ]);
    }

        public function history(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $customer = Customer::find($id);
        if (! $customer) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessCustomer($request->user(), $customer)) throw new ApiError('not_found', 404);

        $targetLabel = 'customer:' . $customer->id;
        $query = AuditLog::query()
            ->with('actor')
            ->where('target_label', $targetLabel)
            ->whereIn('action', [
                'customer_created', 'customer_updated',
                'customer_activated', 'customer_deactivated',
            ])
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
                'action_label' => $this->actionLabel($log->action),
                'actor' => $log->actor ? ['id' => $log->actor->id, 'username' => $log->actor->username] : null,
                'actor_label' => $log->actor_label,
                'details' => $log->details ?? [],
                'created_at' => $log->created_at?->toIso8601String(),
            ])->all(),
        ]);
    }

    private function actionLabel(string $action): string
    {
        return match ($action) {
            'customer_created' => 'Client cree',
            'customer_updated' => 'Client modifie',
            'customer_activated' => 'Client active',
            'customer_deactivated' => 'Client desactive',
            default => $action,
        };
    }

    private function requireView(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canView($request->user())) throw new ApiError('permission_denied', 403);
    }

    private function requireManage(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canManage($request->user())) throw new ApiError('permission_denied', 403);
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

    private function customerOut(Customer $c): array
    {
        return [
            'id' => $c->id,
            'depot_id' => $c->depot_id,
            'name' => $c->name,
            'customer_type' => $c->customer_type,
            'customer_type_label' => Customer::TYPES[$c->customer_type] ?? $c->customer_type,
            'contact_name' => $c->contact_name,
            'phone' => $c->phone,
            'phone_secondary' => $c->phone_secondary,
            'city' => $c->city,
            'district' => $c->district,
            'address' => $c->address,
            'notes' => $c->notes,
            'is_active' => (bool) $c->is_active,
            'credit_limit' => $c->credit_limit,
            'created_by' => $c->createdBy ? [
                'id' => $c->createdBy->id,
                'username' => $c->createdBy->username,
            ] : null,
            'created_at' => $c->created_at?->toIso8601String(),
            'updated_at' => $c->updated_at?->toIso8601String(),
        ];
    }
}
