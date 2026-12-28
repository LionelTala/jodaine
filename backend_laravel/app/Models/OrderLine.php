<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class OrderLine extends Model
{
    protected $table = 'orders_orderline';
    public $timestamps = false;
    protected $fillable = [
        'order_id', 'product_id', 'format', 'quantity',
        'units_per_pack_snapshot', 'packaging_type_snapshot', 'purchase_price_pack_snapshot',
        'catalogue_unit_price', 'applied_unit_price', 'unit_discount',
        'line_catalogue_total', 'line_discount_total', 'line_total',
    ];
    protected $casts = [
        'quantity' => 'integer',
        'units_per_pack_snapshot' => 'integer',
        'purchase_price_pack_snapshot' => 'integer',
        'catalogue_unit_price' => 'decimal:2',
        'applied_unit_price' => 'decimal:2',
        'unit_discount' => 'decimal:2',
        'line_catalogue_total' => 'decimal:2',
        'line_discount_total' => 'decimal:2',
        'line_total' => 'decimal:2',
    ];

    public const FORMAT_PACK = 'PACK';
    public const FORMAT_HALF = 'HALF';
    public const FORMAT_UNIT = 'UNIT';

    public static function formatLabels(): array
    {
        return [
            self::FORMAT_PACK => 'Conditionnement complet',
            self::FORMAT_HALF => 'Demi-conditionnement',
            self::FORMAT_UNIT => 'Bouteille',
        ];
    }

    public function order() { return $this->belongsTo(Order::class, 'order_id'); }
    public function product() { return $this->belongsTo(Product::class, 'product_id'); }
    public function emptyReturns() { return $this->hasMany(OrderLineEmptyReturn::class, 'order_line_id'); }
}