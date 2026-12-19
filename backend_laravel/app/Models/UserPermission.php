<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class UserPermission extends Model
{
    protected $table = 'accounts_userpermission';
    public $timestamps = false;
    protected $fillable = ['user_id', 'code', 'granted_by_id', 'granted_at'];
    protected $casts = ['granted_at' => 'datetime'];
}