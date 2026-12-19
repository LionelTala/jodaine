<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class EmptyCount extends Model
{
    protected $table = 'stock_emptycount';
    public $timestamps = false;
    protected $fillable = [
        'depot_id', 'brand_id', 'theoretical_bottles', 'counted_bottles',
        'variance_bottles', 'justification', 'movement_id', 'counted_by_id', 'counted_at',
    ];
    protected $casts = [
        'theoretical_bottles' => 'integer',
        'counted_bottles' => 'integer',
        'variance_bottles' => 'integer',
        'counted_at' => 'datetime',
    ];

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function brand() { return $this->belongsTo(Brand::class, 'brand_id'); }
    public function movement() { return $this->belongsTo(EmptyMovement::class, 'movement_id'); }
    public function countedBy() { return $this->belongsTo(User::class, 'counted_by_id'); }
}