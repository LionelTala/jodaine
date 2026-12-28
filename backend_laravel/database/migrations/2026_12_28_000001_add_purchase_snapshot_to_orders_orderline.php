<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders_orderline', function (Blueprint $table) {
            $table->unsignedInteger('purchase_price_pack_snapshot')->nullable()->after('packaging_type_snapshot');
        });
    }

    public function down(): void
    {
        Schema::table('orders_orderline', function (Blueprint $table) {
            $table->dropColumn('purchase_price_pack_snapshot');
        });
    }
};