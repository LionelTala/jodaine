<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class EmptyLevel extends Model
{
    protected $table = 'stock_emptylevel';
    public $timestamps = false;
    protected $fillable = ['depot_id', 'brand_id', 'bottles', 'updated_at'];
    protected $casts = ['bottles' => 'integer', 'updated_at' => 'datetime'];

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function brand() { return $this->belongsTo(Brand::class, 'brand_id'); }
}