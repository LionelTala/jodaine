import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { Paginated, isDepotMissing } from '../catalog/catalog.api';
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
  depot_id?: number | string | null;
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
  depot_id?: number;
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

/**
 * Service inventaires — multi-depot.
 *
 * Convention : `depotId?: number | null` en DERNIER argument des methodes de liste/creation.
 *  - Les transitions (start, submit, validate, reopen, cancel) NE prennent PAS de depotId :
 *    elles portent sur un inventaire deja identifie (le backend connait son depot).
 *  - Le POST /stock/inventories recoit depot_id en body pour un ADMIN.
 */
@Injectable({ providedIn: 'root' })
export class InventoriesApiService {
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
    extra?: InvQueryParams,
  ): InvQueryParams {
    const params: InvQueryParams = {};
    const d = this.normalizeDepotId(depotId);
    if (d !== null) params['depot'] = d;
    if (extra) {
      for (const [key, val] of Object.entries(extra)) {
        if (val !== undefined && val !== null && val !== '') params[key] = val;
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

  listInventories(
    query: InventoriesListQuery = {},
    depotId?: number | null,
  ): Observable<Paginated<InventoryItem>> {
    const extra: InvQueryParams = {};
    if (query.status) extra['status'] = query.status;
    if (query.page !== undefined) extra['page'] = query.page;
    if (query.page_size !== undefined) extra['page_size'] = query.page_size;

    const params = this.withDepotParam(depotId, extra);
    return this.api.get<Paginated<InventoryItem>>('stock/inventories/', params);
  }

  getInventory(
    id: number | string,
    depotId?: number | null,
  ): Observable<InventoryItem> {
    const params = this.withDepotParam(depotId);
    return this.api.get<InventoryItem>(`stock/inventories/${id}/`, params);
  }

  listLines(
    inventoryId: number | string,
    query: InventoryLinesQuery = {},
    depotId?: number | null,
  ): Observable<Paginated<InventoryLineItem>> {
    const extra: InvQueryParams = {};
    const search = query.search?.trim();
    if (search) extra['search'] = search;
    if (query.state) extra['state'] = query.state;
    if (query.page !== undefined) extra['page'] = query.page;
    if (query.page_size !== undefined) extra['page_size'] = query.page_size;

    const params = this.withDepotParam(depotId, extra);
    return this.api.get<Paginated<InventoryLineItem>>(
      `stock/inventories/${inventoryId}/lines/`,
      params,
    );
  }

  // --- POST / PUT ---

  createInventory(
    payload: CreateInventoryPayload,
    depotId?: number | null,
  ): Observable<InventoryItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api.post<InventoryItem>('stock/inventories/', body);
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

// Re-export
export { isDepotMissing };