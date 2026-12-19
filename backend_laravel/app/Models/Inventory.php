<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Inventory extends Model
{
    protected $table = 'stock_inventory';
    public $timestamps = false;
    protected $fillable = [
        'reference', 'depot_id', 'status', 'category_id', 'note',
        'created_by_id', 'created_at', 'submitted_by_id', 'submitted_at',
        'validated_by_id', 'validated_at', 'cancelled_by_id', 'cancelled_at',
        'cancel_reason', 'updated_at',
    ];
    protected $casts = [
        'created_at' => 'datetime',
        'submitted_at' => 'datetime',
        'validated_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public const STATUS_DRAFT = 'DRAFT';
    public const STATUS_IN_PROGRESS = 'IN_PROGRESS';
    public const STATUS_TO_VALIDATE = 'TO_VALIDATE';
    public const STATUS_VALIDATED = 'VALIDATED';
    public const STATUS_CANCELLED = 'CANCELLED';

    public static function statusLabels(): array
    {
        return [
            self::STATUS_DRAFT => 'Brouillon',
            self::STATUS_IN_PROGRESS => 'En cours',
            self::STATUS_TO_VALIDATE => 'A valider',
            self::STATUS_VALIDATED => 'Valide',
            self::STATUS_CANCELLED => 'Annule',
        ];
    }

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function category() { return $this->belongsTo(Category::class, 'category_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }
    public function submittedBy() { return $this->belongsTo(User::class, 'submitted_by_id'); }
    public function validatedBy() { return $this->belongsTo(User::class, 'validated_by_id'); }
    public function cancelledBy() { return $this->belongsTo(User::class, 'cancelled_by_id'); }
    public function lines() { return $this->hasMany(InventoryLine::class, 'inventory_id'); }

    public function getIsEditableAttribute(): bool
    {
        return in_array($this->status, [self::STATUS_DRAFT, self::STATUS_IN_PROGRESS, self::STATUS_TO_VALIDATE], true);
    }
}