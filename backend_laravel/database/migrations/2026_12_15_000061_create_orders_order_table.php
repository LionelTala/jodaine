<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders_order', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->string('reference', 30);
            $table->foreignId('customer_id')->constrained('customers_customer')->restrictOnDelete();
            $table->string('status', 20)->default('VALIDATED')->index();
            $table->string('payment_status', 20)->default('PAID')->index();
            $table->timestamp('payment_recorded_at')->nullable();
            $table->foreignId('payment_recorded_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->decimal('total_catalogue', 12, 2)->default(0);
            $table->decimal('total_discount', 12, 2)->default(0);
            $table->decimal('total_paid', 12, 2)->default(0);
            $table->text('notes')->nullable();
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->unique(['depot_id', 'reference'], 'orders_order_depot_reference_unique');
            $table->index(['depot_id', 'created_at'], 'orders_order_depot_time_idx');
            $table->index(['depot_id', 'customer_id', 'created_at'], 'orders_order_depot_customer_idx');
            $table->index(['depot_id', 'status'], 'orders_order_depot_status_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('orders_order');
    }
};