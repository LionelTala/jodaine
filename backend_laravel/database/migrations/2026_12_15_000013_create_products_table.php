<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalog_product', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->string('reference', 16);
            $table->string('name', 200);
            $table->foreignId('brand_id')->constrained('catalog_brand')->restrictOnDelete();
            $table->unsignedInteger('volume_cl');
            $table->foreignId('category_id')->constrained('catalog_category')->restrictOnDelete();
            $table->string('packaging_type', 16);
            $table->foreignId('subcategory_id')->constrained('catalog_subcategory')->restrictOnDelete();
            $table->unsignedInteger('units_per_pack');
            $table->boolean('empty_return_required')->default(false);
            $table->unsignedInteger('purchase_price_pack');
            $table->unsignedInteger('sale_price_pack');
            $table->unsignedInteger('sale_price_half_pack')->nullable();
            $table->unsignedInteger('sale_price_unit');
            $table->boolean('is_active')->default(true);
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamps();

            $table->unique(['depot_id', 'reference'], 'catalog_product_depot_ref_unique');
            $table->index(['depot_id', 'category_id']);
            $table->index(['depot_id', 'brand_id']);
            $table->index(['depot_id', 'is_active']);
            $table->index('name');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalog_product');
    }
};