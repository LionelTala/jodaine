<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\Depot;
use App\Services\FinanceService;
use App\Services\PdfService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class FinanceController extends Controller
{
    public function __construct(private FinanceService $service, private PdfService $pdf) {}

    private function requireAdmin(Request $request): void
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! $request->user()->isAdmin()) throw new ApiError('permission_denied', 403);
    }

    private function resolveDepotIdOptional(Request $request): ?int
    {
        $depotId = $request->query('depot');
        if (! $depotId || ! is_numeric($depotId)) return null;
        $depot = Depot::find((int) $depotId);
        if (! $depot) throw new ApiError('not_found', 404);
        return (int) $depot->id;
    }

    public function summary(Request $request): JsonResponse
    {
        $this->requireAdmin($request);
        $depotId = $this->resolveDepotIdOptional($request);

        $period = (string) $request->query('period', 'today');
        [$label, $df, $dt] = $this->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $data = $this->service->summary($depotId, $df, $dt);
        $data['period']['code'] = $period;
        $data['period']['label'] = $label;
        $data['depot_id'] = $depotId;
        $data['scope'] = $depotId === null ? 'GLOBAL' : 'DEPOT';

        return response()->json($data);
    }

    public function byProduct(Request $request): JsonResponse
    {
        $this->requireAdmin($request);
        $depotId = $this->resolveDepotIdOptional($request);

        $period = (string) $request->query('period', 'today');
        [, $df, $dt] = $this->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $page = max(1, (int) $request->query('page', 1));
        $size = max(1, min((int) $request->query('page_size', 20), 100));

        $data = $this->service->byProduct($depotId, $df, $dt, $page, $size);
        return response()->json($data);
    }

    public function reportPdf(Request $request)
    {
        $this->requireAdmin($request);
        $depotId = $this->resolveDepotIdOptional($request);

        $period = (string) $request->query('period', 'today');
        [$label, $df, $dt] = $this->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $summary = $this->service->summary($depotId, $df, $dt);
        $byProduct = $this->service->byProduct($depotId, $df, $dt, 1, 999999);
        $productRows = $byProduct['results'] ?? [];

        $byFormatRows = [];
        foreach (['PACK' => 'Casier', 'HALF' => 'Demi-casier', 'UNIT' => 'Bouteille'] as $key => $labelFmt) {
            $info = $summary['by_format'][$key] ?? null;
            if (! $info) continue;
            $byFormatRows[] = [
                'format' => $key,
                'label' => $labelFmt,
                'quantity' => $info['quantity'] ?? 0,
                'revenue' => (float) ($info['revenue'] ?? 0),
                'cost' => (float) ($info['cost'] ?? 0),
                'profit' => (float) ($info['profit'] ?? 0),
                'margin_percent' => (float) ($info['margin_percent'] ?? 0),
                'is_best' => (bool) ($info['is_best'] ?? false),
            ];
        }

        $topProducts = [];
        foreach ($summary['top_products'] ?? [] as $p) {
            $topProducts[] = [
                'product_id' => $p['product_id'] ?? null,
                'reference' => $p['reference'] ?? null,
                'name' => $p['name'] ?? '',
                'brand' => $p['brand'] ?? null,
                'quantity_sold' => $p['quantity_sold'] ?? 0,
                'revenue' => (float) ($p['revenue'] ?? 0),
                'cost' => (float) ($p['cost'] ?? 0),
                'profit' => (float) ($p['profit'] ?? 0),
                'margin_percent' => (float) ($p['margin_percent'] ?? 0),
            ];
        }

        $pdf = $this->pdf->financeReport(
            $summary,
            $byFormatRows,
            $productRows,
            $topProducts,
            ['label' => $label, 'date_from' => $df, 'date_to' => $dt],
            $depotId === null ? 'GLOBAL' : 'DEPOT',
            $depotId,
            $request->user()->username,
            now()->format('d/m/Y a H:i')
        );

        $filename = 'rapport_financier_' . now()->format('Ymd_His') . '.pdf';
        return $pdf->stream($filename);
    }

    private function resolvePeriod(string $period, ?string $dateFrom, ?string $dateTo): array
    {
        $today = now()->toDateString();
        $df = $today; $dt = $today; $label = "Aujourd'hui";
        switch ($period) {
            case 'today': $label = "Aujourd'hui"; break;
            case 'yesterday': $df = now()->subDay()->toDateString(); $dt = $df; $label = 'Hier'; break;
            case 'this_week': $df = now()->startOfWeek()->toDateString(); $dt = $today; $label = 'Cette semaine'; break;
            case 'this_month': $df = now()->startOfMonth()->toDateString(); $dt = $today; $label = 'Ce mois'; break;
            case 'last_month':
                $first = now()->startOfMonth()->subDay();
                $df = $first->copy()->startOfMonth()->toDateString();
                $dt = $first->copy()->endOfMonth()->toDateString();
                $label = 'Mois precedent';
                break;
            case 'this_year': $df = now()->startOfYear()->toDateString(); $dt = $today; $label = 'Cette annee'; break;
            case 'custom':
                $label = 'Periode personnalisee';
                $df = $dateFrom ?: $today;
                $dt = $dateTo ?: $today;
                if ($df > $dt) { [$df, $dt] = [$dt, $df]; }
                break;
        }
        return [$label, $df, $dt];
    }

    public function evolution(Request $request): JsonResponse
    {
        $this->requireAdmin($request);
        $depotId = $this->resolveDepotIdOptional($request);

        $period = (string) $request->query('period', 'this_month');
        [$label, $df, $dt] = $this->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $granularity = (string) $request->query('granularity', 'day');
        if (! in_array($granularity, ['day', 'week', 'month'], true)) $granularity = 'day';

        $data = $this->service->evolution($depotId, $df, $dt, $granularity);
        $data['period']['code'] = $period;
        $data['period']['label'] = $label;
        $data['depot_id'] = $depotId;

        return response()->json($data);
    }
}