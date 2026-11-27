import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { Paginated } from '../catalog/catalog.api';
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
}

export interface CreateIssuePayload {
  product: number | string;
  kind: StockIssueKind;
  packs: number;
  bottles: number;
  reason: string;
}

export interface CreateOpeningPayload {
  product: number | string;
  packs: number;
  bottles: number;
}

export interface CreateAdjustmentPayload {
  product: number | string;
  direction: StockAdjustmentDirection;
  packs: number;
  bottles: number;
  reason: string;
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

@Injectable({ providedIn: 'root' })
export class StockApiService {
  private readonly api = inject(ApiService);

  getSummary(): Observable<StockSummaryResponse> {
    return this.api.get<StockSummaryResponse>('stock/summary/');
  }

  listLevels(query: StockLevelsQuery = {}): Observable<Paginated<StockLevelItem>> {
    const params: StockQueryParams = {};
    const search = query.search?.trim();
    if (search) params['search'] = search;
    if (query.category !== undefined && query.category !== '') params['category'] = query.category;
    if (query.brand !== undefined && query.brand !== '') params['brand'] = query.brand;
    if (query.state) params['state'] = query.state;

    const activeMode = query.is_active ?? 'true';
    if (activeMode !== 'all') {
      params['is_active'] = activeMode === 'false' ? false : true;
    }

    if (query.page !== undefined) params['page'] = query.page;
    if (query.page_size !== undefined) params['page_size'] = query.page_size;

    return this.api.get<Paginated<StockLevelItem>>('stock/levels/', params);
  }

  listAlerts(query: StockAlertsQuery = {}): Observable<Paginated<StockLevelItem>> {
    const params: StockQueryParams = {};
    if (query.page !== undefined) params['page'] = query.page;
    if (query.page_size !== undefined) params['page_size'] = query.page_size;
    return this.api.get<Paginated<StockLevelItem>>('stock/alerts/', params);
  }

  setThreshold(
    productId: number | string,
    thresholdPacks: number | null,
  ): Observable<StockLevelItem> {
    return this.api.put<StockLevelItem>(`stock/levels/${productId}/threshold/`, {
      threshold_packs: thresholdPacks,
    });
  }

  createReceipt(payload: CreateReceiptPayload): Observable<StockMovementItem> {
    return this.api.post<StockMovementItem>('stock/receipts/', payload);
  }

  createIssue(payload: CreateIssuePayload): Observable<StockMovementItem> {
    return this.api.post<StockMovementItem>('stock/issues/', payload);
  }

  createOpening(payload: CreateOpeningPayload): Observable<StockMovementItem> {
    return this.api.post<StockMovementItem>('stock/opening/', payload);
  }

  createAdjustment(payload: CreateAdjustmentPayload): Observable<StockMovementItem> {
    return this.api.post<StockMovementItem>('stock/adjustments/', payload);
  }

  reverseMovement(
    movementId: number | string,
    payload: ReverseMovementPayload,
  ): Observable<StockMovementItem> {
    return this.api.post<StockMovementItem>(`stock/movements/${movementId}/reverse/`, payload);
  }

  listMovements(query: StockMovementsQuery = {}): Observable<Paginated<StockMovementItem>> {
    const params: StockQueryParams = {};
    if (query.product !== undefined && query.product !== '') {
      params['product'] = query.product;
    }
    if (query.kind) {
      params['kind'] = query.kind;
    }
    if (query.date_from?.trim()) {
      params['date_from'] = query.date_from.trim();
    }
    if (query.date_to?.trim()) {
      params['date_to'] = query.date_to.trim();
    }
    if (query.page !== undefined) {
      params['page'] = query.page;
    }
    if (query.page_size !== undefined) {
      params['page_size'] = query.page_size;
    }
    return this.api.get<Paginated<StockMovementItem>>('stock/movements/', params);
  }
}
