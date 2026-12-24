import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { ApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

// =========================================================================
// TYPES PARTAGES
// =========================================================================

export type CatalogQueryParams = Record<string, string | number | boolean | undefined>;

export interface Paginated<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export type PackagingType = 'CRATE' | 'CARTON';
export type PackLabel = 'Casier' | 'Carton';

// ---------- Brands ----------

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
  is_active?: boolean;
  depot_id?: number;
}

export interface UpdateBrandPayload {
  name?: string;
  is_active?: boolean;
  depot_id?: number;
}

// ---------- Categories ----------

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
  depot_id?: number;
}

export interface UpdateCategoryPayload {
  name?: string;
  allow_mixed_packaging?: boolean;
  is_active?: boolean;
  depot_id?: number;
}

// ---------- Subcategories ----------

export interface SubcategoryItem {
  id: number | string;
  category: number | string;
  packaging_type: PackagingType;
  pack_label: PackLabel;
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

// ---------- Products ----------

export interface ProductFormat {
  code: string;
  label: string;
  bottles: number;
  sale_price: number | string;
}

export interface ProductBrandRef {
  id: number | string;
  name: string;
  is_active?: boolean;
}

export interface ProductCategoryRef {
  id: number | string;
  name: string;
  code?: string;
  packaging_type?: PackagingType;
  pack_label?: PackLabel;
  sells_half_pack?: boolean;
  allow_mixed_packaging?: boolean;
}

export interface ProductSubcategoryRef {
  id: number | string;
  name: string;
  reference_price?: number | string;
  packaging_type?: PackagingType;
  pack_label?: PackLabel;
}

export interface ProductDepotRef {
  id: number | string;
  code: string;
  name: string;
}

export interface ProductListItem {
  id: number | string;
  reference: string;
  name: string;
  depot_id: number | string | null;
  depot: ProductDepotRef | null;
  brand: number | string | ProductBrandRef;
  brand_name?: string;
  category: number | string | ProductCategoryRef;
  category_name?: string;
  subcategory: number | string | ProductSubcategoryRef | null;
  subcategory_name?: string | null;
  volume_cl: number | string | null;
  volume_label?: string | null;
  packaging_type: PackagingType;
  pack_label?: PackLabel;
  sells_half_pack?: boolean;
  empty_return_required?: boolean;
  units_per_pack: number;
  purchase_price_pack: number | string | null;
  sale_price_pack: number | string;
  sale_price_half_pack?: number | string | null;
  sale_price_unit: number | string;
  formats?: ProductFormat[];
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SubcategoryChangedInfo {
  from?: { id: number | string; name: string } | null;
  to?: { id: number | string; name: string } | null;
}

export interface ProductDetail extends ProductListItem {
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
  depot_id?: number;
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
  depot_id?: number;
}

// ---------- Price history (contrat Laravel) ----------

export interface PriceVersionChangedBy {
  id: number | string;
  username: string;
  display_name: string;
}

export interface PriceVersionSubcategory {
  id: number | string;
  name: string;
}

export interface PriceVersion {
  id: number | string;
  effective_from: string;
  changed_by: PriceVersionChangedBy | null;
  purchase_price_pack: number | string | null;
  sale_price_pack: number | string;
  sale_price_half_pack: number | string | null;
  sale_price_unit: number | string;
  units_per_pack: number;
  subcategory: PriceVersionSubcategory | null;
  note: string;
}



// ---------- Helpers ----------

/**
 * Detecte une erreur "depot obligatoire pour un administrateur".
 * Le backend renvoie 400 avec errors.depot = ["Le parametre « depot » est obligatoire..."].
 * Les composants doivent afficher ce cas dans la page (message clair), PAS en toast.
 */
export function isDepotMissing(err: ApiError | null | undefined): boolean {
  if (!err) return false;
  if (err.status !== 400) return false;
  const depotErrors = err.errors?.['depot'];
  return Array.isArray(depotErrors) && depotErrors.length > 0;
}

// =========================================================================
// SERVICE — CATALOGUE MULTI-DEPOT
// =========================================================================
//
// Convention de signature :
//   Les methodes conservent les arguments existants (query, payload, id...)
//   dans le MEME ORDRE qu'avant, et ajoutent `depotId?: number | null` en
//   DERNIER argument (optionnel).
//   -> Tous les appels existants compilent sans modification.
//   -> Au Lot C, les composants ajouteront `this.depotId()` en dernier arg.
//
// Regles multi-depot :
//   - Si `depotId` est un nombre valide :
//       * tous les GET recoivent ?depot=<depotId>
//       * tous les POST/PATCH recoivent depot_id=<depotId> dans le body
//         UNIQUEMENT si l'utilisateur est ADMIN ou SUPER_ADMIN.
//   - Si `depotId` est null ou undefined (EMPLOYEE ou ADMIN sans ?depot) :
//       * pas de ?depot dans l'URL
//       * pas de depot_id dans le body
//       * pour un EMPLOYEE : le backend force user.depot.id
//       * pour un ADMIN : le backend renverra 400 errors.depot -> a gerer via isDepotMissing

@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  // --- internes ---

