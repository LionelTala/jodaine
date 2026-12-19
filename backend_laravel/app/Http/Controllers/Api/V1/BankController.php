<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\BankAccount;
use App\Models\BankTransaction;
use App\Models\Depot;
use App\Services\AuditService;
use App\Services\BankPolicy;
use App\Services\BankService;
use App\Services\PdfService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class BankController extends Controller
{
    private const ORDERING_WHITELIST = ['created_at', '-created_at', 'amount', '-amount', 'reference', '-reference'];

    public function __construct(
        private AuditService $audit,
        private BankPolicy $policy,
        private BankService $service,
        private PdfService $pdf,
    ) {}

    public function account(Request $request): JsonResponse
    {
        if ($request->isMethod('get')) {
            $this->requireView($request);
            $depotId = $this->resolveDepotId($request);
            return response()->json($this->accountOut(BankAccount::forDepot($depotId)));
        }
        // PATCH
        $this->requireManageAccount($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $account = $this->service->updateAccount($depotId, $request->all());
        $this->audit->log('bank_account_updated', $request->user(), null, $request,
            ['depot_id' => $depotId, 'changed' => array_keys($request->all())]);
        return response()->json($this->accountOut($account->fresh()));
    }

    public function transactions(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = BankTransaction::query()
            ->with(['createdBy'])
            ->where('depot_id', $depotId);

        if ($d = $request->query('direction')) {
            if (in_array($d, [BankTransaction::DIRECTION_DEPOSIT, BankTransaction::DIRECTION_WITHDRAWAL], true)) $query->where('direction', $d);
        }
        if ($u = $request->query('created_by')) { if (is_numeric($u)) $query->where('created_by_id', (int) $u); }
        if ($df = $request->query('date_from')) $query->whereDate('created_at', '>=', $df);
        if ($dt = $request->query('date_to')) $query->whereDate('created_at', '<=', $dt);
        $cancelled = $request->query('cancelled');
        if (in_array($cancelled, ['true', 'True', '1'], true)) $query->whereHas('reversedBy');
        elseif (in_array($cancelled, ['false', 'False', '0'], true)) $query->whereDoesntHave('reversedBy');
        if ($s = trim((string) $request->query('search', ''))) {
            foreach (preg_split('/\s+/', $s) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('reference', 'like', "%{$w}%")
                      ->orWhere('description', 'like', "%{$w}%")
                      ->orWhere('external_reference', 'like', "%{$w}%");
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
            'results' => $rows->map(fn (BankTransaction $t) => $this->txOut($t))->all(),
        ]);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $this->requireView($request);
        $t = BankTransaction::with(['createdBy'])->find($id);
        if (! $t) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessTransaction($request->user(), $t)) throw new ApiError('not_found', 404);
        return response()->json($this->txOut($t));
    }

    public function deposit(Request $request): JsonResponse
    {
        $this->requireCreate($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $amount = (float) $request->input('amount', 0);
        $description = (string) $request->input('description', '');
        $externalRef = (string) $request->input('external_reference', '');
        $attachment = $this->handleAttachment($request);

        $t = $this->service->createDeposit($depotId, $amount, $description, $externalRef, $request->user()->id, $attachment);
        $this->audit->log('bank_deposit_created', $request->user(), null, $request,
            ['transaction_id' => $t->id, 'reference' => $t->reference, 'amount' => (string) $t->amount, 'depot_id' => $depotId]);

        return response()->json($this->txOut($t->fresh(['createdBy'])), 201);
    }

    public function withdrawal(Request $request): JsonResponse
    {
        $this->requireCreate($request);
        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $amount = (float) $request->input('amount', 0);
        $description = (string) $request->input('description', '');
        $externalRef = (string) $request->input('external_reference', '');
        $attachment = $this->handleAttachment($request);

        $t = $this->service->createWithdrawal($depotId, $amount, $description, $externalRef, $request->user()->id, $attachment);
        $this->audit->log('bank_withdrawal_created', $request->user(), null, $request,
            ['transaction_id' => $t->id, 'reference' => $t->reference, 'amount' => (string) $t->amount, 'depot_id' => $depotId]);

        return response()->json($this->txOut($t->fresh(['createdBy'])), 201);
    }

    public function cancel(Request $request, int $id): JsonResponse
    {
        $this->requireCancel($request);
        $t = BankTransaction::find($id);
        if (! $t) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessTransaction($request->user(), $t)) throw new ApiError('not_found', 404);

        $reason = (string) $request->input('reason', '');
        $attachment = $this->handleAttachment($request);

        $counter = $this->service->cancelTransaction($t, $reason, $attachment, $request->user());
        $this->audit->log('bank_transaction_cancelled', $request->user(), null, $request,
            ['original_id' => $t->id, 'reason' => $reason, 'depot_id' => $t->depot_id]);
        $this->audit->log('bank_counter_operation', $request->user(), null, $request,
            ['counter_id' => $counter->id, 'original_id' => $t->id]);

        return response()->json($this->txOut($counter->fresh(['createdBy'])), 201);
    }

    public function summary(Request $request): JsonResponse
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);
        return response()->json($this->service->summary($depotId));
    }

    public function attachment(Request $request, int $id)
    {
        $this->requireView($request);
        $t = BankTransaction::find($id);
        if (! $t) throw new ApiError('not_found', 404);
        if (! $this->policy->canAccessTransaction($request->user(), $t)) throw new ApiError('not_found', 404);
        if (! $t->attachment) throw new ApiError('not_found', 404);

        $path = storage_path('app/' . $t->attachment);
        if (! is_file($path)) throw new ApiError('not_found', 404);

        return response()->streamDownload(function () use ($path) {
            readfile($path);
        }, basename($t->attachment));
    }

    public function reportPdf(Request $request)
    {
        $this->requireView($request);
        $depotId = $this->resolveDepotId($request);

        $query = BankTransaction::query()
            ->with(['createdBy', 'reverses', 'reversedBy'])
            ->where('depot_id', $depotId);

        $filters = [];
        if ($d = $request->query('direction')) {
            if (in_array($d, [BankTransaction::DIRECTION_DEPOSIT, BankTransaction::DIRECTION_WITHDRAWAL], true)) {
                $query->where('direction', $d);
                $filters[] = ['Direction', $d === 'DEPOSIT' ? 'Depots' : 'Retraits'];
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
        $cancelled = $request->query('cancelled');
        if (in_array($cancelled, ['true', 'True', '1'], true)) { $query->whereHas('reversedBy'); $filters[] = ['Statut', 'Annulees uniquement']; }
        elseif (in_array($cancelled, ['false', 'False', '0'], true)) { $query->whereDoesntHave('reversedBy'); $filters[] = ['Statut', 'Non annulees uniquement']; }
        if ($s = trim((string) $request->query('search', ''))) {
            foreach (preg_split('/\s+/', $s) as $w) {
                if ($w === '') continue;
                $query->where(function ($q) use ($w) {
                    $q->where('reference', 'like', "%{$w}%")
                      ->orWhere('description', 'like', "%{$w}%")
                      ->orWhere('external_reference', 'like', "%{$w}%");
                });
            }
            $filters[] = ['Recherche', $s];
        }

        $query->orderByDesc('created_at')->orderByDesc('id');
        $transactions = $query->get();

        $totalDep = (float) $transactions->where('direction', BankTransaction::DIRECTION_DEPOSIT)->sum('amount');
        $totalWit = (float) $transactions->where('direction', BankTransaction::DIRECTION_WITHDRAWAL)->sum('amount');

        // Solde d'ouverture (historique avant date_from)
        $opening = 0.0;
        if ($df = $request->query('date_from')) {
            $before = BankTransaction::where('depot_id', $depotId)->whereDate('created_at', '<', $df);
            $depBefore = (float) (clone $before)->where('direction', BankTransaction::DIRECTION_DEPOSIT)->sum('amount');
            $witBefore = (float) (clone $before)->where('direction', BankTransaction::DIRECTION_WITHDRAWAL)->sum('amount');
            $opening = $depBefore - $witBefore;
        }
        $closing = $opening + $totalDep - $totalWit;

        $pdf = $this->pdf->bankReport(
            $transactions, $opening, $totalDep, $totalWit, $closing,
            $transactions->count(), $filters,
            BankAccount::forDepot($depotId),
            $request->user()->username,
            now()->format('d/m/Y a H:i'),
            Depot::find($depotId)
        );

        $filename = 'rapport_banque_' . now()->format('Ymd_His') . '.pdf';
        return $pdf->stream($filename);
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
    private function requireManageAccount(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canManageAccount($request->user())) throw new ApiError('permission_denied', 403);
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
        if (! $file->isValid()) throw new ApiError('validation_error', 400, null, ['attachment' => ['Fichier invalide.']]);
        if ($file->getSize() > 5 * 1024 * 1024) throw new ApiError('validation_error', 400, null, ['attachment' => ['Fichier trop volumineux (5 Mo max).']]);
        $mime = $file->getMimeType();
        if (! in_array($mime, ['application/pdf', 'image/jpeg', 'image/png'], true)) {
            throw new ApiError('validation_error', 400, null, ['attachment' => ['Type de fichier non autorise (PDF, JPG, PNG).']]);
        }
        $ext = $file->getClientOriginalExtension() ?: 'bin';
        $dir = 'banking/attachments/' . now()->format('Y/m');
        $name = uniqid('bank_') . '.' . $ext;
        return $file->storeAs($dir, $name, 'local');
    }

    private function accountOut(BankAccount $a): array
    {
        return [
            'id' => $a->id,
            'depot_id' => $a->depot_id,
            'bank_name' => $a->bank_name,
            'account_holder' => $a->account_holder,
            'account_number' => $a->account_number,
            'extra_info' => $a->extra_info,
            'is_active' => (bool) $a->is_active,
            'created_at' => $a->created_at?->toIso8601String(),
            'updated_at' => $a->updated_at?->toIso8601String(),
        ];
    }

    private function txOut(BankTransaction $t): array
    {
        $labels = BankTransaction::directionLabels();
        return [
            'id' => $t->id,
            'depot_id' => $t->depot_id,
            'reference' => $t->reference,
            'direction' => $t->direction,
            'direction_label' => $labels[$t->direction] ?? $t->direction,
            'amount' => (float) $t->amount,
            'description' => $t->description,
            'external_reference' => $t->external_reference,
            'reverses' => $t->reverses_id,
            'reversed_by' => $t->reversedBy()->first()?->id,
            'is_cancelled' => $t->reversedBy()->exists(),
            'is_counter_operation' => $t->reverses_id !== null,
            'cancel_reason' => $t->cancel_reason,
            'has_attachment' => ! empty($t->attachment),
            'created_by' => $t->createdBy ? ['id' => $t->createdBy->id, 'username' => $t->createdBy->username] : null,
            'created_at' => $t->created_at?->toIso8601String(),
        ];
    }
}