<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class StockMovement extends Model
{
    protected $table = 'stock_movement';
    public $timestamps = false;
    protected $fillable = [
        'depot_id', 'product_id', 'kind', 'bottles_delta', 'units_per_pack',
        'balance_after', 'reason', 'source_type', 'source_id', 'reverses_id',
        'created_by_id', 'created_at',
    ];
    protected $casts = [
        'bottles_delta' => 'integer',
        'units_per_pack' => 'integer',
        'balance_after' => 'integer',
        'created_at' => 'datetime',
    ];

    public const KIND_RECEIPT = 'RECEIPT';
    public const KIND_OPENING = 'OPENING';
    public const KIND_SALE = 'SALE';
    public const KIND_BREAKAGE = 'BREAKAGE';
    public const KIND_DAMAGED = 'DAMAGED';
    public const KIND_LOSS = 'LOSS';
    public const KIND_OTHER_OUT = 'OTHER_OUT';
    public const KIND_ADJUSTMENT_IN = 'ADJUSTMENT_IN';
    public const KIND_ADJUSTMENT_OUT = 'ADJUSTMENT_OUT';
    public const KIND_CORRECTION = 'CORRECTION';

    public static function kindLabels(): array
    {
        return [
            self::KIND_RECEIPT => 'Entrée',
            self::KIND_OPENING => "Stock d'ouverture",
            self::KIND_SALE => 'Vente',
            self::KIND_BREAKAGE => 'Casse',
            self::KIND_DAMAGED => 'Endommagé',
            self::KIND_LOSS => 'Perte',
            self::KIND_OTHER_OUT => 'Autre sortie',
            self::KIND_ADJUSTMENT_IN => 'Ajustement positif',
            self::KIND_ADJUSTMENT_OUT => 'Ajustement négatif',
            self::KIND_CORRECTION => 'Correction',
        ];
    }

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function product() { return $this->belongsTo(Product::class, 'product_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }
    public function reverses() { return $this->belongsTo(self::class, 'reverses_id'); }
}