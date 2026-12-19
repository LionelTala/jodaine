<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_emptymovement', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->foreignId('brand_id')->constrained('catalog_brand')->restrictOnDelete();
            $table->string('kind', 32)->index();
            $table->integer('bottles_delta');
            $table->unsignedInteger('balance_after');
            $table->string('reason', 255)->default('');
            $table->string('source_type', 30)->default('');
            $table->string('source_id', 64)->default('');
            $table->foreignId('reverses_id')->nullable()->constrained('stock_emptymovement')->nullOnDelete();
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->index(['depot_id', 'brand_id', 'created_at'], 'emptymovement_depot_brand_idx');
            $table->index(['depot_id', 'kind', 'created_at'], 'emptymovement_depot_kind_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_emptymovement');
    }
};