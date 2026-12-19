<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CashMovement extends Model
{
    protected $table = 'cash_movement';
    public $timestamps = false;
    protected $fillable = [
        'depot_id', 'reference', 'direction', 'amount',
        'expense_category', 'description', 'origin', 'order_id',
        'reverses_id', 'cancel_reason', 'attachment',
        'created_by_id', 'created_at',
    ];
    protected $casts = [
        'amount' => 'decimal:2',
        'created_at' => 'datetime',
    ];

    public const DIRECTION_IN = 'IN';
    public const DIRECTION_OUT = 'OUT';

    public const ORIGIN_ORDER = 'ORDER';
    public const ORIGIN_MANUAL = 'MANUAL';

    public const EXPENSE_TRANSPORT = 'TRANSPORT';
    public const EXPENSE_ELECTRICITE_EAU = 'ELECTRICITE_EAU';
    public const EXPENSE_ENTRETIEN = 'ENTRETIEN';
    public const EXPENSE_PERSONNEL = 'PERSONNEL';
    public const EXPENSE_FOURNITURES = 'FOURNITURES';
    public const EXPENSE_FRAIS_DIVERS = 'FRAIS_DIVERS';
    public const EXPENSE_AUTRES_DEPENSES = 'AUTRES_DEPENSES';

    public static function directionLabels(): array
    {
        return [self::DIRECTION_IN => 'Entree', self::DIRECTION_OUT => 'Sortie'];
    }

    public static function expenseCategoryLabels(): array
    {
        return [
            self::EXPENSE_TRANSPORT => 'Transport',
            self::EXPENSE_ELECTRICITE_EAU => 'Electricite / Eau',
            self::EXPENSE_ENTRETIEN => 'Entretien',
            self::EXPENSE_PERSONNEL => 'Personnel',
            self::EXPENSE_FOURNITURES => 'Fournitures',
            self::EXPENSE_FRAIS_DIVERS => 'Frais divers',
            self::EXPENSE_AUTRES_DEPENSES => 'Autres depenses',
        ];
    }

    public static function originLabels(): array
    {
        return [self::ORIGIN_ORDER => 'Commande', self::ORIGIN_MANUAL => 'Operation manuelle'];
    }

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function order() { return $this->belongsTo(Order::class, 'order_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }
    public function reverses() { return $this->belongsTo(self::class, 'reverses_id'); }
    public function reversedBy() { return $this->hasMany(self::class, 'reverses_id'); }
}