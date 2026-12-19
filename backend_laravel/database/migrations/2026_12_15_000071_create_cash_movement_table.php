<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cash_movement', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->string('reference', 30);
            $table->string('direction', 3)->index();
            $table->decimal('amount', 12, 2);
            $table->string('expense_category', 20)->nullable();
            $table->string('description', 255)->default('');
            $table->string('origin', 10)->index();
            $table->foreignId('order_id')->nullable()->constrained('orders_order')->restrictOnDelete();
            $table->foreignId('reverses_id')->nullable()->constrained('cash_movement')->restrictOnDelete();
            $table->string('cancel_reason', 255)->default('');
            $table->string('attachment', 255)->nullable();
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->unique(['depot_id', 'reference'], 'cash_movement_depot_ref_unique');
            $table->index(['depot_id', 'created_at'], 'cash_movement_depot_time_idx');
            $table->index(['depot_id', 'direction', 'created_at'], 'cash_movement_depot_dir_time_idx');
            $table->index(['depot_id', 'origin', 'created_at'], 'cash_movement_depot_origin_time_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cash_movement');
    }
};