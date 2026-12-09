import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';

import { ApiService } from '../services/api.service';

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
  bank_name: string;
  account_holder: string;
  account_number: string;
  extra_info: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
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
  attachment: File;
  date?: string;
}

export interface CancelBankTransactionPayload {
  reason: string;
  attachment: File;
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

  private buildHttpParams(query: BankTransactionsQuery): HttpParams {
    let httpParams = new HttpParams();
    const raw = this.buildFilterParams(query);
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

  getAccount(): Observable<BankAccount> {
    return this.api.get<BankAccount>('banking/account/');
  }

  updateAccount(payload: UpdateBankAccountPayload): Observable<BankAccount> {
    return this.api.patch<BankAccount>('banking/account/', payload);
  }

    // Remplacer l'ancien getSummary par celui-ci :
  getSummary(query: BankTransactionsQuery = {}): Observable<BankSummary> {
    return this.api.get<BankSummary>(
      'banking/summary/',
      this.buildFilterParams(query)
    );
  }

  listTransactions(
    query: BankTransactionsQuery = {},
  ): Observable<BankPaginatedResponse> {
    return this.api.get<BankPaginatedResponse>(
      'banking/transactions/',
      this.buildFilterParams(query),
    );
  }

  getTransactionById(id: number): Observable<BankTransaction> {
    return this.api.get<BankTransaction>(`banking/transactions/${id}/`);
  }

  createDeposit(payload: CreateBankTransactionPayload): Observable<BankTransaction> {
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
    fd.append('attachment', payload.attachment, payload.attachment.name);
    return this.api.post<BankTransaction>('banking/transactions/deposit/', fd);
  }

  createWithdrawal(
    payload: CreateBankTransactionPayload,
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
    fd.append('attachment', payload.attachment, payload.attachment.name);
    return this.api.post<BankTransaction>('banking/transactions/withdrawal/', fd);
  }

  cancelTransaction(
    id: number,
    payload: CancelBankTransactionPayload,
  ): Observable<BankTransaction> {
    const fd = new FormData();
    fd.append('reason', payload.reason.trim());
    fd.append('attachment', payload.attachment, payload.attachment.name);
    return this.api.post<BankTransaction>(`banking/transactions/${id}/cancel/`, fd);
  }

  getAttachmentUrl(id: number): string {
    return this.resolveApiEndpoint(`banking/transactions/${id}/attachment/`);
  }

  fetchAttachmentBlob(id: number): Observable<Blob> {
    const endpoint = this.resolveApiEndpoint(`banking/transactions/${id}/attachment/`);
    return this.http
      .get(endpoint, {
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

  downloadReportPdf(query: BankTransactionsQuery = {}): Observable<Blob> {
    const params = this.buildHttpParams({
      direction: query.direction,
      created_by: query.created_by,
      date_from: query.date_from,
      date_to: query.date_to,
      cancelled: query.cancelled,
      search: query.search,
    });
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