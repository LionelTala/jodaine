import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';

import { toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

export interface EmptyContainerRef {
  id: number | string;
  name: string;
  is_active?: boolean;
}

export interface EmptyProductRef {
  id: number | string;
  reference?: string | null;
  name: string;
  empty_return_required?: boolean;
}

export interface EmptyUserRef {
  id: number | string;
  username: string;
  display_name?: string | null;
}

export interface EmptyLevelItem {
  container: EmptyContainerRef;
  products: EmptyProductRef[];
  bottles: number;
  last_movement_at: string | null;
}

export interface EmptySummary {
  container_types: number;
  total_bottles: number;
  counts_with_variance_last_30_days: number;
}

export type EmptyMovementKind =
  | 'OPENING'
  | 'RETURN_FROM_CLIENT'
  | 'RETURNED_TO_SUPPLIER'
  | 'BREAKAGE'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'CORRECTION';

export interface EmptyMovementItem {
  id: number | string;
  created_at: string;
  kind: EmptyMovementKind;
  kind_label?: string;
  container: EmptyContainerRef;
  product: EmptyProductRef | null;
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
  container: EmptyContainerRef;
  theoretical_bottles: number;
  counted_bottles: number;
  variance_bottles: number;
  variance_label: string;
  justification?: string | null;
  movement: number | string | null;
  counted_by: EmptyUserRef | string | null;
  counted_at: string;
}

export interface EmptyContainerItem {
  id: number | string;
  name: string;
  is_active: boolean;
  products: EmptyProductRef[];
}

export interface PaginatedResponse<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface LevelsQuery {
  search?: string;
  page?: number;
  page_size?: number;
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

export interface CreateContainerPayload {
  name: string;
}

export interface UpdateContainerPayload {
  name?: string;
  is_active?: boolean;
}

export interface AssignProductsPayload {
  products: Array<number | string>;
}

export interface CatalogProductSearchItem {
  id: number | string;
  reference?: string | null;
  name: string;
  empty_return_required?: boolean;
  is_active?: boolean;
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

  getSummary(): Observable<EmptySummary> {
    return this.api
      .get<EmptySummary>(`${this.base}/summary/`)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  listLevels(query: LevelsQuery = {}): Observable<PaginatedResponse<EmptyLevelItem>> {
    const params: Record<string, string | number> = {};
    if (query.search && query.search.trim()) {
      params['search'] = query.search.trim();
    }
    if (query.page) {
      params['page'] = query.page;
    }
    if (query.page_size) {
      params['page_size'] = query.page_size;
    }
    return this.api.get<unknown>(`${this.base}/levels/`, params).pipe(
      map((res) => normalizePaginated<EmptyLevelItem>(res, query.page ?? 1, query.page_size ?? 10)),
      catchError((err: unknown) => throwError(() => toApiError(err))),
    );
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

  listContainers(): Observable<EmptyContainerItem[]> {
    return this.api.get<unknown>(`${this.base}/containers/`).pipe(
      map((raw) => {
        if (Array.isArray(raw)) return raw as EmptyContainerItem[];
        const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        return Array.isArray(obj['results']) ? (obj['results'] as EmptyContainerItem[]) : [];
      }),
      catchError((err: unknown) => throwError(() => toApiError(err))),
    );
  }

  createContainer(payload: CreateContainerPayload): Observable<EmptyContainerItem> {
    return this.api
      .post<EmptyContainerItem>(`${this.base}/containers/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  updateContainer(id: number | string, payload: UpdateContainerPayload): Observable<EmptyContainerItem> {
    return this.api
      .patch<EmptyContainerItem>(`${this.base}/containers/${id}/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  assignProducts(
    id: number | string,
    payload: AssignProductsPayload,
  ): Observable<EmptyContainerItem> {
    return this.api
      .post<EmptyContainerItem>(`${this.base}/containers/${id}/assign/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  searchReturnableProducts(search: string): Observable<CatalogProductSearchItem[]> {
    const params: Record<string, string | number> = {
      search: search.trim(),
      page_size: 50,
    };
    return this.api.get<unknown>('catalog/products/', params).pipe(
      map((raw) => {
        const list: CatalogProductSearchItem[] = Array.isArray(raw)
          ? (raw as CatalogProductSearchItem[])
          : Array.isArray((raw as Record<string, unknown>)?.['results'])
            ? (((raw as Record<string, unknown>)['results']) as CatalogProductSearchItem[])
            : [];
        return list.filter((p) => Boolean(p.empty_return_required));
      }),
      catchError((err: unknown) => throwError(() => toApiError(err))),
    );
  }
}
