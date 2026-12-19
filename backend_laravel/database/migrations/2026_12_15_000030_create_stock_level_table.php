<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_level', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->foreignId('product_id')->constrained('catalog_product')->restrictOnDelete();
            $table->unsignedInteger('bottles')->default(0);
            $table->unsignedInteger('threshold_packs')->nullable();
            $table->timestamp('updated_at')->nullable();

            $table->unique(['depot_id', 'product_id'], 'stock_level_depot_product_unique');
            $table->index(['depot_id', 'bottles']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_level');
    }
};