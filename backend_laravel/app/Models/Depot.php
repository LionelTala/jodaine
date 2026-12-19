<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Depot extends Model
{
    protected $table = 'depots';
    protected $fillable = ['code', 'name', 'address', 'created_by_id'];
    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function createdBy()
    {
        return $this->belongsTo(User::class, 'created_by_id');
    }

    public function users()
    {
        return $this->hasMany(User::class, 'depot_id');
    }
}