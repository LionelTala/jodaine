<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalog_subcategory', function (Blueprint $table) {
            $table->id();
            $table->foreignId('category_id')->constrained('catalog_category')->cascadeOnDelete();
            $table->string('packaging_type', 16);
            $table->unsignedInteger('reference_price');
            $table->string('name', 150);
            $table->timestamps();

            $table->unique(['category_id', 'packaging_type', 'reference_price'], 'catalog_subcat_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalog_subcategory');
    }
};