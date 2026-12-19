<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class StockLevel extends Model
{
    protected $table = 'stock_level';
    public $timestamps = false;
    protected $fillable = ['depot_id', 'product_id', 'bottles', 'threshold_packs', 'updated_at'];
    protected $casts = [
        'bottles' => 'integer',
        'threshold_packs' => 'integer',
        'updated_at' => 'datetime',
    ];

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function product() { return $this->belongsTo(Product::class, 'product_id'); }
}