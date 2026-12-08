import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { API_BASE_URL } from '../config/api-base-url.token';
import { ApiError, ApiFieldErrors, toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

export type { ApiError, ApiFieldErrors };

export type OrderLineFormat = 'PACK' | 'HALF' | 'UNIT';

export type OrderOrdering =
  | 'created_at'
  | '-created_at'
  | 'total_paid'
  | '-total_paid'
  | 'reference'
  | '-reference';

export type OrderPdfDocType = 'order' | 'invoice' | 'receipt';

export interface OrderUserRef {
  id: number;
  username: string;
}

export interface OrderCustomerRef {
  id: number;
  name: string;
}

export interface OrderProductRef {
  id: number;
  reference: string;
  name: string;
}

export interface OrderEmptyReturn {
  container_type: {
    id: number;
    name: string;
  };
  bottles_returned: number;
}

export interface OrderLine {
  id: number;
  product: OrderProductRef;
  format: OrderLineFormat;
  format_label: string;
  quantity: number;
  units_per_pack_snapshot: number;
  packaging_type_snapshot: string;
  catalogue_unit_price: string;
  applied_unit_price: string;
  unit_discount: string;
  line_catalogue_total: string;
  line_discount_total: string;
  line_total: string;
  empty_returns: OrderEmptyReturn[];
}

export interface OrderItem {
  id: number;
  reference: string;
  customer: OrderCustomerRef;
  status: 'VALIDATED' | 'CANCELLED' | string;
  payment_status: 'PAID' | 'REFUNDED' | string;
  payment_recorded_at: string;
  payment_recorded_by: OrderUserRef | null;
  total_catalogue: string;
  total_discount: string;
  total_paid: string;
  notes: string;
  created_by: OrderUserRef | null;
  created_at: string;
  lines?: OrderLine[];
  lines_count?: number;
}

export interface PaginatedOrdersResponse<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface OrderListParams {
  search?: string;
  customer?: number | null;
  date_from?: string;
  date_to?: string;
  ordering?: OrderOrdering;
  page?: number;
  page_size?: number;
}

export interface OrderCreateLinePayload {
  product: number;
  format: OrderLineFormat;
  quantity: number;
  applied_unit_price: string;
}

export interface OrderCreatePayload {
  customer: number;
  notes?: string;
  lines: OrderCreateLinePayload[];
}

export interface OrderCancelPayload {
  reason: string;
}

export interface OrderHistoryEntry {
  id: number;
  action: string;
  action_label: string;
  actor: OrderUserRef | null;
  actor_label: string;
  details: {
    order_id?: number;
    reference?: string;
    customer_id?: number;
    total_paid?: string;
    line_count?: number;
    [key: string]: unknown;
  };
  created_at: string;
}

export interface OrderHistoryParams {
  page?: number;
  page_size?: number;
}

export interface CustomerOrdersParams {
  ordering?: OrderOrdering;
  page?: number;
  page_size?: number;
}

@Injectable({ providedIn: 'root' })
export class OrdersApiService {
  private readonly api = inject(ApiService);
  private readonly apiBaseUrl = inject(API_BASE_URL);
  private readonly basePath = 'orders/';

  list(params: OrderListParams = {}): Observable<PaginatedOrdersResponse<OrderItem>> {
    const query: Record<string, string | number | boolean> = {};

    const search = (params.search ?? '').trim();
    if (search) {
      query['search'] = search;
    }

    if (typeof params.customer === 'number' && params.customer > 0) {
      query['customer'] = params.customer;
    }

    const dateFrom = (params.date_from ?? '').trim();
    if (dateFrom) {
      query['date_from'] = dateFrom;
    }

    const dateTo = (params.date_to ?? '').trim();
    if (dateTo) {
      query['date_to'] = dateTo;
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
      .get<PaginatedOrdersResponse<OrderItem>>(this.basePath, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getById(id: number): Observable<OrderItem> {
    return this.api
      .get<OrderItem>(`${this.basePath}${id}/`)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  create(payload: OrderCreatePayload): Observable<OrderItem> {
    return this.api
      .post<OrderItem>(this.basePath, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // ↓ NOUVELLE MÉTHODE ICI ↓
  cancel(id: number, payload: OrderCancelPayload): Observable<OrderItem> {
    return this.api
      .post<OrderItem>(`${this.basePath}${id}/cancel/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getHistory(
    id: number,
    params: OrderHistoryParams = {},
  ): Observable<PaginatedOrdersResponse<OrderHistoryEntry>> {
    const page = params.page && params.page > 0 ? params.page : 1;
    const rawPageSize = params.page_size && params.page_size > 0 ? params.page_size : 20;
    const pageSize = Math.min(rawPageSize, 100);

    return this.api
      .get<PaginatedOrdersResponse<OrderHistoryEntry>>(`${this.basePath}${id}/history/`, {
        page,
        page_size: pageSize,
      })
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  listByCustomer(
    customerId: number,
    params: CustomerOrdersParams = {},
  ): Observable<PaginatedOrdersResponse<OrderItem>> {
    const query: Record<string, string | number | boolean> = {
      page: params.page && params.page > 0 ? params.page : 1,
      page_size: Math.min(params.page_size && params.page_size > 0 ? params.page_size : 20, 100),
    };
    if (params.ordering) {
      query['ordering'] = params.ordering;
    }

    return this.api
      .get<PaginatedOrdersResponse<OrderItem>>(`${this.basePath}by-customer/${customerId}/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getPdfUrl(orderId: number, docType: OrderPdfDocType): string {
    const base = this.apiBaseUrl.replace(/\/+$/, '');
    return `${base}/orders/${orderId}/pdf/${docType}/`;
  }
}