<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class LoginAttempt extends Model
{
    protected $table = 'accounts_loginattempt';
    public $timestamps = false;
    protected $fillable = ['identifier_key', 'ip_address', 'created_at'];
    protected $casts = ['created_at' => 'datetime'];
}