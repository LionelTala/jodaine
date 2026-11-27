import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { ApiError, ApiFieldErrors, toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

export type { ApiError, ApiFieldErrors };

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

@Injectable({ providedIn: 'root' })
export class CustomersApiService {
  private readonly api = inject(ApiService);
  private readonly basePath = 'customers/';

  list(params: CustomerListParams = {}): Observable<PaginatedResponse<CustomerItem>> {
    const query: Record<string, string | number | boolean> = {};

    const search = (params.search ?? '').trim();
    if (search) {
      query['search'] = search;
    }

    if (params.customer_type) {
      query['customer_type'] = params.customer_type;
    }

    const city = (params.city ?? '').trim();
    if (city) {
      query['city'] = city;
    }

    if (params.is_active === 'true' || params.is_active === 'false') {
      query['is_active'] = params.is_active;
    }

    if (params.ordering) {
      query['ordering'] = params.ordering;
    }

    const page = params.page && params.page > 0 ? params.page : 1;
    query['page'] = page;

    const rawPageSize = params.page_size && params.page_size > 0 ? params.page_size : 20;
    const pageSize = Math.min(rawPageSize, 100);
    query['page_size'] = pageSize;

    return this.api
      .get<PaginatedResponse<CustomerItem>>(this.basePath, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getById(id: number): Observable<CustomerItem> {
    return this.api
      .get<CustomerItem>(`${this.basePath}${id}/`)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  create(payload: CustomerCreatePayload): Observable<CustomerItem> {
    return this.api
      .post<CustomerItem>(this.basePath, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  patch(id: number, payload: CustomerPatchPayload): Observable<CustomerItem> {
    return this.api
      .patch<CustomerItem>(`${this.basePath}${id}/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getHistory(
    id: number,
    params: CustomerHistoryParams = {},
  ): Observable<PaginatedResponse<CustomerHistoryEntry>> {
    const page = params.page && params.page > 0 ? params.page : 1;
    const rawPageSize = params.page_size && params.page_size > 0 ? params.page_size : 20;
    const pageSize = Math.min(rawPageSize, 100);

    return this.api
      .get<PaginatedResponse<CustomerHistoryEntry>>(`${this.basePath}${id}/history/`, {
        page,
        page_size: pageSize,
      })
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }
}