<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Depot;
use App\Services\AuditService;
use App\Services\PdfService;
use App\Services\ProcurementPolicy;
use App\Services\ProcurementService;
use Illuminate\Http\Request;

class ProcurementController extends Controller
{
    public function __construct(
        private AuditService $audit,
        private PdfService $pdf,
        private ProcurementPolicy $policy,
        private ProcurementService $service,
    ) {}

    public function orderPdf(Request $request)
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $this->policy->canCreate($request->user())) throw new ApiError('permission_denied', 403);

        $depotId = $this->resolveDepotIdFromPayloadOrQuery($request);
        $linesInput = $request->input('lines', []);
        if (! is_array($linesInput)) {
            throw new ApiError('validation_error', 400, null, ['lines' => ['Le champ lines doit etre une liste.']]);
        }

        $lines = $this->service->buildOrderLines($linesInput, $depotId);
        $totalPacks = array_sum(array_column($lines, 'quantity_packs'));
        $reference = $this->service->generateReference();
        $depot = Depot::find($depotId);
        $generatedAt = now()->format('d/m/Y a H:i');
        $generatedBy = $request->user()->username;

        $pdf = $this->pdf->procurementPdf($lines, $totalPacks, $depot, $reference, $generatedBy, $generatedAt);

        $totalAmount = array_sum(array_column($lines, 'line_total'));
        $this->audit->log('procurement_pdf_generated', $request->user(), null, $request, [
            'reference' => $reference,
            'line_count' => count($lines),
            'total' => (string) $totalAmount,
        ]);

        $filename = 'bon_approvisionnement_' . now()->format('Ymd_His') . '.pdf';
        return $pdf->download($filename);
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
}