import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';

import { ApiService } from '../services/api.service';

export { isDepotMissing } from '../catalog/catalog.api';
import { isDepotMissing } from '../catalog/catalog.api';

export type BankTransactionDirection = 'DEPOSIT' | 'WITHDRAWAL';

export type BankOrderingField =
  | 'created_at'
  | '-created_at'
  | 'amount'
  | '-amount'
  | 'reference'
  | '-reference';

export interface BankAccount {
  id: number;
  depot_id: number;
  bank_name: string;
  account_holder: string;
  account_number: string;
  extra_info: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
export interface BankAccountHistoryEntry {
  id: number;
  created_at: string;
  actor: { id: number; username: string } | null;
  changed_fields: string[];
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface BankAccountHistoryResponse {
  results: BankAccountHistoryEntry[];
  count: number;
  page: number;
  page_size: number;
}

export interface UpdateBankAccountPayload {
  bank_name?: string;
  account_holder?: string;
  account_number?: string;
  extra_info?: string;
  is_active?: boolean;
}

export interface BankUserRef {
  id: number;
  username: string;
}

export interface BankTransaction {
  id: number;
  depot_id: number;
  reference: string;
  direction: BankTransactionDirection;
  direction_label: string;
  amount: string;
  description: string;
  external_reference: string;
  reverses: number | null;
  reversed_by: number | null;
  is_cancelled: boolean;
  is_counter_operation: boolean;
  cancel_reason: string;
  has_attachment: boolean;
  created_by: BankUserRef | null;
  created_at: string;
}

export interface BankPaginatedResponse {
  count: number;
  page: number;
  page_size: number;
  results: BankTransaction[];
}

export interface BankSummary {
  total_deposits: string;
  total_withdrawals: string;
  balance: string;
  count_deposits: number;
  count_withdrawals: number;
}

export interface CreateBankTransactionPayload {
  amount: string;
  description?: string;
  external_reference?: string;
  attachment?: File;
  date?: string;
}

export interface CancelBankTransactionPayload {
  reason: string;
  attachment?: File;
}

export interface BankTransactionsQuery {
  direction?: '' | BankTransactionDirection;
  created_by?: string | number;
  date_from?: string;
  date_to?: string;
  cancelled?: '' | 'true' | 'false';
  search?: string;
  ordering?: BankOrderingField;
  page?: number;
  page_size?: number;
}

export function formatBankDecimal(raw: string | number | null | undefined): string {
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

export function formatBankDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

@Injectable({ providedIn: 'root' })
export class BankingApiService {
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
    query: BankTransactionsQuery,
  ): Record<string, string | number | boolean> {
    const params: Record<string, string | number | boolean> = {};
    if (query.direction) params['direction'] = query.direction;
    if (query.created_by !== undefined && String(query.created_by).trim() !== '') {
      params['created_by'] = String(query.created_by).trim();
    }
    if (query.date_from) params['date_from'] = query.date_from;
    if (query.date_to) params['date_to'] = query.date_to;
    if (query.cancelled === 'true' || query.cancelled === 'false') {
      params['cancelled'] = query.cancelled;
    }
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

  private buildHttpParams(
    query: BankTransactionsQuery,
    depotId?: number | null,
  ): HttpParams {
    let httpParams = new HttpParams();
    const raw = this.withDepotParam(depotId, this.buildFilterParams(query));
    for (const [key, val] of Object.entries(raw)) {
      httpParams = httpParams.set(key, String(val));
    }
    return httpParams;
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
    return `/api/v1/${cleanRel}`;
  }

  getAccount(depotId?: number | null): Observable<BankAccount> {
    const params = this.withDepotParam(depotId);
    return this.api.get<BankAccount>('banking/account/', params);
  }

  updateAccount(
    payload: UpdateBankAccountPayload,
    depotId?: number | null,
  ): Observable<BankAccount> {
    const body = this.withDepotId(depotId, payload);
    return this.api.patch<BankAccount>('banking/account/', body);
  }
  getAccountHistory(
    depotId?: number | null,
    query: { page?: number; page_size?: number } = {},
  ): Observable<BankAccountHistoryResponse> {
    const params = this.withDepotParam(depotId);
    if (query.page !== undefined) {
      params['page'] = query.page;
    }
    if (query.page_size !== undefined) {
      params['page_size'] = query.page_size;
    }
    return this.api.get<BankAccountHistoryResponse>(
      'banking/account/history/',
      params,
    );
  }

  getSummary(
    query: BankTransactionsQuery = {},
    depotId?: number | null,
  ): Observable<BankSummary> {
    return this.api.get<BankSummary>(
      'banking/summary/',
      this.withDepotParam(depotId, this.buildFilterParams(query)),
    );
  }

  listTransactions(
    query: BankTransactionsQuery = {},
    depotId?: number | null,
  ): Observable<BankPaginatedResponse> {
    return this.api.get<BankPaginatedResponse>(
      'banking/transactions/',
      this.withDepotParam(depotId, this.buildFilterParams(query)),
    );
  }

  getTransactionById(
    id: number,
    depotId?: number | null,
  ): Observable<BankTransaction> {
    const params = this.withDepotParam(depotId);
    return this.api.get<BankTransaction>(`banking/transactions/${id}/`, params);
  }

  createDeposit(
    payload: CreateBankTransactionPayload,
    depotId?: number | null,
  ): Observable<BankTransaction> {
    const fd = new FormData();
    fd.append('amount', payload.amount);
    if (payload.description !== undefined && payload.description.trim() !== '') {
      fd.append('description', payload.description.trim());
    }
    if (
      payload.external_reference !== undefined &&
      payload.external_reference.trim() !== ''
    ) {
      fd.append('external_reference', payload.external_reference.trim());
    }
    if (payload.date && payload.date.trim() !== '') {
      fd.append('date', payload.date.trim());
    }
    const d = this.normalizeDepotId(depotId);
    if (d !== null) {
      fd.append('depot_id', String(d));
    }
    if (payload.attachment) {
      fd.append('attachment', payload.attachment, payload.attachment.name);
    }
    return this.api.post<BankTransaction>('banking/transactions/deposit/', fd);
  }

  createWithdrawal(
    payload: CreateBankTransactionPayload,
    depotId?: number | null,
  ): Observable<BankTransaction> {
    const fd = new FormData();
    fd.append('amount', payload.amount);
    if (payload.description !== undefined && payload.description.trim() !== '') {
      fd.append('description', payload.description.trim());
    }
    if (
      payload.external_reference !== undefined &&
      payload.external_reference.trim() !== ''
    ) {
      fd.append('external_reference', payload.external_reference.trim());
    }
    if (payload.date && payload.date.trim() !== '') {
      fd.append('date', payload.date.trim());
    }
    const d = this.normalizeDepotId(depotId);
    if (d !== null) {
      fd.append('depot_id', String(d));
    }
    if (payload.attachment) {
      fd.append('attachment', payload.attachment, payload.attachment.name);
    }
    return this.api.post<BankTransaction>('banking/transactions/withdrawal/', fd);
  }

  cancelTransaction(
    id: number,
    payload: CancelBankTransactionPayload,
    depotId?: number | null,
  ): Observable<BankTransaction> {
    const fd = new FormData();
    fd.append('reason', payload.reason.trim());
    const d = this.normalizeDepotId(depotId);
    if (d !== null) {
      fd.append('depot_id', String(d));
    }
    if (payload.attachment) {
      fd.append('attachment', payload.attachment, payload.attachment.name);
    }
    return this.api.post<BankTransaction>(`banking/transactions/${id}/cancel/`, fd);
  }

  getAttachmentUrl(id: number, depotId?: number | null): string {
    const base = this.resolveApiEndpoint(`banking/transactions/${id}/attachment/`);
    const d = this.normalizeDepotId(depotId);
    return d !== null ? `${base}?depot=${d}` : base;
  }

  fetchAttachmentBlob(id: number, depotId?: number | null): Observable<Blob> {
    const endpoint = this.resolveApiEndpoint(`banking/transactions/${id}/attachment/`);
    const params = this.withDepotParam(depotId);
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
                let msg =
                  status === 404
                    ? 'Aucun justificatif disponible pour cette opération.'
                    : `Erreur HTTP ${status} lors de la récupération du justificatif.`;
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
            message:
              err?.message ||
              (status === 404
                ? 'Aucun justificatif disponible pour cette opération.'
                : `Erreur HTTP ${status} lors de la récupération du justificatif.`),
            errors: {},
          }));
        }),
      );
  }

  downloadReportPdf(
    query: BankTransactionsQuery = {},
    depotId?: number | null,
  ): Observable<Blob> {
    const params = this.buildHttpParams(
      {
        direction: query.direction,
        created_by: query.created_by,
        date_from: query.date_from,
        date_to: query.date_to,
        cancelled: query.cancelled,
        search: query.search,
      },
      depotId,
    );
    const endpoint = this.resolveApiEndpoint('banking/report/pdf/');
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
            message:
              err?.message || `Erreur HTTP ${status} lors du téléchargement du PDF.`,
            errors: {},
          }));
        }),
      );
  }
}



