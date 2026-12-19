<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\CashMovement;
use App\Models\Depot;
use App\Services\AuditService;
use App\Services\CashPolicy;
use App\Services\CashService;
use App\Services\PdfService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CashController extends Controller
{
    private const ORDERING_WHITELIST = ['created_at', '-created_at', 'amount', '-amount', 'reference', '-reference'];

    public function __construct(
        private AuditService $audit,
        private CashPolicy $policy,
        private CashService $service,
        private PdfService $pdf,
    ) {}

    public function movements(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = CashMovement::query()
            ->with(['order', 'createdBy'])
            ->where('depot_id', $depotId);

        if ($d = $request->query('direction')) {
            if (in_array($d, [CashMovement::DIRECTION_IN, CashMovement::DIRECTION_OUT], true)) $query->where('direction', $d);
        }
        if ($c = $request->query('expense_category')) $query->where('expense_category', $c);
        if ($o = $request->query('origin')) {
            if (in_array($o, [CashMovement::ORIGIN_ORDER, CashMovement::ORIGIN_MANUAL], true)) $query->where('origin', $o);
        }
        if ($u = $request->query('created_by')) { if (is_numeric($u)) $query->where('created_by_id', (int) $u); }
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        if ($s = trim((string) $request->query('search', ''))) {
            foreach (preg_split('/\s+/', $s) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('reference', 'like', "%{$w}%")->orWhere('description', 'like', "%{$w}%");
                });
            }
        }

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
            'results' => $rows->map(fn (CashMovement $m) => $this->movementOut($m))->all(),
        ]);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $m = CashMovement::with(['order', 'createdBy'])->find($id);
        if (! $m) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessMovement($request->user(), $m)) throw new ApiError('not_found', 404);
        return response()->json($this->movementOut($m));
    }

    public function entry(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);

        $amount = (float) $request->input('amount', 0);
        $description = (string) $request->input('description', '');
        $attachment = $this->handleAttachment($request);

        $m = $this->service->createEntry($depotId, $amount, $description, $request->user()->id, $attachment);

        $this->audit->log('cash_entry_created', $request->user(), null, $request,
            ['cash_id' => $m->id, 'reference' => $m->reference, 'amount' => (string) $m->amount, 'depot_id' => $depotId]);

        return response()->json($this->movementOut($m->fresh(['order', 'createdBy'])), 201);
    }

    public function expense(Request $request): JsonResponse
    {
        $this->requireManage($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);

        $amount = (float) $request->input('amount', 0);
        $category = (string) $request->input('expense_category', '');
        $description = (string) $request->input('description', '');
        $attachment = $this->handleAttachment($request);

        $m = $this->service->createExpense($depotId, $amount, $category, $description, $request->user()->id, $attachment);

        $this->audit->log('cash_expense_created', $request->user(), null, $request,
            ['cash_id' => $m->id, 'reference' => $m->reference, 'amount' => (string) $m->amount, 'depot_id' => $depotId]);

        return response()->json($this->movementOut($m->fresh(['order', 'createdBy'])), 201);
    }

    public function cancel(Request $request, int $id): JsonResponse
    {
        $this->requireCancel($request);
        $m = CashMovement::find($id);
        if (! $m) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessMovement($request->user(), $m)) throw new ApiError('not_found', 404);

        $reason = (string) $request->input('reason', '');
        $counter = $this->service->cancelMovement($m, $reason, $request->user());

        $this->audit->log('cash_cancelled', $request->user(), null, $request,
            ['original_id' => $m->id, 'reason' => $reason, 'depot_id' => $m->depot_id]);
        $this->audit->log('cash_counter_operation', $request->user(), null, $request,
            ['counter_id' => $counter->id, 'original_id' => $m->id]);

        return response()->json($this->movementOut($counter->fresh(['order', 'createdBy'])), 201);
    }

    public function summary(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);
        return response()->json($this->service->summary($depotId));
    }

    public function attachment(Request $request, int $id): \Symfony\Component\HttpFoundation\StreamedResponse
    {
        $this->requireView($request);
        $m = CashMovement::find($id);
        if (! $m) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessMovement($request->user(), $m)) throw new ApiError('not_found', 404);
        if (! $m->attachment) throw new ApiError('not_found', 404);

        $path = storage_path('app/' . $m->attachment);
        if (! is_file($path)) throw new ApiError('not_found', 404);

        return response()->streamDownload(function () use ($path) {
            readfile($path);
        }, basename($m->attachment));
    }

    public function reportPdf(Request $request)
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = CashMovement::query()
            ->with(['order', 'createdBy', 'reverses', 'reversedBy'])
            ->where('depot_id', $depotId);

        $filters = [];
        if ($d = $request->query('direction')) {
            if (in_array($d, [CashMovement::DIRECTION_IN, CashMovement::DIRECTION_OUT], true)) {
                $query->where('direction', $d);
                $filters[] = ['Direction', $d === 'IN' ? 'Entrees' : 'Sorties'];
            }
        }
        if ($c = $request->query('expense_category')) {
            $query->where('expense_category', $c);
            $filters[] = ['Categorie', $c];
        }
        if ($o = $request->query('origin')) {
            if (in_array($o, [CashMovement::ORIGIN_ORDER, CashMovement::ORIGIN_MANUAL], true)) {
                $query->where('origin', $o);
                $filters[] = ['Origine', $o];
            }
        }
        if ($u = $request->query('created_by')) {
            if (is_numeric($u)) {
                $query->where('created_by_id', (int) $u);
                $filters[] = ['Utilisateur', (string) $u];
            }
        }
        if ($df = $request->query('date_from')) { $query->whereDate('created_at', '>=', $df); $filters[] = ['Du', $df]; }
        if ($dt = $request->query('date_to')) { $query->whereDate('created_at', '<=', $dt); $filters[] = ['Au', $dt]; }
        if ($s = trim((string) $request->query('search', ''))) {
            foreach (preg_split('/\s+/', $s) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('reference', 'like', "%{$w}%")->orWhere('description', 'like', "%{$w}%");
                });
            }
            $filters[] = ['Recherche', $s];
        }

        $query->orderByDesc('created_at')->orderByDesc('id');
        $movements = $query->get();

        $totalIn = (float) $movements->where('direction', CashMovement::DIRECTION_IN)->sum('amount');
        $totalOut = (float) $movements->where('direction', CashMovement::DIRECTION_OUT)->sum('amount');
        $countIn = $movements->where('direction', CashMovement::DIRECTION_IN)->count();
        $countOut = $movements->where('direction', CashMovement::DIRECTION_OUT)->count();

        $pdf = $this->pdf->cashReport(
            $movements, $totalIn, $totalOut, $totalIn - $totalOut,
            $countIn, $countOut, $filters,
            $request->user()->username,
            now()->format('d/m/Y a H:i'),
            Depot::find($depotId)
        );

        $filename = 'rapport_caisse_' . now()->format('Ymd_His') . '.pdf';
        return $pdf->stream($filename);
    }

    // ---------- Helpers ----------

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

    private function requireCancel(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canCancel($request->user())) throw new ApiError('permission_denied', 403);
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

    private function handleAttachment(Request $request): ?string
    {
        if (! $request->hasFile('attachment')) return null;
        $file = $request->file('attachment');
        if (! $file->isValid()) {
            throw new ApiError('validation_error', 400, null, ['attachment' => ['Fichier invalide.']]);
        }
        if ($file->getSize() > 5 * 1024 * 1024) {
            throw new ApiError('validation_error', 400, null, ['attachment' => ['Fichier trop volumineux (5 Mo maximum).']]);
        }
        $mime = $file->getMimeType();
        if (! in_array($mime, ['application/pdf', 'image/jpeg', 'image/png'], true)) {
            throw new ApiError('validation_error', 400, null, ['attachment' => ['Type de fichier non autorise (PDF, JPG, PNG).']]);
        }
        $ext = $file->getClientOriginalExtension() ?: 'bin';
        $dir = 'cash/attachments/' . now()->format('Y/m');
        $name = uniqid('cash_') . '.' . $ext;
        $stored = $file->storeAs($dir, $name, 'local');
        return $stored;
    }

    private function movementOut(CashMovement $m): array
    {
        $dirLabels = CashMovement::directionLabels();
        $catLabels = CashMovement::expenseCategoryLabels();
        $originLabels = CashMovement::originLabels();

        return [
            'id' => $m->id,
            'depot_id' => $m->depot_id,
            'reference' => $m->reference,
            'direction' => $m->direction,
            'direction_label' => $dirLabels[$m->direction] ?? $m->direction,
            'amount' => (float) $m->amount,
            'expense_category' => $m->expense_category,
            'expense_category_label' => $m->expense_category ? ($catLabels[$m->expense_category] ?? $m->expense_category) : null,
            'description' => $m->description,
            'origin' => $m->origin,
            'origin_label' => $originLabels[$m->origin] ?? $m->origin,
            'order' => $m->order ? ['id' => $m->order->id, 'reference' => $m->order->reference] : null,
            'reverses' => $m->reverses_id,
            'reversed_by' => $m->reversedBy()->first()?->id,
            'is_cancelled' => $m->reversedBy()->exists(),
            'is_counter_operation' => $m->reverses_id !== null,
            'cancel_reason' => $m->cancel_reason,
            'has_attachment' => ! empty($m->attachment),
            'created_by' => $m->createdBy ? ['id' => $m->createdBy->id, 'username' => $m->createdBy->username] : null,
            'created_at' => $m->created_at?->toIso8601String(),
        ];
    }
}