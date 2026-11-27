import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, map, of, tap, throwError } from 'rxjs';

import { toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';
import { ToastService } from '../toast/toast';

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'EMPLOYEE';
export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

export interface UserOut {
  id: number | string;
  username: string;
  email: string | null;
  first_name: string;
  last_name: string;
  role: UserRole;
  permissions: string[];
}

export interface LoginPayload {
  identifier: string;
  password: string;
}

export interface ChangePasswordPayload {
  old_password: string;
  new_password: string;
  new_password_confirm: string;
}

interface CsrfResponse {
  csrfToken: string;
}

interface LoginResponse {
  user: UserOut;
  csrfToken: string;
}

interface MeResponse {
  user: UserOut;
}

interface ChangePasswordResponse {
  detail?: string;
}

export function formatUserDisplayName(user: Pick<UserOut, 'first_name' | 'last_name' | 'username'>): string {
  const fullName = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim();
  return fullName.length > 0 ? fullName : user.username;
}

export function formatUserRoleLabel(role: UserRole): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return 'Super administrateur';
    case 'ADMIN':
      return 'Administrateur';
    case 'EMPLOYEE':
      return 'Employé';
  }
}

export function getUserInitials(user: {
  first_name?: string | null;
  last_name?: string | null;
  username: string;
}): string {
  const first = (user.first_name ?? '').trim();
  const last = (user.last_name ?? '').trim();
  if (first.length > 0 && last.length > 0) {
    return `${first[0]}${last[0]}`.toUpperCase();
  }
  const uname = (user.username ?? '').trim();
  return uname.slice(0, 2).toUpperCase();
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  private readonly _user = signal<UserOut | null>(null);
  private readonly _status = signal<AuthStatus>('unknown');
  private csrfTokenMemory: string | null = null;
  private sessionExpiredToastShown = false;

  readonly user = this._user.asReadonly();
  readonly status = this._status.asReadonly();
  readonly isAuthenticated = computed(() => this._status() === 'authenticated' && this._user() !== null);

  getCsrfToken(): string | null {
    return this.csrfTokenMemory;
  }

  setCsrfToken(token: string | null): void {
    this.csrfTokenMemory = token;
  }

  clearCsrfToken(): void {
    this.csrfTokenMemory = null;
  }

  fetchCsrfToken(): Observable<string> {
    return this.api.get<CsrfResponse>('auth/csrf/').pipe(
      map((res) => res.csrfToken),
      tap((token) => {
        this.csrfTokenMemory = token;
      }),
    );
  }

  loadCurrentUser(): Observable<UserOut | null> {
    return this.api.get<MeResponse>('auth/me/').pipe(
      map((res) => res.user),
      tap((user) => {
        this._user.set(user);
        this._status.set('authenticated');
        this.sessionExpiredToastShown = false;
      }),
      catchError((err: unknown) => {
        const apiErr = toApiError(err);
        this._user.set(null);
        this._status.set('anonymous');
        if (apiErr.status === 401 || apiErr.kind === 'network' || apiErr.kind === 'server') {
          return of(null);
        }
        return of(null);
      }),
    );
  }

  login(payload: LoginPayload): Observable<UserOut> {
    const cleanPayload: LoginPayload = {
      identifier: payload.identifier.trim(),
      password: payload.password,
    };

    return this.api.post<LoginResponse>('auth/login/', cleanPayload).pipe(
      tap((res) => {
        if (res.csrfToken) {
          this.csrfTokenMemory = res.csrfToken;
        }
        this._user.set(res.user);
        this._status.set('authenticated');
        this.sessionExpiredToastShown = false;
      }),
      map((res) => res.user),
      catchError((err: unknown) => throwError(() => toApiError(err))),
    );
  }

  logout(): Observable<void> {
    return this.api.post<void>('auth/logout/', {}).pipe(
      map(() => undefined),
      tap(() => {
        this.resetLocalState();
        this.toast.info('Vous avez été déconnecté.');
        void this.router.navigateByUrl('/login');
      }),
      catchError((err: unknown) => {
        this.resetLocalState();
        this.toast.warning('Vous avez été déconnecté localement (impossible de joindre le serveur).');
        void this.router.navigateByUrl('/login');
        return throwError(() => toApiError(err));
      }),
    );
  }

  changePassword(payload: ChangePasswordPayload): Observable<string> {
    return this.api.post<ChangePasswordResponse>('auth/password/change/', payload).pipe(
      map((res) => res.detail ?? 'Votre mot de passe a été modifié.'),
      catchError((err: unknown) => throwError(() => toApiError(err))),
    );
  }

  handleSessionExpired(returnUrl?: string): void {
    this.resetLocalState();
    if (!this.sessionExpiredToastShown) {
      this.sessionExpiredToastShown = true;
      this.toast.warning('Votre session a expiré. Veuillez vous reconnecter.');
    }

    const safeReturn = sanitizeReturnUrl(returnUrl);
    if (safeReturn && safeReturn !== '/') {
      void this.router.navigate(['/login'], { queryParams: { returnUrl: safeReturn } });
    } else {
      void this.router.navigateByUrl('/login');
    }
  }

  hasRole(...roles: UserRole[]): boolean {
    const current = this._user();
    if (!current || this._status() !== 'authenticated') {
      return false;
    }
    return roles.includes(current.role);
  }

  hasPermission(code: string): boolean {
    const current = this._user();
    if (!current || this._status() !== 'authenticated') {
      return false;
    }
    return Array.isArray(current.permissions) && current.permissions.includes(code);
  }

  resetLocalState(): void {
    this._user.set(null);
    this._status.set('anonymous');
    this.csrfTokenMemory = null;
  }

  markAppInitialized(): void {
    if (this._status() === 'unknown') {
      this._status.set('anonymous');
    }
  }

  withInitFallback(): Observable<UserOut | null> {
    return this.loadCurrentUser().pipe(
      finalize(() => {
        this.markAppInitialized();
      }),
    );
  }
}

export function sanitizeReturnUrl(candidate: string | null | undefined): string | null {
  if (!candidate || typeof candidate !== 'string') {
    return null;
  }

  const trimmed = candidate.trim();
  if (!trimmed.startsWith('/')) {
    return null;
  }

  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return null;
  }

  if (/[\s\\]/.test(trimmed) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed.slice(1))) {
    return null;
  }

  return trimmed;
}
