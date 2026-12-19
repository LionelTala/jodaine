<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bank_transaction', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->string('reference', 30);
            $table->string('direction', 10)->index();
            $table->decimal('amount', 12, 2);
            $table->string('description', 255)->default('');
            $table->string('external_reference', 100)->default('');
            $table->string('attachment', 255)->nullable();
            $table->foreignId('reverses_id')->nullable()->constrained('bank_transaction')->restrictOnDelete();
            $table->string('cancel_reason', 255)->default('');
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->unique(['depot_id', 'reference'], 'bank_transaction_depot_ref_unique');
            $table->index(['depot_id', 'created_at'], 'bank_transaction_depot_time_idx');
            $table->index(['depot_id', 'direction', 'created_at'], 'bank_transaction_depot_dir_time_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('bank_transaction');
    }
};