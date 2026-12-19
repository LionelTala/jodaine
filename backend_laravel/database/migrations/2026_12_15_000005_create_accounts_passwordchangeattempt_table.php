<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('accounts_passwordchangeattempt', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('accounts_user')->cascadeOnDelete();
            $table->timestamp('created_at')->useCurrent()->index();

            $table->index(['user_id', 'created_at'], 'accounts_pwdchange_user_time_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('accounts_passwordchangeattempt');
    }
};