<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalog_category', function (Blueprint $table) {
            $table->id();
            $table->string('name', 150);
            $table->string('code', 4);
            $table->string('packaging_type', 16);
            $table->boolean('allow_mixed_packaging')->default(false);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->index('name');
            $table->index('code');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalog_category');
    }
};