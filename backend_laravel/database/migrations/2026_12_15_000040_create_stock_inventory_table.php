<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stock_inventory', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 16)->unique();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->string('status', 16)->default('DRAFT')->index();
            $table->foreignId('category_id')->nullable()->constrained('catalog_category')->nullOnDelete();
            $table->string('note', 255)->default('');
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->foreignId('submitted_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('submitted_at')->nullable();
            $table->foreignId('validated_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('validated_at')->nullable();
            $table->foreignId('cancelled_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('cancelled_at')->nullable();
            $table->string('cancel_reason', 255)->default('');
            $table->timestamp('updated_at')->nullable();

            $table->index(['depot_id', 'status'], 'inventory_depot_status_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_inventory');
    }
};