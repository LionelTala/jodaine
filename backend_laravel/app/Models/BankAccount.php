<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BankAccount extends Model
{
    protected $table = 'bank_account';
    protected $fillable = ['depot_id', 'bank_name', 'account_holder', 'account_number', 'extra_info', 'is_active'];
    protected $casts = ['is_active' => 'boolean'];

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }

    public static function forDepot(int $depotId): self
    {
        return self::firstOrCreate(
            ['depot_id' => $depotId],
            ['bank_name' => '', 'account_holder' => '', 'account_number' => '', 'is_active' => true]
        );
    }
}