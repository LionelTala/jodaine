<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class EmptyMovement extends Model
{
    protected $table = 'stock_emptymovement';
    public $timestamps = false;
    protected $fillable = [
        'depot_id', 'brand_id', 'kind', 'bottles_delta', 'balance_after',
        'reason', 'source_type', 'source_id', 'reverses_id', 'created_by_id', 'created_at',
    ];
    protected $casts = [
        'bottles_delta' => 'integer',
        'balance_after' => 'integer',
        'created_at' => 'datetime',
    ];

    public const KIND_OPENING = 'OPENING';
    public const KIND_RETURN_FROM_CLIENT = 'RETURN_FROM_CLIENT';
    public const KIND_RETURNED_TO_SUPPLIER = 'RETURNED_TO_SUPPLIER';
    public const KIND_BREAKAGE = 'BREAKAGE';
    public const KIND_ADJUSTMENT_IN = 'ADJUSTMENT_IN';
    public const KIND_ADJUSTMENT_OUT = 'ADJUSTMENT_OUT';
    public const KIND_CORRECTION = 'CORRECTION';

    public static function kindLabels(): array
    {
        return [
            self::KIND_OPENING => "Solde d'ouverture",
            self::KIND_RETURN_FROM_CLIENT => 'Retour client',
            self::KIND_RETURNED_TO_SUPPLIER => 'Rendus au fournisseur',
            self::KIND_BREAKAGE => 'Casse',
            self::KIND_ADJUSTMENT_IN => 'Ajustement positif',
            self::KIND_ADJUSTMENT_OUT => 'Ajustement négatif',
            self::KIND_CORRECTION => 'Correction',
        ];
    }

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function brand() { return $this->belongsTo(Brand::class, 'brand_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }
    public function reverses() { return $this->belongsTo(self::class, 'reverses_id'); }
}