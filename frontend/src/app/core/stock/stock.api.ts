import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { Paginated, isDepotMissing } from '../catalog/catalog.api';
import { ApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

type StockQueryParams = Record<string, string | number | boolean>;

export type StockState = 'NORMAL' | 'LOW' | 'CRITICAL' | 'RUPTURE' | 'NOT_CONFIGURED';
export type StockStateFilter = '' | StockState;
export type ProductActiveFilter = 'true' | 'false' | 'all';

export interface StockProductInfo {
  id: number | string;
  reference: string;
  name: string;
  brand_name?: string | null;
  category_name?: string | null;
  packaging_type?: 'CRATE' | 'CARTON' | string;
  pack_label?: string | null;
  units_per_pack?: number | null;
  volume_label?: string | null;
  is_active?: boolean;
}

export interface StockQuantityInfo {
  packs: number;
  loose_bottles: number;
  total_bottles: number;
  label: string;
}

export interface StockLevelItem {
  product: StockProductInfo;
  stock: StockQuantityInfo;
  threshold_packs: number | null;
  state: StockState;
  state_label: string;
}

export interface StockSummaryCounts {
  NORMAL: number;
  LOW: number;
  CRITICAL: number;
  RUPTURE: number;
  NOT_CONFIGURED: number;
}

export interface StockSummaryResponse {
  total_products: number;
  counts: StockSummaryCounts;
}

export interface StockLevelsQuery {
  search?: string;
  category?: string | number;
  brand?: string | number;
  state?: StockStateFilter;
  is_active?: ProductActiveFilter;
  page?: number;
  page_size?: number;
}

export interface StockAlertsQuery {
  page?: number;
  page_size?: number;
}

export type StockMovementKind =
  | 'RECEIPT'
  | 'OPENING'
  | 'SALE'
  | 'BREAKAGE'
  | 'DAMAGED'
  | 'LOSS'
  | 'OTHER_OUT'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'CORRECTION';

export type StockIssueKind = 'BREAKAGE' | 'DAMAGED' | 'LOSS' | 'OTHER_OUT';
export type StockAdjustmentDirection = 'IN' | 'OUT';

export interface StockMovementProductRef {
  id: number | string;
  reference: string;
  name: string;
  pack_label?: string | null;
}

export interface StockMovementQuantity {
  packs: number;
  loose_bottles: number;
  total_bottles: number;
  label: string;
}

export interface StockMovementBalanceAfter {
  packs: number;
  loose_bottles: number;
  label: string;
  total_bottles: number;
}

export interface StockMovementActor {
  id?: number | string | null;
  username?: string | null;
  display_name?: string | null;
}

export interface StockMovementItem {
  id: number | string;
  created_at: string;
  kind: StockMovementKind | string;
  kind_label: string;
  product: StockMovementProductRef;
  bottles_delta: number;
  quantity: StockMovementQuantity;
  balance_after: StockMovementBalanceAfter;
  reason?: string | null;
  source_type?: string | null;
  source_id?: string | number | null;
  reverses?: number | string | null;
  reversed_by?: number | string | null;
  created_by?: StockMovementActor | null;
}

export interface CreateReceiptPayload {
  product: number | string;
  packs: number;
  reason?: string;
  depot_id?: number;
}

export interface CreateIssuePayload {
  product: number | string;
  kind: StockIssueKind;
  packs: number;
  bottles: number;
  reason: string;
  depot_id?: number;
}

export interface CreateOpeningPayload {
  product: number | string;
  packs: number;
  bottles: number;
  depot_id?: number;
}

export interface CreateAdjustmentPayload {
  product: number | string;
  direction: StockAdjustmentDirection;
  packs: number;
  bottles: number;
  reason: string;
  depot_id?: number;
}

export interface ReverseMovementPayload {
  reason: string;
}

export interface StockMovementsQuery {
  product?: number | string;
  kind?: StockMovementKind | '';
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

/**
 * Service stock de base — multi-depot.
 *
 * Convention : les methodes gardent leurs arguments existants et ajoutent
 * `depotId?: number | null` en DERNIER argument (optionnel).
 *  - Si depotId defini : ?depot=<id> sur GET, depot_id dans le body POST/PUT (ADMIN uniquement)
 *  - Si depotId null/undefined (EMPLOYEE ou ADMIN sans ?depot=) : rien n'est ajoute
 *    (le backend force user.depot pour EMPLOYEE ; pour ADMIN sans ?depot=, le backend
 *     renvoie 400 errors.depot -> a gerer via isDepotMissing)
 */
@Injectable({ providedIn: 'root' })
export class StockApiService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  private normalizeDepotId(depotId: number | null | undefined): number | null {
    if (depotId === null || depotId === undefined) return null;
    const n = typeof depotId === 'number' ? depotId : Number(depotId);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
  }

  private isAdminOrSuperAdmin(): boolean {
    return this.auth.hasRole('ADMIN', 'SUPER_ADMIN');
  }

  private withDepotParam(
    depotId: number | null | undefined,
    extra?: StockQueryParams,
  ): StockQueryParams {
    const params: StockQueryParams = {};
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

  // --- GET ---

  getSummary(depotId?: number | null): Observable<StockSummaryResponse> {
    const params = this.withDepotParam(depotId);
    return this.api.get<StockSummaryResponse>('stock/summary/', params);
  }

  listLevels(
    query: StockLevelsQuery = {},
    depotId?: number | null,
  ): Observable<Paginated<StockLevelItem>> {
    const extra: StockQueryParams = {};
    const search = query.search?.trim();
    if (search) extra['search'] = search;
    if (query.category !== undefined && query.category !== '') extra['category'] = query.category;
    if (query.brand !== undefined && query.brand !== '') extra['brand'] = query.brand;
    if (query.state) extra['state'] = query.state;

    const activeMode = query.is_active ?? 'true';
    if (activeMode !== 'all') {
      extra['is_active'] = activeMode === 'false' ? false : true;
    }

    if (query.page !== undefined) extra['page'] = query.page;
    if (query.page_size !== undefined) extra['page_size'] = query.page_size;

    const params = this.withDepotParam(depotId, extra);
    return this.api.get<Paginated<StockLevelItem>>('stock/levels/', params);
  }

  listAlerts(
    query: StockAlertsQuery = {},
    depotId?: number | null,
  ): Observable<Paginated<StockLevelItem>> {
    const extra: StockQueryParams = {};
    if (query.page !== undefined) extra['page'] = query.page;
    if (query.page_size !== undefined) extra['page_size'] = query.page_size;
    const params = this.withDepotParam(depotId, extra);
    return this.api.get<Paginated<StockLevelItem>>('stock/alerts/', params);
  }

  listMovements(
    query: StockMovementsQuery = {},
    depotId?: number | null,
  ): Observable<Paginated<StockMovementItem>> {
    const extra: StockQueryParams = {};
    if (query.product !== undefined && query.product !== '') {
      extra['product'] = query.product;
    }
    if (query.kind) extra['kind'] = query.kind;
    if (query.date_from?.trim()) extra['date_from'] = query.date_from.trim();
    if (query.date_to?.trim()) extra['date_to'] = query.date_to.trim();
    if (query.page !== undefined) extra['page'] = query.page;
    if (query.page_size !== undefined) extra['page_size'] = query.page_size;
    const params = this.withDepotParam(depotId, extra);
    return this.api.get<Paginated<StockMovementItem>>('stock/movements/', params);
  }

  // --- PUT / POST ---

  setThreshold(
    productId: number | string,
    thresholdPacks: number | null,
    depotId?: number | null,
  ): Observable<StockLevelItem> {
    const params = this.withDepotParam(depotId);
    const body = this.withDepotId(depotId, { threshold_packs: thresholdPacks });
    // PUT sur un endpoint qui accepte ?depot= en query ET depot_id en body (ADMIN)
    return this.api.put<StockLevelItem>(
      `stock/levels/${productId}/threshold/?${this.qs(params)}`,
      body,
    );
  }

  createReceipt(
    payload: CreateReceiptPayload,
    depotId?: number | null,
  ): Observable<StockMovementItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api.post<StockMovementItem>('stock/receipts/', body);
  }

  createIssue(
    payload: CreateIssuePayload,
    depotId?: number | null,
  ): Observable<StockMovementItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api.post<StockMovementItem>('stock/issues/', body);
  }

  createOpening(
    payload: CreateOpeningPayload,
    depotId?: number | null,
  ): Observable<StockMovementItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api.post<StockMovementItem>('stock/opening/', body);
  }

  createAdjustment(
    payload: CreateAdjustmentPayload,
    depotId?: number | null,
  ): Observable<StockMovementItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api.post<StockMovementItem>('stock/adjustments/', body);
  }

  reverseMovement(
    movementId: number | string,
    payload: ReverseMovementPayload,
  ): Observable<StockMovementItem> {
    return this.api.post<StockMovementItem>(`stock/movements/${movementId}/reverse/`, payload);
  }

  // --- Helper query string ---
  private qs(params: StockQueryParams): string {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === '') continue;
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
    return parts.join('&');
  }
}

// Re-export pour usage pratique dans les composants stock.
export { isDepotMissing };