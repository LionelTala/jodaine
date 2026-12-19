<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders_orderline', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained('orders_order')->cascadeOnDelete();
            $table->foreignId('product_id')->constrained('catalog_product')->restrictOnDelete();
            $table->string('format', 10);
            $table->unsignedInteger('quantity');
            $table->unsignedInteger('units_per_pack_snapshot');
            $table->string('packaging_type_snapshot', 20);
            $table->decimal('catalogue_unit_price', 12, 2);
            $table->decimal('applied_unit_price', 12, 2);
            $table->decimal('unit_discount', 12, 2)->default(0);
            $table->decimal('line_catalogue_total', 12, 2);
            $table->decimal('line_discount_total', 12, 2)->default(0);
            $table->decimal('line_total', 12, 2);

            $table->index(['order_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('orders_orderline');
    }
};