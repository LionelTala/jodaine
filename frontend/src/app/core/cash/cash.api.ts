import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';

import { ApiService } from '../services/api.service';

export { isDepotMissing } from '../catalog/catalog.api';
import { isDepotMissing } from '../catalog/catalog.api';

export type CashDirection = 'IN' | 'OUT';

export type CashPaymentMethod =
  | 'CASH'
  | 'MTN_MOMO'
  | 'ORANGE_MONEY'
  | 'TRANSFER'
  | 'OTHER';

export type CashExpenseCategory =
  | 'TRANSPORT'
  | 'ELECTRICITE_EAU'
  | 'ENTRETIEN'
  | 'PERSONNEL'
  | 'FOURNITURES'
  | 'FRAIS_DIVERS'
  | 'AUTRES_DEPENSES';

export type CashOrigin = 'ORDER' | 'MANUAL';

export type CashOrderingField =
  | 'created_at'
  | '-created_at'
  | 'amount'
  | '-amount'
  | 'reference'
  | '-reference';

export interface CashUserRef {
  id: number;
  username: string;
}

export interface CashOrderRef {
  id: number;
  reference: string;
}

export interface CashMovement {
  id: number;
  reference: string;
  direction: CashDirection;
  direction_label: string;
  amount: string;
  payment_method: CashPaymentMethod;
  payment_method_label: string;
  expense_category: CashExpenseCategory | null;
  expense_category_label: string | null;
  description: string;
  origin: CashOrigin;
  origin_label: string;
  order: CashOrderRef | null;
  reverses: number | null;
  reversed_by: number | null;
  is_cancelled: boolean;
  is_counter_operation: boolean;
  cancel_reason: string;
  has_attachment: boolean;
  created_by: CashUserRef | null;
  created_at: string;
}

export interface CashPaginatedResponse {
  count: number;
  page: number;
  page_size: number;
  results: CashMovement[];
}

export interface CashSummary {
  total_in: string;
  total_out: string;
  balance: string;
  count_in: number;
  count_out: number;
}

export interface CreateCashInPayload {
  amount: string;
  description?: string;
  date?: string;
  attachment?: File | null;
}

export interface CreateCashOutPayload {
  amount: string;
  expense_category: CashExpenseCategory;
  description?: string;
  date?: string;
  attachment?: File | null;
}

export interface CancelCashMovementPayload {
  reason: string;
}

export interface CashMovementsQuery {
  direction?: '' | CashDirection;
  payment_method?: '' | CashPaymentMethod;
  expense_category?: '' | CashExpenseCategory;
  origin?: '' | CashOrigin;
  created_by?: string | number;
  date_from?: string;
  date_to?: string;
  search?: string;
  ordering?: CashOrderingField;
  page?: number;
  page_size?: number;
}

export const CASH_PAYMENT_METHOD_OPTIONS: ReadonlyArray<{
  value: CashPaymentMethod;
  label: string;
}> = [
  { value: 'CASH', label: 'Espèces' },
  { value: 'MTN_MOMO', label: 'MTN MoMo' },
  { value: 'ORANGE_MONEY', label: 'Orange Money' },
  { value: 'TRANSFER', label: 'Virement / Transfert' },
  { value: 'OTHER', label: 'Autre moyen' },
];

export const CASH_EXPENSE_CATEGORY_OPTIONS: ReadonlyArray<{
  value: CashExpenseCategory;
  label: string;
}> = [
  { value: 'TRANSPORT', label: 'Transport' },
  { value: 'ELECTRICITE_EAU', label: 'Électricité et eau' },
  { value: 'ENTRETIEN', label: 'Entretien' },
  { value: 'PERSONNEL', label: 'Personnel' },
  { value: 'FOURNITURES', label: 'Fournitures' },
  { value: 'FRAIS_DIVERS', label: 'Frais divers' },
  { value: 'AUTRES_DEPENSES', label: 'Autres dépenses' },
];

export function formatCashDecimal(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || String(raw).trim() === '') return '0';
  const normalized = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) return String(raw);
  const negative = normalized.startsWith('-');
  const unsigned = normalized.replace(/^[+-]/, '');
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.');
  const digits = intPartRaw.replace(/^0+(?=\d)/, '') || '0';
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fracClean = fracPartRaw.replace(/0+$/, '');
  const prefix = negative ? '-' : '';
  return fracClean ? `${prefix}${grouped},${fracClean}` : `${prefix}${grouped}`;
}

