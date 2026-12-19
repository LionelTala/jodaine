import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';

import { UserRole } from '../../core/auth/auth.service';
import { toApiError } from '../../core/models/api-error.model';
import { DepotRef } from '../../core/depots/depot.model';
import { ApiService } from '../../core/services/api.service';

export type EditableUserRole = 'ADMIN' | 'EMPLOYEE';

export interface UserCapabilities {
  edit: boolean;
  toggle_active: boolean;
  change_role: boolean;
  reset_password: boolean;
  manage_permissions: boolean;
}

export interface UserListItem {
  id: number | string;
  username: string;
  first_name: string;
  last_name: string;
  email: string | null;
  role: UserRole;
  depot_id?: number | null;
  depot?: DepotRef | null;
  is_active: boolean;
  date_joined: string;
  last_login: string | null;
  can: UserCapabilities;
}

export interface UserDetail extends UserListItem {
  extra_permissions: string[];
  effective_permissions: string[];
}

export interface PaginatedResponse<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface UserListQuery {
  search?: string;
  role?: UserRole | '';
  is_active?: '' | 'true' | 'false';
  page?: number;
  page_size?: number;
}

export interface CreateUserPayload {
  username: string;
  first_name: string;
  last_name: string;
  email?: string | null;
  role: EditableUserRole;
  password: string;
  password_confirm: string;
}

export interface UpdateUserPayload {
  first_name: string;
  last_name: string;
  email: string | null;
  role: UserRole;
}

export interface ResetUserPasswordPayload {
  new_password: string;
  new_password_confirm: string;
}

interface DetailResponse {
  detail?: string;
}

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly api = inject(ApiService);

  list(query: UserListQuery = {}): Observable<PaginatedResponse<UserListItem>> {
    const params: Record<string, string | number | boolean> = {
      search: query.search ?? '',
      role: query.role ?? '',
      is_active: query.is_active ?? '',
      page: query.page ?? 1,
      page_size: query.page_size ?? 10,
    };

    return this.api
      .get<PaginatedResponse<UserListItem>>('users/', params)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  getById(id: number | string): Observable<UserDetail> {
    return this.api
      .get<UserDetail>(`users/${id}/`)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  create(payload: CreateUserPayload): Observable<UserDetail> {
    const body: CreateUserPayload = {
      username: payload.username.trim(),
      first_name: payload.first_name.trim(),
      last_name: payload.last_name.trim(),
      role: payload.role,
      password: payload.password,
      password_confirm: payload.password_confirm,
    };
    const trimmedEmail = (payload.email ?? '').trim();
    if (trimmedEmail.length > 0) {
      body.email = trimmedEmail;
    }

    return this.api
      .post<UserDetail>('users/', body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  update(id: number | string, payload: UpdateUserPayload): Observable<UserDetail> {
    const trimmedEmail = (payload.email ?? '').trim();
    const body: UpdateUserPayload = {
      first_name: payload.first_name.trim(),
      last_name: payload.last_name.trim(),
      email: trimmedEmail.length > 0 ? trimmedEmail : null,
      role: payload.role,
    };

    return this.api
      .patch<UserDetail>(`users/${id}/`, body)
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  activate(id: number | string): Observable<UserDetail> {
    return this.api
      .post<UserDetail>(`users/${id}/activate/`, {})
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  deactivate(id: number | string): Observable<UserDetail> {
    return this.api
      .post<UserDetail>(`users/${id}/deactivate/`, {})
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  assignDepot(id: number | string, depotId: number | null): Observable<UserDetail> {
    return this.api
      .put<UserDetail>(`users/${id}/depot/`, { depot_id: depotId })
      .pipe(catchError((err: unknown) => throwError(() => toApiError(err))));
  }

  resetPassword(id: number | string, payload: ResetUserPasswordPayload): Observable<string> {
    return this.api
      .post<DetailResponse>(`auth/users/${id}/reset-password/`, payload)
      .pipe(
        map((res) => res.detail ?? 'Le mot de passe a été réinitialisé.'),
        catchError((err: unknown) => throwError(() => toApiError(err))),
      );
  }
}
