<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders_orderline_emptyreturn', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_line_id')->constrained('orders_orderline')->cascadeOnDelete();
            $table->foreignId('brand_id')->constrained('catalog_brand')->restrictOnDelete();
            $table->unsignedInteger('bottles_returned');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('orders_orderline_emptyreturn');
    }
};