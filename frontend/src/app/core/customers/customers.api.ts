import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { AuthService } from '../auth/auth.service';
import { isDepotMissing } from '../catalog/catalog.api';
import { ApiError, ApiFieldErrors, toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

export type { ApiError, ApiFieldErrors };
export { isDepotMissing };

export type CustomerType =
  | 'BAR'
  | 'RESTAURANT'
  | 'BOUTIQUE'
  | 'HOTEL'
  | 'PARTICULIER'
  | 'AUTRE';

export type CustomerOrdering =
  | 'name'
  | '-name'
  | 'city'
  | '-city'
  | 'created_at'
  | '-created_at'
  | 'updated_at'
  | '-updated_at';

export interface CustomerActor {
  id: number;
  username: string;
}

export interface CustomerItem {
  id: number;
  depot_id: number | string;
  name: string;
  customer_type: CustomerType;
  customer_type_label: string;
  contact_name: string;
  phone: string;
  phone_secondary: string;
  city: string;
  district: string;
  address: string;
  notes: string;
  is_active: boolean;
  credit_limit: number | null;
  created_by: CustomerActor | null;
  created_at: string;
  updated_at: string;
}

export interface PaginatedResponse<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface CustomerListParams {
  search?: string;
  customer_type?: CustomerType | '';
  city?: string;
  is_active?: '' | 'true' | 'false';
  ordering?: CustomerOrdering;
  page?: number;
  page_size?: number;
}

export interface CustomerCreatePayload {
  name: string;
  customer_type?: CustomerType;
  contact_name?: string;
  phone: string;
  phone_secondary?: string;
  city: string;
  district?: string;
  address?: string;
  notes?: string;
  credit_limit?: number | null;
  depot_id?: number;
}

export interface CustomerPatchPayload {
  name?: string;
  customer_type?: CustomerType;
  contact_name?: string;
  phone?: string;
  phone_secondary?: string;
  city?: string;
  district?: string;
  address?: string;
  notes?: string;
  is_active?: boolean;
  credit_limit?: number | null;
}

export interface CustomerBalance {
  customer_id: number;
  total_due: string | number;
  total_paid: string | number;
  balance: string | number;
  credit_limit: string | number | null;
}

export type CustomerHistoryAction =
  | 'customer_created'
  | 'customer_updated'
  | 'customer_activated'
  | 'customer_deactivated';

export interface CustomerHistoryEntry {
  id: number;
  action: CustomerHistoryAction | string;
  action_label: string;
  actor: CustomerActor | null;
  actor_label: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface CustomerHistoryParams {
  page?: number;
  page_size?: number;
}

/**
 * Service clients — multi-depot.
 *
 * Convention :
 *  - `depotId?: number | null` en DERNIER argument des methodes (optionnel).
 *    -> Les appels existants `customersApi.list(query)` / `create(payload)` compilent inchange.
 *    -> Au Lot C2/C3/C4, les composants passeront `this.depotId()`.
 *  - Si `depotId` defini : ?depot=<id> sur GET, depot_id dans le body POST (ADMIN uniquement).
 *  - Si `depotId` null/undefined (EMPLOYEE ou ADMIN sans ?depot=) : rien n'est ajoute.
 *  - PATCH : n'injecte JAMAIS depot_id (contrat : le client ne change pas de depot).
 */
@Injectable({ providedIn: 'root' })
export class CustomersApiService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly basePath = 'customers/';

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
    const query: Record<string, string | number | boolean> = {};
    const d = this.normalizeDepotId(depotId);
    if (d !== null) {
      query['depot'] = d;
    }
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (v !== undefined && v !== null && v !== '') {
          query[k] = v;
        }
      }
    }
    return query;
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

  list(
    params: CustomerListParams = {},
    depotId?: number | null,
  ): Observable<PaginatedResponse<CustomerItem>> {
    const extra: Record<string, string | number | boolean> = {};

    const search = (params.search ?? '').trim();
    if (search) extra['search'] = search;

    if (params.customer_type) extra['customer_type'] = params.customer_type;

    const city = (params.city ?? '').trim();
    if (city) extra['city'] = city;

    if (params.is_active === 'true' || params.is_active === 'false') {
      extra['is_active'] = params.is_active;
    }

    if (params.ordering) extra['ordering'] = params.ordering;

    const page = params.page && params.page > 0 ? params.page : 1;
    extra['page'] = page;

    const rawPageSize = params.page_size && params.page_size > 0 ? params.page_size : 20;
    const pageSize = Math.min(rawPageSize, 100);
    extra['page_size'] = pageSize;

    const query = this.withDepotParam(depotId, extra);

    return this.api
      .get<PaginatedResponse<CustomerItem>>(this.basePath, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getById(
    id: number,
    depotId?: number | null,
  ): Observable<CustomerItem> {
    const query = this.withDepotParam(depotId);
    return this.api
      .get<CustomerItem>(`${this.basePath}${id}/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getBalance(
    id: number,
    depotId?: number | null,
  ): Observable<CustomerBalance> {
    const query = this.withDepotParam(depotId);
    return this.api
      .get<CustomerBalance>(`${this.basePath}${id}/balance/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  create(
    payload: CustomerCreatePayload,
    depotId?: number | null,
  ): Observable<CustomerItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api
      .post<CustomerItem>(this.basePath, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  patch(
    id: number,
    payload: CustomerPatchPayload,
  ): Observable<CustomerItem> {
    // PATCH : le client ne change pas de depot -> jamais de depot_id dans le body.
    return this.api
      .patch<CustomerItem>(`${this.basePath}${id}/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getHistory(
    id: number,
    params: CustomerHistoryParams = {},
    depotId?: number | null,
  ): Observable<PaginatedResponse<CustomerHistoryEntry>> {
    const page = params.page && params.page > 0 ? params.page : 1;
    const rawPageSize = params.page_size && params.page_size > 0 ? params.page_size : 20;
    const pageSize = Math.min(rawPageSize, 100);

    const query = this.withDepotParam(depotId, {
      page,
      page_size: pageSize,
    });

    return this.api
      .get<PaginatedResponse<CustomerHistoryEntry>>(
        `${this.basePath}${id}/history/`,
        query,
      )
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }
}