  private normalizeDepotId(depotId: number | null | undefined): number | null {
    if (depotId === null || depotId === undefined) return null;
    const n = typeof depotId === 'number' ? depotId : Number(depotId);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
  }

  private isAdminOrSuperAdmin(): boolean {
    return this.auth.hasRole('ADMIN', 'SUPER_ADMIN');
  }

  /**
   * Construit les parametres query avec ?depot=<id> si depotId est defini.
   * Filtre les valeurs undefined / null / '' avant envoi.
   */
  private buildParams(
    depotId: number | null | undefined,
    extra?: CatalogQueryParams,
  ): Record<string, string | number | boolean> {
    const params: Record<string, string | number | boolean> = {};
    const d = this.normalizeDepotId(depotId);
    if (d !== null) {
      params['depot'] = d;
    }
    if (extra) {
      for (const [key, val] of Object.entries(extra)) {
        if (val !== undefined && val !== null && val !== '') {
          params[key] = val;
        }
      }
    }
    return params;
  }

  /**
   * Construit un body en injectant depot_id si l'utilisateur est ADMIN/SUPER_ADMIN
   * et que depotId est defini. Pour un EMPLOYEE, n'ajoute jamais depot_id.
   */
  private withDepotId<T extends object>(
    depotId: number | null | undefined,
    body: T,
  ): T {
    const d = this.normalizeDepotId(depotId);
    if (d !== null && this.isAdminOrSuperAdmin()) {
      return { ...body, depot_id: d };
    }
    return body;
  }

  // --- BRANDS ---

  listBrands(
    query: BrandListQuery = {},
    depotId?: number | null,
  ): Observable<Paginated<BrandItem>> {
    const params = this.buildParams(depotId, {
      search: query.search?.trim(),
      is_active: query.is_active,
      page: query.page,
      page_size: query.page_size,
    });
    return this.api.get<Paginated<BrandItem>>('catalog/brands/', params);
  }

  createBrand(
    payload: CreateBrandPayload,
    depotId?: number | null,
  ): Observable<BrandItem> {
    const partial: CreateBrandPayload = { name: payload.name.trim() };
    if (payload.is_active !== undefined) partial.is_active = payload.is_active;
    const body = this.withDepotId(depotId, partial);
    return this.api.post<BrandItem>('catalog/brands/', body);
  }

  updateBrand(
    id: number | string,
    payload: UpdateBrandPayload,
    depotId?: number | null,
  ): Observable<BrandItem> {
    const partial: UpdateBrandPayload = {};
    if (payload.name !== undefined) partial.name = payload.name.trim();
    if (payload.is_active !== undefined) partial.is_active = payload.is_active;
    const body = this.withDepotId(depotId, partial);
    return this.api.patch<BrandItem>(`catalog/brands/${id}/`, body);
  }

  // --- CATEGORIES ---

  listCategories(
    query: CategoryListQuery = {},
    depotId?: number | null,
  ): Observable<CategoryItem[]> {
    const params = this.buildParams(depotId, {
      is_active: query.is_active,
    });
    return this.api.get<CategoryItem[]>('catalog/categories/', params);
  }

  createCategory(
    payload: CreateCategoryPayload,
    depotId?: number | null,
  ): Observable<CategoryItem> {
    const partial: CreateCategoryPayload = {
      name: payload.name.trim(),
      code: payload.code.trim().toUpperCase(),
      packaging_type: payload.packaging_type,
    };
    if (payload.allow_mixed_packaging !== undefined) {
      partial.allow_mixed_packaging = payload.allow_mixed_packaging;
    }
    const body = this.withDepotId(depotId, partial);
    return this.api.post<CategoryItem>('catalog/categories/', body);
  }

  updateCategory(
    id: number | string,
    payload: UpdateCategoryPayload,
    depotId?: number | null,
  ): Observable<CategoryItem> {
    // code et packaging_type sont IMMUABLES cote backend -> on ne les envoie jamais.
    const partial: UpdateCategoryPayload = {};
    if (payload.name !== undefined) partial.name = payload.name.trim();
    if (payload.allow_mixed_packaging !== undefined) {
      partial.allow_mixed_packaging = payload.allow_mixed_packaging;
    }
    if (payload.is_active !== undefined) partial.is_active = payload.is_active;
    const body = this.withDepotId(depotId, partial);
    return this.api.patch<CategoryItem>(`catalog/categories/${id}/`, body);
  }

  // --- SUBCATEGORIES ---

  listSubcategories(
    query: SubcategoryListQuery = {},
    depotId?: number | null,
  ): Observable<SubcategoryItem[]> {
    const params = this.buildParams(depotId, {
      category: query.category,
      has_products: query.has_products,
    });
    return this.api.get<SubcategoryItem[]>('catalog/subcategories/', params);
  }

