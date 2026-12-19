<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bank_sequence', function (Blueprint $table) {
            $table->id();
            $table->unsignedInteger('year');
            $table->string('direction', 10);
            $table->foreignId('depot_id')->constrained('depots')->restrictOnDelete();
            $table->unsignedInteger('last_value')->default(0);
            $table->timestamp('updated_at')->nullable();

            $table->unique(['year', 'direction', 'depot_id'], 'bank_sequence_year_dir_depot_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('bank_sequence');
    }
};