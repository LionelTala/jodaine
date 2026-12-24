import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { ApiService } from '../services/api.service';
import { toApiError } from '../models/api-error.model';

// =========================================================================
// TYPES — MODULE AUDIT (contrat Laravel /api/v1/audit/*)
// =========================================================================

export interface AuditActorRef {
  id: number | string;
  username: string;
}

export interface AuditTargetRef {
  id: number | string;
  username: string;
}

export interface AuditContext {
  ip?: string | null;
  device?: string | null;
  browser?: string | null;
  os?: string | null;
}

export interface AuditEntry {
  id: number | string;
  action: string;
  actor: AuditActorRef | null;
  actor_label?: string | null;
  target: AuditTargetRef | null;
  target_label?: string | null;
  ip_address?: string | null;
  user_agent?: string | null;
  details?: Record<string, unknown> | null;
  context?: AuditContext | null;
  created_at: string;
}

export interface LoginAttempt {
  id: number | string;
  identifier_key?: string | null;
  ip_address?: string | null;
  created_at: string;
}

export interface AuditPaginated<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface AuditSecurityParams {
  date_from?: string;
  date_to?: string;
  action?: string;
  actor?: string;
  ip?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface AuditLoginAttemptsParams {
  date_from?: string;
  date_to?: string;
  ip?: string;
  identifier?: string;
  page?: number;
  page_size?: number;
}

export interface AuditActivityParams {
  date_from?: string;
  date_to?: string;
  action?: string;
  actor?: string;
  ip?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

// =========================================================================
// SERVICE
// =========================================================================
// Règles :
//   - Endpoints réservés SUPER_ADMIN. Le backend renvoie 403 sinon.
//   - AUCUN paramètre `depot` : le SUPER_ADMIN voit tout.
//   - Les filtres vides ne sont pas envoyés.
//   - Pagination normalisée : page >= 1, page_size borné à 100.

@Injectable({ providedIn: 'root' })
export class AuditApiService {
  private readonly api = inject(ApiService);
  private readonly basePath = 'audit/';

  private buildParams(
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

  private normalizePaging(params: { page?: number; page_size?: number }): {
    page: number;
    page_size: number;
  } {
    const page = params.page && params.page > 0 ? Math.trunc(params.page) : 1;
    const rawSize = params.page_size && params.page_size > 0 ? Math.trunc(params.page_size) : 20;
    return { page, page_size: Math.min(rawSize, 100) };
  }

  // --- SÉCURITÉ ---

  listSecurity(
    params: AuditSecurityParams = {},
  ): Observable<AuditPaginated<AuditEntry>> {
    const p = this.normalizePaging(params);
    const query = this.buildParams({
      date_from: (params.date_from ?? '').trim() || undefined,
      date_to: (params.date_to ?? '').trim() || undefined,
      action: (params.action ?? '').trim() || undefined,
      actor: (params.actor ?? '').trim() || undefined,
      ip: (params.ip ?? '').trim() || undefined,
      search: (params.search ?? '').trim() || undefined,
      page: p.page,
      page_size: p.page_size,
    });
    return this.api
      .get<AuditPaginated<AuditEntry>>(`${this.basePath}security/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- CONNEXIONS (login attempts) ---

  listLoginAttempts(
    params: AuditLoginAttemptsParams = {},
  ): Observable<AuditPaginated<LoginAttempt>> {
    const p = this.normalizePaging(params);
    const query = this.buildParams({
      date_from: (params.date_from ?? '').trim() || undefined,
      date_to: (params.date_to ?? '').trim() || undefined,
      ip: (params.ip ?? '').trim() || undefined,
      identifier: (params.identifier ?? '').trim() || undefined,
      page: p.page,
      page_size: p.page_size,
    });
    return this.api
      .get<AuditPaginated<LoginAttempt>>(`${this.basePath}login-attempts/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  // --- ACTIVITÉ ---

  listActivity(
    params: AuditActivityParams = {},
  ): Observable<AuditPaginated<AuditEntry>> {
    const p = this.normalizePaging(params);
    const query = this.buildParams({
      date_from: (params.date_from ?? '').trim() || undefined,
      date_to: (params.date_to ?? '').trim() || undefined,
      action: (params.action ?? '').trim() || undefined,
      actor: (params.actor ?? '').trim() || undefined,
      ip: (params.ip ?? '').trim() || undefined,
      search: (params.search ?? '').trim() || undefined,
      page: p.page,
      page_size: p.page_size,
    });
    return this.api
      .get<AuditPaginated<AuditEntry>>(`${this.basePath}activity/`, query)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }
}
