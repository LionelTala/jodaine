import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../services/api.service';

type CatalogQueryParams = Record<string, string | number | boolean>;

export interface Paginated<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export type PackagingType = 'CRATE' | 'CARTON';
export type PackLabel = 'Casier' | 'Carton';

export interface BrandItem {
  id: number | string;
  name: string;
  is_active: boolean;
  product_count: number;
}

export interface BrandListQuery {
  search?: string;
  is_active?: '' | 'true' | 'false';
  page?: number;
  page_size?: number;
}

export interface CreateBrandPayload {
  name: string;
}

export interface UpdateBrandPayload {
  name?: string;
  is_active?: boolean;
}

export interface CategoryItem {
  id: number | string;
  name: string;
  code: string;
  packaging_type: PackagingType;
  pack_label: PackLabel;
  sells_half_pack: boolean;
  allow_mixed_packaging?: boolean;
  is_active: boolean;
  product_count: number;
  subcategory_count: number;
}

export interface CategoryListQuery {
  is_active?: '' | 'true' | 'false';
}

export interface CreateCategoryPayload {
  name: string;
  code: string;
  packaging_type: PackagingType;
  allow_mixed_packaging?: boolean;
}

export interface UpdateCategoryPayload {
  name?: string;
  allow_mixed_packaging?: boolean;
  is_active?: boolean;
}

export interface SubcategoryItem {
  id: number | string;
  category: number | string;
  reference_price: number | string;
  name: string;
  product_count: number;
}

export interface SubcategoryListQuery {
  category?: number | string;
  has_products?: boolean;
}

export interface SubcategoryPreviewResponse {
  name: string;
  exists: boolean;
  id: number | string | null;
}

export interface ProductListItem {
  id: number | string;
  reference: string;
  name: string;
  brand: number | string | { id: number | string; name: string; is_active?: boolean };
  brand_name?: string;
  category: number | string | {
    id: number | string;
    name: string;
    code?: string;
    packaging_type?: PackagingType;
    pack_label?: PackLabel;
    sells_half_pack?: boolean;
    allow_mixed_packaging?: boolean;
  };
  category_name?: string;
  subcategory?: number | string | { id: number | string; name: string; reference_price?: number | string } | null;
  subcategory_name?: string | null;
  packaging_type: PackagingType;
  pack_label?: PackLabel;
  sells_half_pack?: boolean;
  empty_return_required?: boolean;
  units_per_pack: number;
  purchase_price_pack: number | string | null;
  sale_price_pack: number | string;
  sale_price_half_pack?: number | string | null;
  sale_price_unit: number | string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SubcategoryChangedInfo {
  from?: { id: number | string; name: string } | null;
  to?: { id: number | string; name: string } | null;
}

export interface ProductDetail extends ProductListItem {
  volume_cl?: number | string | null;
  volume_label?: string | null;
  subcategory_changed?: SubcategoryChangedInfo | boolean | null;
}

export interface ProductListQuery {
  search?: string;
  category?: number | string | '';
  subcategory?: number | string | '';
  brand?: number | string | '';
  is_active?: '' | 'true' | 'false';
  ordering?: string;
  page?: number;
  page_size?: number;
}

export interface CreateProductPayload {
  name: string;
  brand: number | string;
  volume_cl: number;
  category: number | string;
  packaging_type?: PackagingType;
  units_per_pack: number;
  purchase_price_pack: number;
  sale_price_pack: number;
  sale_price_half_pack?: number | null;
  sale_price_unit: number;
  empty_return_required?: boolean;
  is_active?: boolean;
  change_note?: string;
}

export interface UpdateProductPayload {
  name?: string;
  brand?: number | string;
  volume_cl?: number;
  units_per_pack?: number;
  purchase_price_pack?: number;
  sale_price_pack?: number;
  sale_price_half_pack?: number | null;
  sale_price_unit?: number;
  empty_return_required?: boolean;
  is_active?: boolean;
  change_note?: string;
}

export interface ProductPriceChange {
  field?: string;
  label?: string;
  old_value?: number | string | null;
  new_value?: number | string | null;
}

export interface PriceHistoryEntry {
  id: number | string;
  changed_at: string;
  changed_by?: { id?: number | string; username?: string; display_name?: string } | string | null;
  purchase_price_pack_old?: number | string | null;
  purchase_price_pack_new?: number | string | null;
  sale_price_pack_old?: number | string | null;
  sale_price_pack_new?: number | string | null;
  sale_price_half_pack_old?: number | string | null;
  sale_price_half_pack_new?: number | string | null;
  sale_price_unit_old?: number | string | null;
  sale_price_unit_new?: number | string | null;
  units_per_pack_old?: number | null;
  units_per_pack_new?: number | null;
  subcategory_old?: string | null;
  subcategory_new?: string | null;
  change_note?: string | null;
  changes?: Record<string, unknown> | ProductPriceChange[] | null;
}

@Injectable({ providedIn: 'root' })
export class CatalogApiService {
  private readonly api = inject(ApiService);

