<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Category extends Model
{
    protected $table = 'catalog_category';
    protected $fillable = ['name', 'code', 'packaging_type', 'allow_mixed_packaging', 'is_active'];
    protected $casts = [
        'allow_mixed_packaging' => 'boolean',
        'is_active' => 'boolean',
    ];

    public const PACK_CRATE = 'CRATE';
    public const PACK_CARTON = 'CARTON';

    public function products()
    {
        return $this->hasMany(Product::class, 'category_id');
    }

    public function subcategories()
    {
        return $this->hasMany(Subcategory::class, 'category_id');
    }
}