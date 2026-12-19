<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_movement', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->foreignId('product_id')->constrained('catalog_product')->restrictOnDelete();
            $table->string('kind', 20)->index();
            $table->integer('bottles_delta');
            $table->unsignedInteger('units_per_pack');
            $table->unsignedInteger('balance_after');
            $table->string('reason', 255)->default('');
            $table->string('source_type', 30)->default('');
            $table->string('source_id', 64)->default('');
            $table->foreignId('reverses_id')->nullable()->constrained('stock_movement')->nullOnDelete();
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->index(['depot_id', 'product_id', 'created_at'], 'stock_movement_depot_product_idx');
            $table->index(['depot_id', 'kind', 'created_at'], 'stock_movement_depot_kind_idx');
            $table->index(['source_type', 'source_id'], 'stock_movement_source_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_movement');
    }
};