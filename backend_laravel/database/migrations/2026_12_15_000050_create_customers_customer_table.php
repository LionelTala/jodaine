<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customers_customer', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->string('name', 200)->index();
            $table->string('customer_type', 20)->default('AUTRE')->index();
            $table->string('contact_name', 150)->default('');
            $table->string('phone', 30)->index();
            $table->string('phone_secondary', 30)->default('');
            $table->string('city', 100)->index();
            $table->string('district', 150)->default('');
            $table->text('address')->nullable();
            $table->text('notes')->nullable();
            $table->boolean('is_active')->default(true)->index();
            $table->unsignedBigInteger('credit_limit')->nullable();
            $table->foreignId('created_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->timestamp('updated_at')->nullable();

            $table->index(['depot_id', 'name'], 'customer_depot_name_idx');
            $table->index(['depot_id', 'phone'], 'customer_depot_phone_idx');
            $table->index(['depot_id', 'is_active'], 'customer_depot_active_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('customers_customer');
    }
};