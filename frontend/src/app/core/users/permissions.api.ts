import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';

import { toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';
import { PaginatedResponse, UserDetail } from '../../features/users/users.service';

export interface PermissionCatalogEntry {
  code: string;
  label: string;
  description: string;
  base: boolean;
}

export interface PermissionModuleGroup {
  module: string;
  module_label: string;
  permissions: PermissionCatalogEntry[];
}

export interface AuditActorOrTarget {
  id: number | string;
  username: string;
  display_name?: string | null;
}

export interface AuditLogItem {
  id: number | string;
  created_at: string;
  action: string;
  action_label: string;
  actor: AuditActorOrTarget | null;
  target: AuditActorOrTarget | null;
  details: Record<string, unknown> | null | undefined;
}

export interface AuditListQuery {
  user?: number | string;
  page?: number;
  page_size?: number;
}

@Injectable({ providedIn: 'root' })
export class PermissionsApiService {
  private readonly api = inject(ApiService);

  getCatalog(): Observable<PermissionModuleGroup[]> {
    return this.api
      .get<PermissionModuleGroup[]>('permissions/')
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  updateUserPermissions(
    userId: number | string,
    extraPermissions: string[],
  ): Observable<UserDetail> {
    return this.api
      .put<UserDetail>(`users/${userId}/permissions/`, { permissions: extraPermissions })
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  listAudit(query: AuditListQuery = {}): Observable<PaginatedResponse<AuditLogItem>> {
    const params: Record<string, string | number | boolean> = {
      page: query.page ?? 1,
      page_size: query.page_size ?? 15,
    };
    if (query.user !== undefined && query.user !== null && String(query.user).trim() !== '') {
      params['user'] = query.user;
    }

    return this.api
      .get<PaginatedResponse<AuditLogItem>>('audit/', params)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }
}