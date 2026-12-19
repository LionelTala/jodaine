<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class OrderSequence extends Model
{
    protected $table = 'orders_sequence';
    public $timestamps = false;
    protected $fillable = ['year', 'depot_id', 'last_value', 'updated_at'];
    protected $casts = ['updated_at' => 'datetime'];
}