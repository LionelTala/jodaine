import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { AuthService } from '../auth/auth.service';
import { isDepotMissing } from '../catalog/catalog.api';
import { API_BASE_URL } from '../config/api-base-url.token';
import { ApiError, ApiFieldErrors, toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

export type { ApiError, ApiFieldErrors };
export { isDepotMissing };

export type OrderLineFormat = 'PACK' | 'HALF' | 'UNIT';

export type OrderOrdering =
  | 'created_at'
  | '-created_at'
  | 'total_paid'
  | '-total_paid'
  | 'reference'
  | '-reference';

export type OrderStatus = 'VALIDATED' | 'CANCELLED';

export type OrderPaymentStatus = 'PAID' | 'PARTIAL' | 'UNPAID' | 'REFUNDED';

export type OrderPdfDocType = 'order' | 'invoice' | 'receipt';

export interface OrderUserRef {
  id: number;
  username: string;
}

export interface OrderCustomerRef {
  id: number;
  name: string;
  phone?: string | null;
}

export interface OrderProductRef {
  id: number;
  reference: string;
  name: string;
}

export interface OrderEmptyReturn {
  brand: { id: number; name: string };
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
  depot_id: number | string | null;
  reference: string;
  customer: OrderCustomerRef;
  status: OrderStatus | string;
  payment_status: OrderPaymentStatus | string;
  payment_recorded_at: string;
  payment_recorded_by: OrderUserRef | null;
  total_catalogue: string;
  total_discount: string;
  total_paid: string;
  total_paid_amount: string;
  balance_due: string;
  notes: string;
  created_by: OrderUserRef | null;
  created_at: string;
  lines?: OrderLine[];
  lines_count?: number;
}

export interface Payment {
  id: number;
  amount: string;
  method: string | null;
  note: string | null;
  created_by: OrderUserRef | null;
  created_at: string;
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
  status?: OrderStatus | '';
  payment_status?: OrderPaymentStatus | '';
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
  paid_full?: boolean;
  initial_payment?: number;
  payment_method?: string;
  payment_note?: string;
  depot_id?: number;
}

export interface OrderCancelPayload {
  reason: string;
}

export interface OrderPaymentCreatePayload {
  amount: number;
  method?: string;
  note?: string;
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
  date_from?: string;
  date_to?: string;
  ordering?: OrderOrdering;
  page?: number;
  page_size?: number;
}

// ============================================================
// NOUVEAU FLUX VENTES — DASHBOARD, PAID, DEBTS
// ============================================================

export interface DashboardPeriod {
  date_from: string;
  date_to: string;
}

export interface DashboardTopProduct {
  id?: number | string;
  product_id?: number | string;
  reference?: string;
  name?: string;
  total_quantity?: number;
  total_sold?: number;
  total_amount?: number | string;
  total_revenue?: number | string;
  [key: string]: unknown;
}

export interface DashboardCustomerStatus {
  id: number;
  name: string;
  phone?: string | null;
  total_due: string | number;
  total_paid: string | number;
  balance: string | number;
  status: 'DEBTOR' | 'CLEAR' | string;
}

export interface DashboardResponse {
  period: DashboardPeriod;
  orders_count: number;
  orders_paid_count: number;
  orders_paid_total: string | number;
  orders_debt_count: number;
  orders_debt_total: string | number;
  orders_debt_remaining: string | number;
  customers_count: number;
  customers_with_debt_count: number;
  top_products: DashboardTopProduct[];
  customers_status: DashboardCustomerStatus[];
}

export interface OrdersDashboardParams {
  date_from?: string;
  date_to?: string;
}

export interface OrdersPaidParams {
  search?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

export interface OrdersDebtsParams {
  search?: string;
  customer?: number | null;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

/**
 * Service commandes — multi-depot + nouveau flux ventes.
 */
@Injectable({ providedIn: 'root' })
export class OrdersApiService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly apiBaseUrl = inject(API_BASE_URL);
  private readonly basePath = 'orders/';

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
    if (d !== null) query['depot'] = d;
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (v !== undefined && v !== null && v !== '') query[k] = v;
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

  // --- LISTE (legacy) ---

  list(
    params: OrderListParams = {},
    depotId?: number | null,
  ): Observable<PaginatedOrdersResponse<OrderItem>> {
    const extra: Record<string, string | number | boolean> = {};

    const search = (params.search ?? '').trim();
    if (search) extra['search'] = search;

    if (typeof params.customer === 'number' && params.customer > 0) {
      extra['customer'] = params.customer;
    }

    const dateFrom = (params.date_from ?? '').trim();
    if (dateFrom) extra['date_from'] = dateFrom;

    const dateTo = (params.date_to ?? '').trim();
    if (dateTo) extra['date_to'] = dateTo;

    if (params.status) extra['status'] = params.status;
    if (params.payment_status) extra['payment_status'] = params.payment_status;

    if (params.ordering) extra['ordering'] = params.ordering;

    const page = params.page && params.page > 0 ? params.page : 1;
    extra['page'] = page;
    const rawPageSize = params.page_size && params.page_size > 0 ? params.page_size : 20;
    extra['page_size'] = Math.min(rawPageSize, 100);

    const query = this.withDepotParam(depotId, extra);

    return this.api
      .get<PaginatedOrdersResponse<OrderItem>>(this.basePath, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- DASHBOARD (nouveau) ---

  getDashboard(
    params: OrdersDashboardParams = {},
    depotId?: number | null,
  ): Observable<DashboardResponse> {
    const extra: Record<string, string | number | boolean> = {};
    const df = (params.date_from ?? '').trim();
    if (df) extra['date_from'] = df;
    const dt = (params.date_to ?? '').trim();
    if (dt) extra['date_to'] = dt;

    const query = this.withDepotParam(depotId, extra);

    return this.api
      .get<DashboardResponse>(`${this.basePath}dashboard/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- LISTE PAID (nouveau) ---

  listPaid(
    params: OrdersPaidParams = {},
    depotId?: number | null,
  ): Observable<PaginatedOrdersResponse<OrderItem>> {
    const extra: Record<string, string | number | boolean> = {};

    const search = (params.search ?? '').trim();
    if (search) extra['search'] = search;

    const df = (params.date_from ?? '').trim();
    if (df) extra['date_from'] = df;
    const dt = (params.date_to ?? '').trim();
    if (dt) extra['date_to'] = dt;

    const page = params.page && params.page > 0 ? params.page : 1;
    extra['page'] = page;
    const rawPageSize = params.page_size && params.page_size > 0 ? params.page_size : 20;
    extra['page_size'] = Math.min(rawPageSize, 100);

    const query = this.withDepotParam(depotId, extra);

    return this.api
      .get<PaginatedOrdersResponse<OrderItem>>(`${this.basePath}paid/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- LISTE DEBTS (nouveau) ---

  listDebts(
    params: OrdersDebtsParams = {},
    depotId?: number | null,
  ): Observable<PaginatedOrdersResponse<OrderItem>> {
    const extra: Record<string, string | number | boolean> = {};

    const search = (params.search ?? '').trim();
    if (search) extra['search'] = search;

    if (typeof params.customer === 'number' && params.customer > 0) {
      extra['customer'] = params.customer;
    }

    const df = (params.date_from ?? '').trim();
    if (df) extra['date_from'] = df;
    const dt = (params.date_to ?? '').trim();
    if (dt) extra['date_to'] = dt;

    const page = params.page && params.page > 0 ? params.page : 1;
    extra['page'] = page;
    const rawPageSize = params.page_size && params.page_size > 0 ? params.page_size : 20;
    extra['page_size'] = Math.min(rawPageSize, 100);

    const query = this.withDepotParam(depotId, extra);

    return this.api
      .get<PaginatedOrdersResponse<OrderItem>>(`${this.basePath}debts/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- DETAIL ---

  getById(id: number, depotId?: number | null): Observable<OrderItem> {
    const query = this.withDepotParam(depotId);
    return this.api
      .get<OrderItem>(`${this.basePath}${id}/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- CREATION ---

  create(payload: OrderCreatePayload, depotId?: number | null): Observable<OrderItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api
      .post<OrderItem>(this.basePath, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- ANNULATION ---

  cancel(id: number, payload: OrderCancelPayload): Observable<OrderItem> {
    return this.api
      .post<OrderItem>(`${this.basePath}${id}/cancel/`, payload)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- HISTORIQUE ---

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

  // --- PAR CLIENT ---

  listByCustomer(
    customerId: number,
    params: CustomerOrdersParams = {},
    depotId?: number | null,
  ): Observable<PaginatedOrdersResponse<OrderItem>> {
    const extra: Record<string, string | number | boolean> = {
      page: params.page && params.page > 0 ? params.page : 1,
      page_size: Math.min(params.page_size && params.page_size > 0 ? params.page_size : 20, 100),
    };

    const df = (params.date_from ?? '').trim();
    if (df) extra['date_from'] = df;
    const dt = (params.date_to ?? '').trim();
    if (dt) extra['date_to'] = dt;
    if (params.ordering) extra['ordering'] = params.ordering;

    const query = this.withDepotParam(depotId, extra);

    return this.api
      .get<PaginatedOrdersResponse<OrderItem>>(
        `${this.basePath}by-customer/${customerId}/`,
        query,
      )
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- PAIEMENTS ---

  listPayments(id: number, depotId?: number | null): Observable<Payment[]> {
    const query = this.withDepotParam(depotId);
    return this.api
      .get<Payment[]>(`${this.basePath}${id}/payments/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  createPayment(
    id: number,
    payload: OrderPaymentCreatePayload,
    depotId?: number | null,
  ): Observable<OrderItem> {
    const body = this.withDepotId(depotId, payload);
    return this.api
      .post<OrderItem>(`${this.basePath}${id}/payments/`, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- PDF ---

  getPdfUrl(orderId: number, docType: OrderPdfDocType): string {
    const base = this.apiBaseUrl.replace(/\/+$/, '');
    return `${base}/orders/${orderId}/pdf/${docType}/`;
  }
}