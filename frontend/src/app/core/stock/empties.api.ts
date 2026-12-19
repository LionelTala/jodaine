import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { isDepotMissing } from '../catalog/catalog.api';
import { toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

// --- Structure contrat Laravel : PAR MARQUE (brand) ---

export interface EmptyDashboardProduct {
  id: number | string;
  reference: string;
  name: string;
  pack_label?: string | null;
  packaging_type?: string | null;
  units_per_pack?: number | null;
}

export interface EmptyDashboardBrand {
  brand: {
    id: number | string;
    name: string;
    is_active: boolean;
  };
  total_empty_bottles: number;
  products?: EmptyDashboardProduct[];
}

export interface EmptyDashboardResponse {
  brands: EmptyDashboardBrand[];
}

export type EmptyMovementKind =
  | 'OPENING'
  | 'RETURN_FROM_CLIENT'
  | 'RETURNED_TO_SUPPLIER'
  | 'BREAKAGE'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'CORRECTION';

export interface EmptyUserRef {
  id: number | string;
  username: string;
  display_name?: string | null;
}

export interface EmptyMovementItem {
  id: number | string;
  created_at: string;
  kind: EmptyMovementKind | string;
  kind_label?: string;
  brand: { id: number | string; name: string };
  bottles_delta: number;
  balance_after: number;
  reason?: string | null;
  source_type?: string | null;
  source_id?: number | string | null;
  reverses?: number | string | null;
  reversed_by?: number | string | null;
  created_by: EmptyUserRef | null;
}

export interface EmptyCountItem {
  id: number | string;
  brand: { id: number | string; name: string };
  theoretical_bottles: number;
  counted_bottles: number;
  variance_bottles: number;
  variance_label: string;
  justification?: string | null;
  movement: number | string | null;
  counted_by: EmptyUserRef | string | null;
  counted_at: string;
}

export interface PaginatedResponse<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface MovementsQuery {
  brand?: string | number;
  kind?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

export interface CountsQuery {
  brand?: string | number;
  with_variance?: boolean;
  page?: number;
  page_size?: number;
}

export interface OpeningPayload {
  brand: number | string;
  bottles: number;
  depot_id?: number;
}

export interface ReturnToSupplierPayload {
  brand: number | string;
  bottles: number;
  reason?: string;
  depot_id?: number;
}

export interface BreakagePayload {
  brand: number | string;
  bottles: number;
  reason: string;
  depot_id?: number;
}

export interface AdjustmentPayload {
  brand: number | string;
  direction: 'IN' | 'OUT';
  bottles: number;
  reason: string;
  depot_id?: number;
}

export interface ReverseMovementPayload {
  reason: string;
}

export interface CreateCountPayload {
  brand: number | string;
  counted_bottles: number;
  justification?: string;
  depot_id?: number;
}

/**
 * Service emballages vides — multi-depot, contrat Laravel (par marque/brand).
 *
 * Convention : `depotId?: number | null` en DERNIER argument des methodes.
 *  - Si depotId defini : ?depot=<id> sur GET, depot_id dans le body POST (ADMIN uniquement)
 *  - Sinon : rien n'est ajoute (backend force user.depot pour EMPLOYEE)
 */
@Injectable({ providedIn: 'root' })
export class EmptiesApiService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly base = 'stock/empties';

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
    extra?: Record<string, string | number | boolean>,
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

  getDashboard(depotId?: number | null): Observable<EmptyDashboardResponse> {
    const params = this.withDepotParam(depotId);
    return this.api
      .get<EmptyDashboardResponse>(`${this.base}/dashboard/`, params)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  listMovements(
    query: MovementsQuery = {},
    depotId?: number | null,
  ): Observable<PaginatedResponse<EmptyMovementItem>> {
    const extra: Record<string, string | number | boolean> = {};
    if (query.brand !== undefined && query.brand !== '') {
      extra['brand'] = String(query.brand);
    }
    if (query.kind && query.kind.trim()) {
      extra['kind'] = query.kind.trim();
    }
    if (query.date_from && query.date_from.trim()) {
      extra['date_from'] = query.date_from.trim();
    }
    if (query.date_to && query.date_to.trim()) {
      extra['date_to'] = query.date_to.trim();
    }
    if (query.page) extra['page'] = query.page;
    if (query.page_size) extra['page_size'] = query.page_size;

    const params = this.withDepotParam(depotId, extra);
    return this.api
      .get<PaginatedResponse<EmptyMovementItem>>(`${this.base}/movements/`, params)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  listCounts(
    query: CountsQuery = {},
    depotId?: number | null,
  ): Observable<PaginatedResponse<EmptyCountItem>> {
    const extra: Record<string, string | number | boolean> = {};
    if (query.brand !== undefined && query.brand !== '') {
      extra['brand'] = String(query.brand);
    }
    if (query.with_variance) {
      extra['with_variance'] = 'true';
    }
    if (query.page) extra['page'] = query.page;
    if (query.page_size) extra['page_size'] = query.page_size;

    const params = this.withDepotParam(depotId, extra);
    return this.api
      .get<PaginatedResponse<EmptyCountItem>>(`${this.base}/counts/`, params)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- POST ---

  createOpening(
    payload: OpeningPayload,
    depotId?: number | null,
  ): Observable<EmptyMovementItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api
      .post<EmptyMovementItem>(`${this.base}/opening/`, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  createReturnToSupplier(
    payload: ReturnToSupplierPayload,
    depotId?: number | null,
  ): Observable<EmptyMovementItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api
      .post<EmptyMovementItem>(`${this.base}/returns-to-supplier/`, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  createBreakage(
    payload: BreakagePayload,
    depotId?: number | null,
  ): Observable<EmptyMovementItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api
      .post<EmptyMovementItem>(`${this.base}/breakage/`, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  createAdjustment(
    payload: AdjustmentPayload,
    depotId?: number | null,
  ): Observable<EmptyMovementItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api
      .post<EmptyMovementItem>(`${this.base}/adjustments/`, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  reverseMovement(
    id: number | string,
    payload: ReverseMovementPayload,
  ): Observable<EmptyMovementItem> {
    return this.api
      .post<EmptyMovementItem>(`${this.base}/movements/${id}/reverse/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  createCount(
    payload: CreateCountPayload,
    depotId?: number | null,
  ): Observable<EmptyCountItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api
      .post<EmptyCountItem>(`${this.base}/counts/`, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }
}

// Re-export
export { isDepotMissing };