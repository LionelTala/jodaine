<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Order extends Model
{
    protected $table = 'orders_order';
    public $timestamps = false;
    protected $fillable = [
        'depot_id', 'reference', 'customer_id', 'status', 'payment_status',
        'payment_recorded_at', 'payment_recorded_by_id',
        'total_catalogue', 'total_discount', 'total_paid', 'notes',
        'created_by_id', 'created_at',
    ];
    protected $casts = [
        'total_catalogue' => 'decimal:2',
        'total_discount' => 'decimal:2',
        'total_paid' => 'decimal:2',
        'payment_recorded_at' => 'datetime',
        'created_at' => 'datetime',
    ];

    public const STATUS_VALIDATED = 'VALIDATED';
    public const STATUS_CANCELLED = 'CANCELLED';

    public const PAYMENT_PAID = 'PAID';
    public const PAYMENT_PARTIAL = 'PARTIAL';
    public const PAYMENT_UNPAID = 'UNPAID';
    public const PAYMENT_REFUNDED = 'REFUNDED';

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function customer() { return $this->belongsTo(Customer::class, 'customer_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }
    public function paymentRecordedBy() { return $this->belongsTo(User::class, 'payment_recorded_by_id'); }
    public function lines() { return $this->hasMany(OrderLine::class, 'order_id'); }
    public function payments() { return $this->hasMany(OrderPayment::class, 'order_id'); }

    public function getTotalPaidAmountAttribute(): float
    {
        return (float) $this->payments()->sum('amount');
    }

    public function getBalanceDueAttribute(): float
    {
        return (float) $this->total_paid - $this->total_paid_amount;
    }
}