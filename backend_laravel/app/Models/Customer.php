<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Customer extends Model
{
    protected $table = 'customers_customer';
    protected $fillable = [
        'depot_id', 'name', 'customer_type', 'contact_name',
        'phone', 'phone_secondary', 'city', 'district',
        'address', 'notes', 'is_active', 'credit_limit', 'created_by_id',
    ];
    protected $casts = [
        'is_active' => 'boolean',
        'credit_limit' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public const TYPE_BAR = 'BAR';
    public const TYPE_RESTAURANT = 'RESTAURANT';
    public const TYPE_BOUTIQUE = 'BOUTIQUE';
    public const TYPE_HOTEL = 'HOTEL';
    public const TYPE_PARTICULIER = 'PARTICULIER';
    public const TYPE_AUTRE = 'AUTRE';

    public const TYPES = [
        self::TYPE_BAR => 'Bar',
        self::TYPE_RESTAURANT => 'Restaurant',
        self::TYPE_BOUTIQUE => 'Boutique',
        self::TYPE_HOTEL => 'Hotel',
        self::TYPE_PARTICULIER => 'Particulier',
        self::TYPE_AUTRE => 'Autre',
    ];

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }
}