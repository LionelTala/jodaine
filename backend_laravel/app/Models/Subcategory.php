<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Subcategory extends Model
{
    protected $table = 'catalog_subcategory';
    protected $fillable = ['category_id', 'packaging_type', 'reference_price', 'name'];
    public $timestamps = true;

    public function category()
    {
        return $this->belongsTo(Category::class, 'category_id');
    }

    public function products()
    {
        return $this->hasMany(Product::class, 'subcategory_id');
    }

    public static function packLabel(string $type): string
    {
        return $type === Category::PACK_CRATE ? 'Casier' : 'Carton';
    }

    public static function formatFcfa(int $amount): string
    {
        return number_format($amount, 0, ',', ' ') . ' FCFA';
    }

    /**
     * Retourne ou crée la sous-catégorie pour (category, packaging_type, price).
     */
    public static function forPrice(int $categoryId, int $price, ?string $packagingType = null): self
    {
        $category = Category::findOrFail($categoryId);
        $type = $packagingType ?? $category->packaging_type;
        $label = self::packLabel($type);
        $name = $label . ' à ' . self::formatFcfa($price);

        return self::firstOrCreate(
            ['category_id' => $categoryId, 'packaging_type' => $type, 'reference_price' => $price],
            ['name' => $name]
        );
    }
}