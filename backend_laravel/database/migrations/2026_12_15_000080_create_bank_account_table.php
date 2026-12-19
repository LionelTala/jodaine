<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bank_account', function (Blueprint $table) {
            $table->id();
            $table->foreignId('depot_id')->unique()->constrained('depots')->restrictOnDelete();
            $table->string('bank_name', 150)->default('');
            $table->string('account_holder', 200)->default('');
            $table->string('account_number', 100)->default('');
            $table->text('extra_info')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('bank_account');
    }
};