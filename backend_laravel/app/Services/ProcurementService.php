<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\Product;
use Illuminate\Support\Str;

class ProcurementService
{
    public function generateReference(): string
    {
        return sprintf('BON-%s-%s', now()->format('Ymd-His'), Str::upper(Str::random(4)));
    }

    public function buildOrderLines(array $linesInput, int $depotId): array
    {
        if (empty($linesInput)) {
            throw new ApiError('validation_error', 400, null, ['lines' => ['La commande doit contenir au moins une ligne.']]);
        }
        $ids = array_map(fn ($l) => (int) ($l['product'] ?? 0), $linesInput);
        $products = Product::whereIn('id', $ids)->where('is_active', true)->where('depot_id', $depotId)->with(['brand'])->get()->keyBy('id');
        $lines = [];
        foreach ($linesInput as $raw) {
            $pid = (int) ($raw['product'] ?? 0);
            if (! $products->has($pid)) {
                throw new ApiError('validation_error', 400, null, ['lines' => ["Produit {$pid} introuvable ou inactif dans ce depot."]]);
            }
            $qty = (int) ($raw['quantity_packs'] ?? 0);
            if ($qty < 1) {
                throw new ApiError('validation_error', 400, null, ['lines' => ['La quantite doit etre au moins 1 pack.']]);
            }
            $p = $products->get($pid);
            $lines[] = [
                'product_id' => $p->id, 'reference' => $p->reference, 'name' => $p->name,
                'brand' => $p->brand?->name ?? '', 'pack_label' => $p->pack_label,
                'units_per_pack' => $p->units_per_pack, 'quantity_packs' => $qty,
                'purchase_price_pack' => (int) $p->purchase_price_pack,
                'line_total' => (int) $p->purchase_price_pack * $qty,
            ];
        }
        return $lines;
    }
}