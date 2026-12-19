<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('accounts_loginattempt', function (Blueprint $table) {
            $table->id();
            $table->string('identifier_key', 255)->index();
            $table->string('ip_address', 45)->nullable()->index();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->index(['identifier_key', 'created_at'], 'accounts_loginattempt_id_time_idx');
            $table->index(['ip_address', 'created_at'], 'accounts_loginattempt_ip_time_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('accounts_loginattempt');
    }
};