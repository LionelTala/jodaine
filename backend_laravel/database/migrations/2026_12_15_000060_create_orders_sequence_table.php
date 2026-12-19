<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders_sequence', function (Blueprint $table) {
            $table->id();
            $table->unsignedInteger('year');
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->unsignedInteger('last_value')->default(0);
            $table->timestamp('updated_at')->nullable();

            $table->unique(['year', 'depot_id'], 'orders_sequence_year_depot_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('orders_sequence');
    }
};