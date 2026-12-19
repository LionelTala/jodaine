<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('accounts_auditlog', function (Blueprint $table) {
            $table->id();
            $table->string('action', 64)->index();
            $table->foreignId('actor_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->string('actor_label', 150)->default('');
            $table->foreignId('target_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->string('target_label', 150)->default('');
            $table->string('ip_address', 45)->nullable();
            $table->string('user_agent', 255)->default('');
            $table->json('details')->nullable();
            $table->timestamp('created_at')->useCurrent()->index();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('accounts_auditlog');
    }
};