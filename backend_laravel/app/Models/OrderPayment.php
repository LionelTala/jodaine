<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class OrderPayment extends Model
{
    protected $table = 'orders_payment';
    public $timestamps = false;
    protected $fillable = ['order_id', 'amount', 'method', 'note', 'created_by_id', 'created_at'];
    protected $casts = ['amount' => 'decimal:2', 'created_at' => 'datetime'];

    public function order() { return $this->belongsTo(Order::class, 'order_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }
}