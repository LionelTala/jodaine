<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BankTransaction extends Model
{
    protected $table = 'bank_transaction';
    public $timestamps = false;
    protected $fillable = [
        'depot_id', 'reference', 'direction', 'amount', 'description',
        'external_reference', 'attachment', 'reverses_id', 'cancel_reason',
        'created_by_id', 'created_at',
    ];
    protected $casts = [
        'amount' => 'decimal:2',
        'created_at' => 'datetime',
    ];

    public const DIRECTION_DEPOSIT = 'DEPOSIT';
    public const DIRECTION_WITHDRAWAL = 'WITHDRAWAL';

    public static function directionLabels(): array
    {
        return [self::DIRECTION_DEPOSIT => 'Depot', self::DIRECTION_WITHDRAWAL => 'Retrait'];
    }

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }
    public function reverses() { return $this->belongsTo(self::class, 'reverses_id'); }
    public function reversedBy() { return $this->hasMany(self::class, 'reverses_id'); }
}