export function formatCashDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

@Injectable({ providedIn: 'root' })
export class CashApiService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  private normalizeDepotId(depotId: number | null | undefined): number | null {
    if (depotId === null || depotId === undefined) return null;
    const n = typeof depotId === 'number' ? depotId : Number(depotId);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  private withDepotParam(
    depotId: number | null | undefined,
    extra: Record<string, string | number | boolean> = {},
  ): Record<string, string | number | boolean> {
    const params: Record<string, string | number | boolean> = { ...extra };
    const d = this.normalizeDepotId(depotId);
    if (d !== null) {
      params['depot'] = d;
    }
    return params;
  }

  private withDepotId<T extends object>(
    depotId: number | null | undefined,
    body: T,
  ): T & { depot_id?: number } {
    const d = this.normalizeDepotId(depotId);
    if (d === null) return body;
    return { ...body, depot_id: d };
  }

  private buildFilterParams(
    query: CashMovementsQuery,
  ): Record<string, string | number | boolean> {
    const params: Record<string, string | number | boolean> = {};
    if (query.direction) params['direction'] = query.direction;
    if (query.payment_method) params['payment_method'] = query.payment_method;
    if (query.expense_category) params['expense_category'] = query.expense_category;
    if (query.origin) params['origin'] = query.origin;
    if (query.created_by !== undefined && String(query.created_by).trim() !== '') {
      params['created_by'] = String(query.created_by).trim();
    }
    if (query.date_from) params['date_from'] = query.date_from;
    if (query.date_to) params['date_to'] = query.date_to;
    if (query.search && query.search.trim()) {
      params['search'] = query.search.trim();
    }
    if (query.ordering) params['ordering'] = query.ordering;
    if (query.page !== undefined) params['page'] = query.page;
    if (query.page_size !== undefined) {
      params['page_size'] = Math.min(100, Math.max(1, query.page_size));
    }
    return params;
  }

  private buildHttpParams(query: CashMovementsQuery, depotId?: number | null): HttpParams {
    let httpParams = new HttpParams();
    const raw = this.withDepotParam(depotId, this.buildFilterParams(query));
    for (const [key, val] of Object.entries(raw)) {
      httpParams = httpParams.set(key, String(val));
    }
    return httpParams;
  }

  getSummary(
    query: CashMovementsQuery = {},
    depotId?: number | null,
  ): Observable<CashSummary> {
    return this.api.get<CashSummary>(
      'cash/summary/',
      this.withDepotParam(depotId, this.buildFilterParams(query)),
    );
  }

  listMovements(
    query: CashMovementsQuery = {},
    depotId?: number | null,
  ): Observable<CashPaginatedResponse> {
    return this.api.get<CashPaginatedResponse>(
      'cash/movements/',
      this.withDepotParam(depotId, this.buildFilterParams(query)),
    );
  }

  getMovementById(id: number, depotId?: number | null): Observable<CashMovement> {
    const params = this.withDepotParam(depotId);
    return this.api.get<CashMovement>(`cash/movements/${id}/`, params);
  }

  cancelMovement(
    id: number,
    payload: CancelCashMovementPayload,
    depotId?: number | null,
  ): Observable<CashMovement> {
    const body = this.withDepotId(depotId, { reason: payload.reason.trim() });
    return this.api.post<CashMovement>(`cash/movements/${id}/cancel/`, body);
  }

  createCashIn(
    payload: CreateCashInPayload,
    depotId?: number | null,
  ): Observable<CashMovement> {
    if (payload.attachment) {
      const fd = new FormData();
      fd.append('amount', payload.amount);
      if (payload.description !== undefined && payload.description.trim() !== '') {
        fd.append('description', payload.description.trim());
      }
      if (payload.date) {
        fd.append('date', payload.date);
      }
      const d = this.normalizeDepotId(depotId);
      if (d !== null) {
        fd.append('depot_id', String(d));
      }
      fd.append('attachment', payload.attachment, payload.attachment.name);
      return this.api.post<CashMovement>('cash/movements/in/', fd);
    }

    const baseBody: Record<string, string> = {
      amount: payload.amount,
    };
    if (payload.description !== undefined && payload.description.trim() !== '') {
      baseBody['description'] = payload.description.trim();
    }
    if (payload.date) {
      baseBody['date'] = payload.date;
    }
    const d = this.normalizeDepotId(depotId);
    if (d !== null) {
      baseBody['depot_id'] = String(d);
    }
    return this.api.post<CashMovement>('cash/movements/in/', baseBody);
  }

