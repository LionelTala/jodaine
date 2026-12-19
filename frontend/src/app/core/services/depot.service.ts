import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, tap, throwError } from 'rxjs';

import { ApiError, toApiError } from '../models/api-error.model';
import {
  CreateDepotPayload,
  Depot,
  DepotListQuery,
  PaginatedResponse,
  UpdateDepotPayload,
} from '../models/depot.model';
import { ApiService } from './api.service';

export interface DepotOperationError extends ApiError {
  isConflict: boolean;
  isCodeDuplicate: boolean;
}

/**
 * Service CRUD admin des dépôts.
 *
 * ⚠️ Ce service ne porte AUCUN concept de "dépôt actif" :
 *   - pas de signal activeDepotId
 *   - pas de localStorage
 *   - pas de sélecteur global
 * Le filtre par dépôt est porté par l'URL (?depot=ID) de chaque écran.
 */
@Injectable({ providedIn: 'root' })
export class DepotService {
  private readonly api = inject(ApiService);

  list(query: DepotListQuery = {}): Observable<PaginatedResponse<Depot>> {
    const params: Record<string, string | number | boolean> = {
      page: query.page && query.page > 0 ? query.page : 1,
      page_size: query.page_size && query.page_size > 0 ? Math.min(query.page_size, 100) : 20,
    };
    const search = (query.search ?? '').trim();
    if (search) {
      params['search'] = search;
    }

    return this.api
      .get<PaginatedResponse<Depot>>('depots/', params)
      .pipe(catchError((err: unknown) => throwError(() => this.normalizeDepotError(err))));
  }

  get(id: number): Observable<Depot> {
    return this.api
      .get<Depot>(`depots/${id}/`)
      .pipe(catchError((err: unknown) => throwError(() => this.normalizeDepotError(err))));
  }

  create(payload: CreateDepotPayload): Observable<Depot> {
    const body: CreateDepotPayload = {
      code: payload.code.trim().toUpperCase(),
      name: payload.name.trim(),
    };
    const addr = (payload.address ?? '').trim();
    if (addr) {
      body.address = addr;
    }

    return this.api
      .post<Depot>('depots/', body)
      .pipe(catchError((err: unknown) => throwError(() => this.normalizeDepotError(err))));
  }

  update(id: number, payload: UpdateDepotPayload): Observable<Depot> {
    const body: UpdateDepotPayload = {};
    if (payload.code !== undefined) {
      body.code = payload.code.trim().toUpperCase();
    }
    if (payload.name !== undefined) {
      body.name = payload.name.trim();
    }
    if (payload.address !== undefined) {
      const addr = (payload.address ?? '').trim();
      body.address = addr ? addr : null;
    }

    return this.api
      .patch<Depot>(`depots/${id}/`, body)
      .pipe(catchError((err: unknown) => throwError(() => this.normalizeDepotError(err))));
  }

  delete(id: number): Observable<void> {
    return this.api
      .delete<void>(`depots/${id}/`)
      .pipe(
        map(() => undefined),
        catchError((err: unknown) => throwError(() => this.normalizeDepotError(err))),
      );
  }

  private normalizeDepotError(err: unknown): DepotOperationError {
    const base = toApiError(err);
    const rawHttp = err instanceof HttpErrorResponse ? (err.error as Record<string, unknown> | null) : null;
    const rawCode = typeof rawHttp?.['code'] === 'string' ? rawHttp['code'] : base.code;
    const rawErrors =
      rawHttp?.['errors'] && typeof rawHttp['errors'] === 'object'
        ? (rawHttp['errors'] as Record<string, unknown>)
        : null;

    const errorsMap: Record<string, string[]> = { ...(base.errors ?? {}) };
    if (rawErrors) {
      for (const [k, v] of Object.entries(rawErrors)) {
        if (!errorsMap[k]) {
          errorsMap[k] = Array.isArray(v) ? v.map(String) : [String(v)];
        }
      }
    }

    const isConflict = base.status === 400 && (rawCode === 'conflict' || Boolean(errorsMap['depot']?.length));
    const isCodeDuplicate = base.status === 400 && Boolean(errorsMap['code']?.length);

    let message = base.message || "Une erreur est survenue lors de l'opération sur le dépôt.";
    if (isCodeDuplicate) {
      message = 'Ce code est déjà utilisé.';
      if (!errorsMap['code']?.length) {
        errorsMap['code'] = [message];
      }
    } else if (isConflict) {
      message = 'Impossible de supprimer ce dépôt : des données y sont rattachées.';
      if (!errorsMap['depot']?.length) {
        errorsMap['depot'] = [message];
      }
    } else if (base.status === 403 || rawCode === 'permission_denied') {
      message = base.message || 'Accès refusé.';
    } else if (base.status === 404 || rawCode === 'not_found') {
      message = 'Dépôt inexistant.';
    }

    return {
      ...base,
      code: rawCode,
      message,
      errors: Object.keys(errorsMap).length > 0 ? errorsMap : base.errors,
      isConflict,
      isCodeDuplicate,
    };
  }
}