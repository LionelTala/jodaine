<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('accounts_user', function (Blueprint $table) {
            $table->foreignId('depot_id')->nullable()->after('role')->constrained('depots')->nullOnDelete();
            $table->index('depot_id');
        });
    }

    public function down(): void
    {
        Schema::table('accounts_user', function (Blueprint $table) {
            $table->dropForeign(['depot_id']);
            $table->dropIndex(['depot_id']);
            $table->dropColumn('depot_id');
        });
    }
};