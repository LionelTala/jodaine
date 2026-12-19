<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_emptylevel', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->foreignId('brand_id')->constrained('catalog_brand')->restrictOnDelete();
            $table->unsignedInteger('bottles')->default(0);
            $table->timestamp('updated_at')->nullable();

            $table->unique(['depot_id', 'brand_id'], 'stock_emptylevel_depot_brand_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_emptylevel');
    }
};