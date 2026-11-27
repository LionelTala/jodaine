import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { Paginated } from '../catalog/catalog.api';
import { ApiService } from '../services/api.service';

export type InventoryStatus =
  | 'DRAFT'
  | 'IN_PROGRESS'
  | 'TO_VALIDATE'
  | 'VALIDATED'
  | 'CANCELLED';

export type InventoryStatusFilter = '' | InventoryStatus;
export type InventoryLineStateFilter = '' | 'counted' | 'uncounted' | 'variance' | 'excluded';
export type InventoryVarianceDirection = 'SURPLUS' | 'SHORTAGE' | 'NONE';

export interface InventoryUserRef {
  id?: number | string | null;
  username?: string | null;
  display_name?: string | null;
}

export interface InventoryCategoryRef {
  id: number | string;
  name: string;
}

export interface InventorySummary {
  lines_total: number;
  lines_excluded: number;
  lines_counted: number;
  lines_with_variance: number;
  surplus_bottles: number;
  shortage_bottles: number;
}

export interface InventoryItem {
  id: number | string;
  reference: string;
  status: InventoryStatus;
  status_label: string;
  category?: InventoryCategoryRef | null;
  note?: string | null;
  created_by?: InventoryUserRef | null;
  created_at?: string | null;
  submitted_by?: InventoryUserRef | null;
  submitted_at?: string | null;
  validated_by?: InventoryUserRef | null;
  validated_at?: string | null;
  cancelled_by?: InventoryUserRef | null;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  summary: InventorySummary;
}

export interface InventoryStockSnapshot {
  packs: number;
  loose_bottles: number;
  total_bottles: number;
  label: string;
}

export interface InventoryVarianceInfo {
  bottles: number;
  direction: InventoryVarianceDirection;
  label: string;
}

export interface InventoryLineProduct {
  id: number | string;
  reference: string;
  name: string;
  brand_name?: string | null;
  pack_label?: string | null;
  packaging_type?: string | null;
  units_per_pack?: number | null;
}

export interface InventoryLineItem {
  id: number | string;
  product: InventoryLineProduct;
  excluded: boolean;
  counted: boolean;
  theoretical?: InventoryStockSnapshot | null;
  counted_stock?: InventoryStockSnapshot | null;
  variance?: InventoryVarianceInfo | null;
  justification?: string | null;
  counted_by?: InventoryUserRef | null;
  counted_at?: string | null;
  adjustment_movement?: number | string | null;
}

export interface CreateInventoryPayload {
  category?: number | string | null;
  note?: string;
}

export interface CountInventoryLinePayload {
  packs: number;
  bottles: number;
  justification?: string;
}

export interface InventoryReasonPayload {
  reason: string;
}

export interface InventoriesListQuery {
  status?: InventoryStatusFilter;
  page?: number;
  page_size?: number;
}

export interface InventoryLinesQuery {
  search?: string;
  state?: InventoryLineStateFilter;
  page?: number;
  page_size?: number;
}

type InvQueryParams = Record<string, string | number | boolean>;

@Injectable({ providedIn: 'root' })
export class InventoriesApiService {
  private readonly api = inject(ApiService);

  listInventories(query: InventoriesListQuery = {}): Observable<Paginated<InventoryItem>> {
    const params: InvQueryParams = {};
    if (query.status) params['status'] = query.status;
    if (query.page !== undefined) params['page'] = query.page;
    if (query.page_size !== undefined) params['page_size'] = query.page_size;
    return this.api.get<Paginated<InventoryItem>>('stock/inventories/', params);
  }

  createInventory(payload: CreateInventoryPayload): Observable<InventoryItem> {
    return this.api.post<InventoryItem>('stock/inventories/', payload);
  }

  getInventory(id: number | string): Observable<InventoryItem> {
    return this.api.get<InventoryItem>(`stock/inventories/${id}/`);
  }

  listLines(
    inventoryId: number | string,
    query: InventoryLinesQuery = {},
  ): Observable<Paginated<InventoryLineItem>> {
    const params: InvQueryParams = {};
    const search = query.search?.trim();
    if (search) params['search'] = search;
    if (query.state) params['state'] = query.state;
    if (query.page !== undefined) params['page'] = query.page;
    if (query.page_size !== undefined) params['page_size'] = query.page_size;
    return this.api.get<Paginated<InventoryLineItem>>(
      `stock/inventories/${inventoryId}/lines/`,
      params,
    );
  }

  countLine(
    inventoryId: number | string,
    lineId: number | string,
    payload: CountInventoryLinePayload,
  ): Observable<InventoryLineItem> {
    return this.api.put<InventoryLineItem>(
      `stock/inventories/${inventoryId}/lines/${lineId}/count/`,
      payload,
    );
  }

  excludeLine(
    inventoryId: number | string,
    lineId: number | string,
  ): Observable<InventoryLineItem> {
    return this.api.post<InventoryLineItem>(
      `stock/inventories/${inventoryId}/lines/${lineId}/exclude/`,
      {},
    );
  }

  includeLine(
    inventoryId: number | string,
    lineId: number | string,
  ): Observable<InventoryLineItem> {
    return this.api.post<InventoryLineItem>(
      `stock/inventories/${inventoryId}/lines/${lineId}/include/`,
      {},
    );
  }

  startInventory(inventoryId: number | string): Observable<InventoryItem> {
    return this.api.post<InventoryItem>(`stock/inventories/${inventoryId}/start/`, {});
  }

  submitInventory(inventoryId: number | string): Observable<InventoryItem> {
    return this.api.post<InventoryItem>(`stock/inventories/${inventoryId}/submit/`, {});
  }

  validateInventory(inventoryId: number | string): Observable<InventoryItem> {
    return this.api.post<InventoryItem>(`stock/inventories/${inventoryId}/validate/`, {});
  }

  reopenInventory(
    inventoryId: number | string,
    payload: InventoryReasonPayload,
  ): Observable<InventoryItem> {
    return this.api.post<InventoryItem>(`stock/inventories/${inventoryId}/reopen/`, payload);
  }

  cancelInventory(
    inventoryId: number | string,
    payload: InventoryReasonPayload,
  ): Observable<InventoryItem> {
    return this.api.post<InventoryItem>(`stock/inventories/${inventoryId}/cancel/`, payload);
  }
}
