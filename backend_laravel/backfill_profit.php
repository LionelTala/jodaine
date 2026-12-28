<?php
require __DIR__.'/vendor/autoload.php';
$app = require_once __DIR__.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\OrderLine;
use App\Models\Product;
use Illuminate\Support\Facades\DB;

$updated = 0;
DB::table('orders_orderline')
    ->whereNull('purchase_price_pack_snapshot')
    ->orderBy('id')
    ->chunk(500, function ($lines) use (&$updated) {
        foreach ($lines as $l) {
            $p = Product::find($l->product_id);
            if ($p) {
                DB::table('orders_orderline')
                    ->where('id', $l->id)
                    ->update(['purchase_price_pack_snapshot' => $p->purchase_price_pack]);
                $updated++;
            }
        }
    });

echo "Backfill OK : {$updated} lignes mises a jour" . PHP_EOL;