  createCashOut(
    payload: CreateCashOutPayload,
    depotId?: number | null,
  ): Observable<CashMovement> {
    if (payload.attachment) {
      const fd = new FormData();
      fd.append('amount', payload.amount);
      fd.append('expense_category', payload.expense_category);
      if (payload.description !== undefined && payload.description.trim() !== '') {
        fd.append('description', payload.description.trim());
      }
      if (payload.date) {
        fd.append('date', payload.date);
      }
      const d = this.normalizeDepotId(depotId);
      if (d !== null) {
        fd.append('depot_id', String(d));
      }
      fd.append('attachment', payload.attachment, payload.attachment.name);
      return this.api.post<CashMovement>('cash/movements/out/', fd);
    }

    const baseBody: Record<string, string> = {
      amount: payload.amount,
      expense_category: payload.expense_category,
    };
    if (payload.description !== undefined && payload.description.trim() !== '') {
      baseBody['description'] = payload.description.trim();
    }
    if (payload.date) {
      baseBody['date'] = payload.date;
    }
    const d = this.normalizeDepotId(depotId);
    if (d !== null) {
      baseBody['depot_id'] = String(d);
    }
    return this.api.post<CashMovement>('cash/movements/out/', baseBody);
  }

  private resolveApiEndpoint(relativePath: string): string {
    const cleanRel = relativePath.replace(/^\/+/, '');
    const svc = this.api as unknown as {
      baseUrl?: string;
      apiUrl?: string;
      rootUrl?: string;
    };
    const rawBase = (svc.baseUrl ?? svc.apiUrl ?? svc.rootUrl ?? '').trim();
    if (rawBase) {
      const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
      return `${normalizedBase}${cleanRel}`;
    }
    return `http://localhost:8000/api/v1/${cleanRel}`;
  }

  getAttachmentUrl(id: number, depotId?: number | null): string {
    const base = this.resolveApiEndpoint(`cash/movements/${id}/attachment/`);
    const d = this.normalizeDepotId(depotId);
    return d !== null ? `${base}?depot=${d}` : base;
  }

  downloadReportPdf(
    query: CashMovementsQuery = {},
    depotId?: number | null,
  ): Observable<Blob> {
    const params = this.buildHttpParams(
      {
        direction: query.direction,
        payment_method: query.payment_method,
        expense_category: query.expense_category,
        origin: query.origin,
        created_by: query.created_by,
        date_from: query.date_from,
        date_to: query.date_to,
        search: query.search,
      },
      depotId,
    );
    const endpoint = this.resolveApiEndpoint('cash/report/pdf/');
    return this.http
      .get(endpoint, {
        params,
        responseType: 'blob',
        withCredentials: true,
      })
      .pipe(
        catchError((err) => {
          const status = err?.status ?? 0;
          if (err?.error instanceof Blob) {
            return from(err.error.text()).pipe(
              switchMap((txt: unknown) => {
                const rawText = typeof txt === 'string' ? txt : String(txt ?? '');
                let msg = `Erreur HTTP ${status} lors du téléchargement du PDF.`;
                try {
                  const parsed = JSON.parse(rawText) as {
                    detail?: string;
                    message?: string;
                  };
                  msg = parsed?.detail || parsed?.message || msg;
                } catch {
                  if (rawText.trim()) msg = rawText.trim().slice(0, 200);
                }
                return throwError(() => ({ status, message: msg, errors: {} }));
              }),
            );
          }
          return throwError(() => ({
            status,
            message: err?.message || `Erreur HTTP ${status} lors du téléchargement du PDF.`,
            errors: {},
          }));
        }),
      );
  }
}
