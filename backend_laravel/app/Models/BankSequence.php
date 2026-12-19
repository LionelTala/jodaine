<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BankSequence extends Model
{
    protected $table = 'bank_sequence';
    public $timestamps = false;
    protected $fillable = ['year', 'direction', 'depot_id', 'last_value', 'updated_at'];
    protected $casts = ['updated_at' => 'datetime'];
}