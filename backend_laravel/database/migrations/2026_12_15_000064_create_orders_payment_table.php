<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders_payment', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained('orders_order')->cascadeOnDelete();
            $table->decimal('amount', 12, 2);
            $table->string('method', 30)->default('CASH');
            $table->string('note', 255)->default('');
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['order_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('orders_payment');
    }
};