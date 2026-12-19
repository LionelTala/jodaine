<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class OrderLineEmptyReturn extends Model
{
    protected $table = 'orders_orderline_emptyreturn';
    public $timestamps = false;
    protected $fillable = ['order_line_id', 'brand_id', 'bottles_returned'];
    protected $casts = ['bottles_returned' => 'integer'];

    public function orderLine() { return $this->belongsTo(OrderLine::class, 'order_line_id'); }
    public function brand() { return $this->belongsTo(Brand::class, 'brand_id'); }
}