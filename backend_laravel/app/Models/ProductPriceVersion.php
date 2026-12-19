<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ProductPriceVersion extends Model
{
    protected $table = 'catalog_product_price_version';
    public $timestamps = false;
    protected $fillable = [
        'product_id', 'purchase_price_pack', 'sale_price_pack',
        'sale_price_half_pack', 'sale_price_unit', 'units_per_pack',
        'subcategory_id', 'effective_from', 'changed_by_id', 'note',
    ];
    protected $casts = [
        'effective_from' => 'datetime',
        'created_at' => 'datetime',
    ];

    public function product() { return $this->belongsTo(Product::class, 'product_id'); }
    public function subcategory() { return $this->belongsTo(Subcategory::class, 'subcategory_id'); }
    public function changedBy() { return $this->belongsTo(User::class, 'changed_by_id'); }
}