import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';

import { toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

// --- Nouvelle structure : par marque (ContainerType) ---

export interface EmptyDashboardProduct {
  product_id: number | string;
  reference: string;
  name: string;
  volume_cl: number | null;
  units_per_pack: number;
  theoretical_packs: number;
}

export interface EmptyDashboardContainer {
  container_id: number | string;
  brand_name: string;
  is_active: boolean;
  total_empty_bottles: number;
  estimated_packs: number;
  estimated_packs_basis: string;
  products: EmptyDashboardProduct[];
}

export interface EmptyDashboardResponse {
  containers: EmptyDashboardContainer[];
}

// --- Mouvements et comptages (inchangés) ---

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
  kind: EmptyMovementKind;
  kind_label?: string;
  container: { id: number | string; name: string };
  product: { id: number | string; reference?: string | null; name: string } | null;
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
  container: { id: number | string; name: string };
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
  container?: string | number;
  kind?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

export interface CountsQuery {
  container?: string | number;
  with_variance?: boolean;
  page?: number;
  page_size?: number;
}

export interface OpeningPayload {
  container: number | string;
  bottles: number;
}

export interface ReturnToSupplierPayload {
  container: number | string;
  bottles: number;
  reason?: string;
}

export interface BreakagePayload {
  container: number | string;
  bottles: number;
  reason: string;
}

export interface AdjustmentPayload {
  container: number | string;
  direction: 'IN' | 'OUT';
  bottles: number;
  reason: string;
}

export interface ReverseMovementPayload {
  reason: string;
}

export interface CreateCountPayload {
  container: number | string;
  counted_bottles: number;
  justification?: string;
}

function normalizePaginated<T>(raw: unknown, fallbackPage = 1, fallbackSize = 10): PaginatedResponse<T> {
  if (Array.isArray(raw)) {
    return {
      count: raw.length,
      page: fallbackPage,
      page_size: fallbackSize,
      results: raw as T[],
    };
  }
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const results = Array.isArray(obj['results']) ? (obj['results'] as T[]) : [];
  const count = typeof obj['count'] === 'number' ? obj['count'] : results.length;
  const page = typeof obj['page'] === 'number' ? obj['page'] : fallbackPage;
  const pageSize = typeof obj['page_size'] === 'number' ? obj['page_size'] : fallbackSize;
  return { count, page, page_size: pageSize, results };
}

@Injectable({ providedIn: 'root' })
export class EmptiesApiService {
  private readonly api = inject(ApiService);
  private readonly base = 'stock/empties';

  getDashboard(): Observable<EmptyDashboardResponse> {
    return this.api
      .get<EmptyDashboardResponse>(`${this.base}/dashboard/`)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  listMovements(query: MovementsQuery = {}): Observable<PaginatedResponse<EmptyMovementItem>> {
    const params: Record<string, string | number> = {};
    if (query.container !== undefined && query.container !== '') {
      params['container'] = String(query.container);
    }
    if (query.kind && query.kind.trim()) {
      params['kind'] = query.kind.trim();
    }
    if (query.date_from && query.date_from.trim()) {
      params['date_from'] = query.date_from.trim();
    }
    if (query.date_to && query.date_to.trim()) {
      params['date_to'] = query.date_to.trim();
    }
    if (query.page) {
      params['page'] = query.page;
    }
    if (query.page_size) {
      params['page_size'] = query.page_size;
    }
    return this.api.get<unknown>(`${this.base}/movements/`, params).pipe(
      map((res) =>
        normalizePaginated<EmptyMovementItem>(res, query.page ?? 1, query.page_size ?? 10),
      ),
      catchError((err: unknown) => throwError(() => toApiError(err))),
    );
  }

  createOpening(payload: OpeningPayload): Observable<EmptyMovementItem> {
    return this.api
      .post<EmptyMovementItem>(`${this.base}/opening/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  createReturnToSupplier(payload: ReturnToSupplierPayload): Observable<EmptyMovementItem> {
    return this.api
      .post<EmptyMovementItem>(`${this.base}/returns-to-supplier/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  createBreakage(payload: BreakagePayload): Observable<EmptyMovementItem> {
    return this.api
      .post<EmptyMovementItem>(`${this.base}/breakage/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  createAdjustment(payload: AdjustmentPayload): Observable<EmptyMovementItem> {
    return this.api
      .post<EmptyMovementItem>(`${this.base}/adjustments/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  reverseMovement(id: number | string, payload: ReverseMovementPayload): Observable<EmptyMovementItem> {
    return this.api
      .post<EmptyMovementItem>(`${this.base}/movements/${id}/reverse/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  listCounts(query: CountsQuery = {}): Observable<PaginatedResponse<EmptyCountItem>> {
    const params: Record<string, string | number> = {};
    if (query.container !== undefined && query.container !== '') {
      params['container'] = String(query.container);
    }
    if (query.with_variance) {
      params['with_variance'] = 'true';
    }
    if (query.page) {
      params['page'] = query.page;
    }
    if (query.page_size) {
      params['page_size'] = query.page_size;
    }
    return this.api.get<unknown>(`${this.base}/counts/`, params).pipe(
      map((res) => normalizePaginated<EmptyCountItem>(res, query.page ?? 1, query.page_size ?? 10)),
      catchError((err: unknown) => throwError(() => toApiError(err))),
    );
  }

  createCount(payload: CreateCountPayload): Observable<EmptyCountItem> {
    return this.api
      .post<EmptyCountItem>(`${this.base}/counts/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }
  deleteContainer(id: number | string): Observable<void> {
  return this.api
    .delete<void>(`${this.base}/containers/${id}/`)
    .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
}
}