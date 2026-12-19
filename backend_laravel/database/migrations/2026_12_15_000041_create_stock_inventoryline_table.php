<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_inventoryline', function (Blueprint $table) {
            $table->id();
            $table->foreignId('inventory_id')->constrained('stock_inventory')->cascadeOnDelete();
            $table->foreignId('product_id')->constrained('catalog_product')->restrictOnDelete();
            $table->boolean('excluded')->default(false);
            $table->unsignedInteger('units_per_pack')->default(1);
            $table->unsignedInteger('theoretical_bottles')->nullable();
            $table->unsignedInteger('counted_packs')->nullable();
            $table->unsignedInteger('counted_loose_bottles')->nullable();
            $table->unsignedInteger('counted_total_bottles')->nullable();
            $table->integer('variance_bottles')->nullable();
            $table->string('justification', 255)->default('');
            $table->foreignId('counted_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('counted_at')->nullable();
            $table->foreignId('adjustment_movement_id')->nullable()->constrained('stock_movement')->nullOnDelete();

            $table->unique(['inventory_id', 'product_id'], 'stock_inventoryline_unique_product');
            $table->index(['inventory_id', 'counted_at'], 'inventoryline_counted_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_inventoryline');
    }
};