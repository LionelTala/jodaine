<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Product extends Model
{
    protected $table = 'catalog_product';
    protected $fillable = [
        'depot_id', 'reference', 'name', 'brand_id', 'volume_cl',
        'category_id', 'packaging_type', 'subcategory_id', 'units_per_pack',
        'empty_return_required', 'purchase_price_pack', 'sale_price_pack',
        'sale_price_half_pack', 'sale_price_unit', 'is_active', 'created_by_id',
    ];
    protected $casts = [
        'empty_return_required' => 'boolean',
        'is_active' => 'boolean',
        'volume_cl' => 'integer',
        'units_per_pack' => 'integer',
        'purchase_price_pack' => 'integer',
        'sale_price_pack' => 'integer',
        'sale_price_half_pack' => 'integer',
        'sale_price_unit' => 'integer',
    ];

    public function depot() { return $this->belongsTo(Depot::class, 'depot_id'); }
    public function brand() { return $this->belongsTo(Brand::class, 'brand_id'); }
    public function category() { return $this->belongsTo(Category::class, 'category_id'); }
    public function subcategory() { return $this->belongsTo(Subcategory::class, 'subcategory_id'); }
    public function versions() { return $this->hasMany(ProductPriceVersion::class, 'product_id'); }
    public function createdBy() { return $this->belongsTo(User::class, 'created_by_id'); }

    public function getPackLabelAttribute(): string
    {
        return $this->packaging_type === Category::PACK_CRATE ? 'Casier' : 'Carton';
    }

    public function getSellsHalfPackAttribute(): bool
    {
        return $this->packaging_type === Category::PACK_CRATE;
    }

    /**
     * True dès qu'un mouvement de stock existe pour ce produit.
     */
    public function getHasStockHistoryAttribute(): bool
    {
        return \App\Models\StockMovement::where('product_id', $this->id)->exists();
    }

    public function getFormatsAttribute(): array
    {
        $label = $this->pack_label;
        $out = [[
            'code' => 'PACK',
            'label' => $label,
            'bottles' => $this->units_per_pack,
            'sale_price' => $this->sale_price_pack,
        ]];
        if ($this->sells_half_pack) {
            $out[] = [
                'code' => 'HALF',
                'label' => 'Demi-casier',
                'bottles' => intdiv($this->units_per_pack, 2),
                'sale_price' => $this->sale_price_half_pack,
            ];
        }
        $out[] = [
            'code' => 'UNIT',
            'label' => 'Bouteille',
            'bottles' => 1,
            'sale_price' => $this->sale_price_unit,
        ];
        return $out;
    }

    public static function formatVolume(?int $cl): string
    {
        if ($cl === null) return '';
        if ($cl < 100) return "{$cl} cl";
        $litres = $cl / 100;
        $text = rtrim(rtrim(number_format($litres, 2, '.', ''), '0'), '.');
        return str_replace('.', ',', $text) . ' L';
    }
}