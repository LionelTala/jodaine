<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PasswordChangeAttempt extends Model
{
    protected $table = 'accounts_passwordchangeattempt';
    public $timestamps = false;
    protected $fillable = ['user_id', 'created_at'];
    protected $casts = ['created_at' => 'datetime'];
}