  previewSubcategory(
    categoryId: number | string,
    price: number,
    packagingType?: PackagingType,
    depotId?: number | null,
  ): Observable<SubcategoryPreviewResponse> {
    const params = this.buildParams(depotId, {
      category: categoryId,
      price: Math.trunc(price),
      packaging_type: packagingType,
    });
    return this.api.get<SubcategoryPreviewResponse>('catalog/subcategory-preview/', params);
  }

  // --- PRODUCTS ---

  listProducts(
    query: ProductListQuery = {},
    depotId?: number | null,
  ): Observable<Paginated<ProductListItem>> {
    const params = this.buildParams(depotId, {
      search: query.search?.trim(),
      category: query.category,
      subcategory: query.subcategory,
      brand: query.brand,
      is_active: query.is_active,
      ordering: query.ordering,
      page: query.page,
      page_size: query.page_size,
    });
    return this.api.get<Paginated<ProductListItem>>('catalog/products/', params);
  }

    getProduct(
    id: number | string,
    _depotId?: number | null, // ignoré : le produit porte son depot_id (contrat backend)
  ): Observable<ProductDetail> {
    return this.api.get<ProductDetail>(`catalog/products/${id}/`, {});
  }

  createProduct(
    payload: CreateProductPayload,
    depotId?: number | null,
  ): Observable<ProductDetail> {
    const partial: CreateProductPayload = {
      name: payload.name.trim(),
      brand: payload.brand,
      volume_cl: payload.volume_cl,
      category: payload.category,
      units_per_pack: payload.units_per_pack,
      purchase_price_pack: payload.purchase_price_pack,
      sale_price_pack: payload.sale_price_pack,
      sale_price_unit: payload.sale_price_unit,
    };
    if (payload.packaging_type !== undefined) partial.packaging_type = payload.packaging_type;
    if (payload.sale_price_half_pack !== undefined) {
      partial.sale_price_half_pack = payload.sale_price_half_pack;
    }
    if (payload.empty_return_required !== undefined) {
      partial.empty_return_required = payload.empty_return_required;
    }
    if (payload.is_active !== undefined) partial.is_active = payload.is_active;
    if (payload.change_note !== undefined && payload.change_note.trim()) {
      partial.change_note = payload.change_note.trim();
    }
    const body = this.withDepotId(depotId, partial);
    return this.api.post<ProductDetail>('catalog/products/', body);
  }

    updateProduct(
    id: number | string,
    payload: UpdateProductPayload,
    _depotId?: number | null, // ignoré : le backend utilise le depot_id du produit
  ): Observable<ProductDetail> {
    // category, reference, packaging_type sont IMMUABLES cote backend.
    // depot_id n'est JAMAIS envoyé en PATCH (le produit connaît son dépôt).
    const partial: UpdateProductPayload = {};
    if (payload.name !== undefined) partial.name = payload.name.trim();
    if (payload.brand !== undefined) partial.brand = payload.brand;
    if (payload.volume_cl !== undefined) partial.volume_cl = payload.volume_cl;
    if (payload.units_per_pack !== undefined) partial.units_per_pack = payload.units_per_pack;
    if (payload.empty_return_required !== undefined) {
      partial.empty_return_required = payload.empty_return_required;
    }
    if (payload.purchase_price_pack !== undefined) {
      partial.purchase_price_pack = payload.purchase_price_pack;
    }
    if (payload.sale_price_pack !== undefined) {
      partial.sale_price_pack = payload.sale_price_pack;
    }
    if (payload.sale_price_half_pack !== undefined) {
      partial.sale_price_half_pack = payload.sale_price_half_pack;
    }
    if (payload.sale_price_unit !== undefined) {
      partial.sale_price_unit = payload.sale_price_unit;
    }
    if (payload.is_active !== undefined) partial.is_active = payload.is_active;
    if (payload.change_note !== undefined && payload.change_note.trim()) {
      partial.change_note = payload.change_note.trim();
    }
    return this.api.patch<ProductDetail>(`catalog/products/${id}/`, partial);
  }

  /**
   * Historique des prix — retour TABLEAU (depagine la reponse du backend).
   * Contrat Laravel : { count, page, page_size, results } -> tableau de PriceVersion.
   */
    getProductPriceHistory(
    id: number | string,
    _depotId?: number | null,
    query: { page?: number; page_size?: number } = {},
  ): Observable<PriceVersion[]> {
    return this.getProductPriceHistoryPaged(id, query).pipe(
      map((res) => res.results),
    );
  }

  getProductPriceHistoryPaged(
    id: number | string,
    query: { page?: number; page_size?: number } = {},
  ): Observable<Paginated<PriceVersion>> {
    // Pas de ?depot= : l'historique est attaché au produit, qui porte son dépôt.
    const params = this.buildParams(null, {
      page: query.page,
      page_size: query.page_size,
    });
    return this.api.get<Paginated<PriceVersion>>(
      `catalog/products/${id}/price-history/`,
      params,
    );
  }
}

/**
 * @deprecated Alias de compatibilite pour les composants existants qui importent
 * encore CatalogApiService. Sera supprime au Lot C.
 */
export { CatalogService as CatalogApiService };