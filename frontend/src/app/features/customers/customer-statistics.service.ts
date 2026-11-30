import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import {
  CustomerOrdersQuery,
  CustomerOrdersResponse,
  CustomerStatisticsQuery,
  CustomerStatisticsResponse,
} from './customer-statistics.model';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

@Injectable({
  providedIn: 'root',
})
export class CustomerStatisticsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly auth = inject(AuthService);

  canViewCustomerStatistics(): boolean {
    return (
      this.auth.hasPermission('customers.view') &&
      this.auth.hasPermission('orders.view')
    );
  }

  getStatistics(
    customerId: number | string,
    query: CustomerStatisticsQuery = {},
  ): Observable<CustomerStatisticsResponse> {
    const params = this.buildDateRangeParams(query.date_from, query.date_to);
    const url = this.buildUrl(`customers/${encodeURIComponent(String(customerId))}/statistics/`);

    return this.http.get<CustomerStatisticsResponse>(url, {
      params,
      withCredentials: true,
    });
  }

  getOrders(
    customerId: number | string,
    query: CustomerOrdersQuery = {},
  ): Observable<CustomerOrdersResponse> {
    let params = this.buildDateRangeParams(query.date_from, query.date_to);

    const page = query.page && query.page > 0 ? Math.floor(query.page) : 1;
    const rawPageSize = query.page_size && query.page_size > 0 ? Math.floor(query.page_size) : 20;
    const pageSize = Math.min(100, rawPageSize);

    params = params
      .set('page', String(page))
      .set('page_size', String(pageSize));

    if (query.ordering) {
      params = params.set('ordering', query.ordering);
    }

    const url = this.buildUrl(`customers/${encodeURIComponent(String(customerId))}/orders/`);

    return this.http.get<CustomerOrdersResponse>(url, {
      params,
      withCredentials: true,
    });
  }

  private buildDateRangeParams(dateFrom?: string, dateTo?: string): HttpParams {
    let params = new HttpParams();
    const cleanFrom = dateFrom?.trim();
    const cleanTo = dateTo?.trim();

    if (cleanFrom && ISO_DATE_RE.test(cleanFrom)) {
      params = params.set('date_from', cleanFrom);
    }
    if (cleanTo && ISO_DATE_RE.test(cleanTo)) {
      params = params.set('date_to', cleanTo);
    }
    return params;
  }

  private buildUrl(relativePath: string): string {
    const base = this.baseUrl.replace(/\/+$/, '');
    const path = relativePath.replace(/^\/+/, '');
    return `${base}/${path}`;
  }
}
