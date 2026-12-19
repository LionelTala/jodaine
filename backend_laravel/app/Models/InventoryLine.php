<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class InventoryLine extends Model
{
    protected $table = 'stock_inventoryline';
    public $timestamps = false;
    protected $fillable = [
        'inventory_id', 'product_id', 'excluded', 'units_per_pack',
        'theoretical_bottles', 'counted_packs', 'counted_loose_bottles',
        'counted_total_bottles', 'variance_bottles', 'justification',
        'counted_by_id', 'counted_at', 'adjustment_movement_id',
    ];
    protected $casts = [
        'excluded' => 'boolean',
        'units_per_pack' => 'integer',
        'theoretical_bottles' => 'integer',
        'counted_packs' => 'integer',
        'counted_loose_bottles' => 'integer',
        'counted_total_bottles' => 'integer',
        'variance_bottles' => 'integer',
        'counted_at' => 'datetime',
    ];

    public function inventory() { return $this->belongsTo(Inventory::class, 'inventory_id'); }
    public function product() { return $this->belongsTo(Product::class, 'product_id'); }
    public function countedBy() { return $this->belongsTo(User::class, 'counted_by_id'); }
    public function adjustmentMovement() { return $this->belongsTo(StockMovement::class, 'adjustment_movement_id'); }

    public function getIsCountedAttribute(): bool
    {
        return $this->counted_at !== null;
    }
}