import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  Observable,
  Subject,
  catchError,
  finalize,
  map,
  of,
  takeUntil,
  tap,
  throwError,
  timeout,
} from 'rxjs';

import { toApiError } from '../models/api-error.model';
import { ApiService } from '../services/api.service';
import { DepotRef } from '../depots/depot.model';
import { ToastService } from '../toast/toast';

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'EMPLOYEE';
export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous' | 'unreachable';

/** 
 * Timeout très court : on n'attend pas plus de 1.5 seconde.
 * Si le serveur est froid, on affiche la landing page immédiatement.
 */
export const AUTH_BOOTSTRAP_TIMEOUT_MS = 1_500;

export interface UserOut {
  id: number | string;
  username: string;
  email: string | null;
  first_name: string;
  last_name: string;
  role: UserRole;
  permissions: string[];
  depot: DepotRef | null;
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

  /** Émis une fois que l'état d'auth est connu (authenticated / anonymous). */
  private readonly _stateReady = new Subject<AuthStatus>();

  /** Indique si un bootstrap est déjà en cours (évite les appels concurrents). */
  private bootstrapping = false;
  private readonly _destroy$ = new Subject<void>();

  readonly user = this._user.asReadonly();
  readonly status = this._status.asReadonly();
  readonly isAuthenticated = computed(() => this._status() === 'authenticated' && this._user() !== null);
  readonly isUnknown = computed(() => this._status() === 'unknown');

  /**
   * Observable sur lequel les guards peuvent attendre que l'état soit connu.
   */
  readonly stateReady$: Observable<AuthStatus> = new Observable<AuthStatus>((subscriber) => {
    const current = this._status();
    if (current !== 'unknown') {
      subscriber.next(current);
      subscriber.complete();
      return;
    }
    const sub = this._stateReady.subscribe({
      next: (s) => {
        subscriber.next(s);
        subscriber.complete();
      },
      error: (e) => subscriber.error(e),
    });
    return () => sub.unsubscribe();
  });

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

  /**
   * Démarre la vérification d'authentification en ARRIÈRE-PLAN.
   * Ne bloque JAMAIS le bootstrap. 
   * Si le serveur ne répond pas en 1.5s, on considère l'utilisateur comme non connecté (anonymous)
   * et on affiche la landing page. Pas de retry infini pour ne pas saturer le serveur.
   */
  bootstrapAuth(): void {
    if (this.bootstrapping || this._status() !== 'unknown') {
      return;
    }
    this.bootstrapping = true;

    this.api
      .get<MeResponse>('auth/me/')
      .pipe(
        // On attend max 1.5s
        timeout(AUTH_BOOTSTRAP_TIMEOUT_MS),
        tap((res) => {
          this._user.set(res.user);
          this._status.set('authenticated');
          this.sessionExpiredToastShown = false;
        }),
        catchError((err: unknown) => {
          const apiErr = toApiError(err);
          // 401 OU timeout OU erreur réseau : on considère l'utilisateur comme 'anonymous'
          // pour débloquer l'interface et afficher la landing page immédiatement.
          this._user.set(null);
          this._status.set('anonymous');
          return of(null);
        }),
        finalize(() => {
          this.bootstrapping = false;
          this.emitStateReady();
        }),
        takeUntil(this._destroy$),
      )
      .subscribe();
  }

  /**
   * Relance manuellement la vérification (utile si un jour on remet un bouton).
   */
  retryBootstrap(): void {
    this._status.set('unknown');
    this.bootstrapping = false;
    this.bootstrapAuth();
  }

  loadCurrentUser(): Observable<UserOut | null> {
    return this.api.get<MeResponse>('auth/me/').pipe(
      timeout(AUTH_BOOTSTRAP_TIMEOUT_MS),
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
        return of(null);
      }),
      finalize(() => this.emitStateReady()),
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
        this.emitStateReady();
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
    // Règle métier : un ADMIN ou SUPER_ADMIN est considéré comme ayant
    // TOUTES les permissions, même si le code n'est pas dans user.permissions.
    if (current.role === 'ADMIN' || current.role === 'SUPER_ADMIN') {
      return true;
    }
    return Array.isArray(current.permissions) && current.permissions.includes(code);
  }

  resetLocalState(): void {
    this._user.set(null);
    this._status.set('anonymous');
    this.csrfTokenMemory = null;
    this.emitStateReady();
  }

  markAppInitialized(): void {
    if (this._status() === 'unknown') {
      this._status.set('anonymous');
      this.emitStateReady();
    }
  }

  withInitFallback(): Observable<UserOut | null> {
    return this.loadCurrentUser().pipe(
      finalize(() => {
        this.markAppInitialized();
      }),
    );
  }

  private emitStateReady(): void {
    const s = this._status();
    if (s !== 'unknown') {
      this._stateReady.next(s);
    }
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