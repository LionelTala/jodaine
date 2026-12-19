<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_emptycount', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->foreignId('brand_id')->constrained('catalog_brand')->restrictOnDelete();
            $table->unsignedInteger('theoretical_bottles');
            $table->unsignedInteger('counted_bottles');
            $table->integer('variance_bottles');
            $table->string('justification', 255)->default('');
            $table->foreignId('movement_id')->nullable()->constrained('stock_emptymovement')->nullOnDelete();
            $table->foreignId('counted_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('counted_at')->useCurrent();

            $table->index(['depot_id', 'brand_id', 'counted_at'], 'emptycount_depot_brand_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_emptycount');
    }
};