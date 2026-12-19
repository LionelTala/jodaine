<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('accounts_userpermission', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('accounts_user')->cascadeOnDelete();
            $table->string('code', 100)->index();
            $table->foreignId('granted_by_id')->nullable()->constrained('accounts_user')->nullOnDelete();
            $table->timestamp('granted_at')->useCurrent();

            $table->unique(['user_id', 'code'], 'accounts_userpermission_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('accounts_userpermission');
    }
};