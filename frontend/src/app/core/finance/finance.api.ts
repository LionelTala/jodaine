import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { ApiService } from '../services/api.service';
import { toApiError } from '../models/api-error.model';

export type FinancePeriod =
  | 'today' | 'yesterday' | 'this_week' | 'this_month'
  | 'last_month' | 'this_year' | 'custom';

export type FinanceFormat = 'PACK' | 'HALF' | 'UNIT';

export interface FinancePeriodMeta {
  code: string;
  label: string;
  date_from: string;
  date_to: string;
}

export interface FinanceByFormat {
  quantity: number | string;
  revenue: number | string;
  cost: number | string;
  profit: number | string;
  margin_percent: number | string;
  is_best?: boolean;
  recommendation?: string | null;
}

export type FinanceByFormatMap = Partial<Record<FinanceFormat, FinanceByFormat>>;

export interface FinanceByPeriodPoint {
  date: string;
  revenue: number | string;
  cost: number | string;
  profit: number | string;
}

export interface FinanceProductLine {
  product_id: number | string;
  reference?: string | null;
  name: string;
  brand?: string | null;
  quantity_sold: number | string;
  revenue: number | string;
  cost: number | string;
  profit: number | string;
  margin_percent: number | string;
}

export interface FinanceSummary {
  period: FinancePeriodMeta | string;
  total_revenue: number | string;
  total_cost: number | string;
  total_profit: number | string;
  margin_percent: number | string;
  orders_count: number;
  lines_count: number;
  by_format: FinanceByFormatMap;
  by_period?: FinanceByPeriodPoint[];
  top_products: FinanceProductLine[];
  depot_id: number | null;
  scope: 'GLOBAL' | 'DEPOT' | string;
}

export interface FinanceSummaryParams {
  period?: FinancePeriod;
  date_from?: string;
  date_to?: string;
  depot?: number | null;
}

export interface FinanceByProductParams {
  period?: FinancePeriod;
  date_from?: string;
  date_to?: string;
  depot?: number | null;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface FinancePaginated<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}
export type FinanceGranularity = 'day' | 'week' | 'month';

export interface FinanceEvolutionPoint {
  date: string;
  revenue: number | string;
  cost: number | string;
  profit: number | string;
  orders_count?: number;
}

export interface FinanceEvolutionTrend {
  profit_direction: 'up' | 'down' | 'stable' | string;
  profit_change_percent: number | string;
  best_day: { date?: string; profit?: number | string } | null;
  worst_day: { date?: string; profit?: number | string } | null;
}

export interface FinanceEvolutionResponse {
  period: { code?: string; date_from?: string; date_to?: string };
  granularity: FinanceGranularity | string;
  series: FinanceEvolutionPoint[];
  totals: {
    revenue: number | string;
    cost: number | string;
    profit: number | string;
  };
  trend: FinanceEvolutionTrend;
  depot_id?: number | null;
}

export interface FinanceEvolutionParams {
  period?: FinancePeriod;
  date_from?: string;
  date_to?: string;
  granularity?: FinanceGranularity;
  depot?: number | null;
}

@Injectable({ providedIn: 'root' })
export class FinanceApiService {
  private readonly api = inject(ApiService);
  private readonly basePath = 'finance/';

  private buildQuery(
    extra?: Record<string, string | number | boolean | undefined | null>,
  ): Record<string, string | number | boolean> {
    const params: Record<string, string | number | boolean> = {};
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (v !== undefined && v !== null && v !== '') {
          params[k] = v as string | number | boolean;
        }
      }
    }
    return params;
  }

  private periodQuery(
    params: { period?: FinancePeriod; date_from?: string; date_to?: string },
  ): Record<string, string | undefined> {
    const p = params.period ?? 'today';
    if (p === 'custom') {
      return {
        date_from: (params.date_from ?? '').trim() || undefined,
        date_to: (params.date_to ?? '').trim() || undefined,
      };
    }
    return { period: p };
  }

  getSummary(params: FinanceSummaryParams = {}): Observable<FinanceSummary> {
    const query = this.buildQuery({
      ...this.periodQuery(params),
      depot: params.depot ?? undefined,
    });
    return this.api
      .get<FinanceSummary>(`${this.basePath}summary/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getByProduct(
    params: FinanceByProductParams = {},
  ): Observable<FinancePaginated<FinanceProductLine>> {
    const page = params.page && params.page > 0 ? Math.trunc(params.page) : 1;
    const rawSize = params.page_size && params.page_size > 0 ? Math.trunc(params.page_size) : 20;
    const page_size = Math.min(rawSize, 100);

    const query = this.buildQuery({
      ...this.periodQuery(params),
      depot: params.depot ?? undefined,
      search: (params.search ?? '').trim() || undefined,
      page,
      page_size,
    });
    return this.api
      .get<FinancePaginated<FinanceProductLine>>(`${this.basePath}by-product/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getEvolution(
    params: FinanceEvolutionParams = {},
  ): Observable<FinanceEvolutionResponse> {
    const query = this.buildQuery({
      ...this.periodQuery(params),
      granularity: params.granularity ?? 'day',
      depot: params.depot ?? undefined,
    });
    return this.api
      .get<FinanceEvolutionResponse>(`${this.basePath}evolution/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }
}