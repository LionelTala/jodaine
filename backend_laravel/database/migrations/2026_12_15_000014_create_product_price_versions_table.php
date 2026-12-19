<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalog_product_price_version', function (Blueprint $table) {
            $table->id();
            $table->foreignId('product_id')->constrained('catalog_product')->cascadeOnDelete();
            $table->unsignedInteger('purchase_price_pack');
            $table->unsignedInteger('sale_price_pack');
            $table->unsignedInteger('sale_price_half_pack')->nullable();
            $table->unsignedInteger('sale_price_unit');
            $table->unsignedInteger('units_per_pack');
            $table->foreignId('subcategory_id')->constrained('catalog_subcategory')->restrictOnDelete();
            $table->dateTime('effective_from');
            $table->foreignId('changed_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->string('note', 200)->default('');
            $table->timestamp('created_at')->useCurrent();

            $table->index(['product_id', 'effective_from']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalog_product_price_version');
    }
};