  listBrands(query: BrandListQuery = {}): Observable<Paginated<BrandItem>> {
    const params: CatalogQueryParams = {};
    if (query.search !== undefined && query.search !== '') {
      params['search'] = query.search;
    }
    if (query.is_active !== undefined && query.is_active !== '') {
      params['is_active'] = query.is_active;
    }
    if (query.page !== undefined) {
      params['page'] = query.page;
    }
    if (query.page_size !== undefined) {
      params['page_size'] = query.page_size;
    }
    return this.api.get<Paginated<BrandItem>>('catalog/brands/', params);
  }

  createBrand(payload: CreateBrandPayload): Observable<BrandItem> {
    return this.api.post<BrandItem>('catalog/brands/', {
      name: payload.name.trim(),
    });
  }

  updateBrand(id: number | string, payload: UpdateBrandPayload): Observable<BrandItem> {
    const body: UpdateBrandPayload = {};
    if (payload.name !== undefined) {
      body.name = payload.name.trim();
    }
    if (payload.is_active !== undefined) {
      body.is_active = payload.is_active;
    }
    return this.api.patch<BrandItem>(`catalog/brands/${id}/`, body);
  }

  listCategories(query: CategoryListQuery = {}): Observable<CategoryItem[]> {
    const params: CatalogQueryParams = {};
    if (query.is_active !== undefined && query.is_active !== '') {
      params['is_active'] = query.is_active;
    }
    return this.api.get<CategoryItem[]>('catalog/categories/', params);
  }

  createCategory(payload: CreateCategoryPayload): Observable<CategoryItem> {
    const body: CreateCategoryPayload = {
      name: payload.name.trim(),
      code: payload.code.trim().toUpperCase(),
      packaging_type: payload.packaging_type,
    };
    if (payload.allow_mixed_packaging !== undefined) {
      body.allow_mixed_packaging = payload.allow_mixed_packaging;
    }
    return this.api.post<CategoryItem>('catalog/categories/', body);
  }

  updateCategory(id: number | string, payload: UpdateCategoryPayload): Observable<CategoryItem> {
    const body: UpdateCategoryPayload = {};
    if (payload.name !== undefined) {
      body.name = payload.name.trim();
    }
    if (payload.allow_mixed_packaging !== undefined) {
      body.allow_mixed_packaging = payload.allow_mixed_packaging;
    }
    if (payload.is_active !== undefined) {
      body.is_active = payload.is_active;
    }
    return this.api.patch<CategoryItem>(`catalog/categories/${id}/`, body);
  }

  listSubcategories(query: SubcategoryListQuery = {}): Observable<SubcategoryItem[]> {
    const params: CatalogQueryParams = {};
    if (query.category !== undefined && query.category !== '') {
      params['category'] = query.category;
    }
    if (query.has_products !== undefined) {
      params['has_products'] = query.has_products;
    }
    return this.api.get<SubcategoryItem[]>('catalog/subcategories/', params);
  }

  previewSubcategory(
    categoryId: number | string,
    price: number,
    packagingType?: PackagingType,
  ): Observable<SubcategoryPreviewResponse> {
    const params: CatalogQueryParams = {
      category: categoryId,
      price: Math.trunc(price),
    };
    if (packagingType) {
      params['packaging_type'] = packagingType;
    }
    return this.api.get<SubcategoryPreviewResponse>('catalog/subcategory-preview/', params);
  }

  listProducts(query: ProductListQuery = {}): Observable<Paginated<ProductListItem>> {
    const params: CatalogQueryParams = {};
    if (query.search !== undefined && query.search !== '') {
      params['search'] = query.search;
    }
    if (query.category !== undefined && query.category !== '') {
      params['category'] = query.category;
    }
    if (query.subcategory !== undefined && query.subcategory !== '') {
      params['subcategory'] = query.subcategory;
    }
    if (query.brand !== undefined && query.brand !== '') {
      params['brand'] = query.brand;
    }
    if (query.is_active !== undefined && query.is_active !== '') {
      params['is_active'] = query.is_active;
    }
    if (query.ordering !== undefined && query.ordering !== '') {
      params['ordering'] = query.ordering;
    }
    if (query.page !== undefined) {
      params['page'] = query.page;
    }
    if (query.page_size !== undefined) {
      params['page_size'] = query.page_size;
    }
    return this.api.get<Paginated<ProductListItem>>('catalog/products/', params);
  }

  getProduct(id: number | string): Observable<ProductDetail> {
    return this.api.get<ProductDetail>(`catalog/products/${id}/`);
  }

  createProduct(payload: CreateProductPayload): Observable<ProductDetail> {
    return this.api.post<ProductDetail>('catalog/products/', payload);
  }

  updateProduct(id: number | string, payload: UpdateProductPayload): Observable<ProductDetail> {
    return this.api.patch<ProductDetail>(`catalog/products/${id}/`, payload);
  }

  getProductPriceHistory(id: number | string): Observable<PriceHistoryEntry[]> {
    return this.api.get<PriceHistoryEntry[]>(`catalog/products/${id}/price-history/`);
  }
}
