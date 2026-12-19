import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';

import { toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';

export type DashboardPeriodCode =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'custom';

export interface DashboardPeriodInfo {
  code: DashboardPeriodCode | string;
  label: string;
  date_from: string;
  date_to: string;
}

export interface DashboardTopProduct {
  product_id: number | string;
  reference: string;
  name: string;
  quantity: number | string;
  revenue: string;
}

export interface DashboardSalesModule {
  revenue: string;
  orders_count: number;
  average_basket: string;
  top_products: DashboardTopProduct[];
}

export interface DashboardCustomersModule {
  total_active: number;
  created_in_period: number;
}

export interface DashboardStockModule {
  products_in_rupture: number;
  products_in_alert: number;
  recent_movements_count: number;
  total_bottles: number;
}

export interface DashboardCashModule {
  total_in: string;
  total_out: string;
  balance: string;
  balance_all_time: string;
}

export interface DashboardBankingModule {
  deposits_in_period: string;
  withdrawals_in_period: string;
  balance_all_time: string;
  deposits_count: number;
  withdrawals_count: number;
}

export interface DashboardModulesData {
  sales: DashboardSalesModule | null;
  customers: DashboardCustomersModule | null;
  stock: DashboardStockModule | null;
  cash: DashboardCashModule | null;
  banking: DashboardBankingModule | null;
}

export interface DashboardSummaryResponse {
  period: DashboardPeriodInfo;
  depot_id: number | null;
  scope: 'GLOBAL' | 'DEPOT';
  modules: DashboardModulesData;
}

export interface DashboardSummaryQuery {
  period?: DashboardPeriodCode;
  date_from?: string;
  date_to?: string;
  depot?: number | null;
}

@Injectable({ providedIn: 'root' })
export class DashboardApiService {
  private readonly api = inject(ApiService);

  getSummary(query: DashboardSummaryQuery = {}): Observable<DashboardSummaryResponse> {
    const period: DashboardPeriodCode = query.period ?? 'this_month';
    const params: Record<string, string | number | boolean> = {
      period,
    };

    if (period === 'custom') {
      if (query.date_from?.trim()) {
        params['date_from'] = query.date_from.trim();
      }
      if (query.date_to?.trim()) {
        params['date_to'] = query.date_to.trim();
      }
    }

    if (query.depot !== null && query.depot !== undefined) {
      const d = typeof query.depot === 'number' ? query.depot : Number(query.depot);
      if (Number.isFinite(d) && d > 0) {
        params['depot'] = d;
      }
    }

    return this.api
      .get<DashboardSummaryResponse>('dashboard/summary/', params)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }
}
