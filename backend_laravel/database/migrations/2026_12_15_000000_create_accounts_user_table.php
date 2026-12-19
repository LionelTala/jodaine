<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('accounts_user', function (Blueprint $table) {
            $table->id();
            $table->string('password', 128);
            $table->datetime('last_login')->nullable();
            $table->boolean('is_superuser')->default(false);
            $table->string('username', 150)->unique();
            $table->string('first_name', 150)->default('');
            $table->string('last_name', 150)->default('');
            $table->string('email', 254)->nullable();
            $table->boolean('is_staff')->default(false);
            $table->boolean('is_active')->default(true);
            $table->datetime('date_joined')->nullable();
            $table->string('role', 20)->default('EMPLOYEE');
            $table->index('role');

            $table->index('email');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('accounts_user');
    }
};