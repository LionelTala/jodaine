import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { firstValueFrom, isObservable, Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { API_BASE_URL } from '../config/api-base-url.token';
import { httpErrorInterceptor } from '../interceptors/http-error.interceptor';
import { ApiError } from '../models/api-error.model';
import { ToastService } from '../toast/toast';
import { authGuard, guestGuard } from './auth.guards';
import { authInterceptor } from './auth.interceptor';
import { AuthService, UserOut, sanitizeReturnUrl } from './auth.service';

const API = 'http://api.local/api/v1';

const MOCK_USER: UserOut = {
  id: 1,
  username: 'lionel',
  email: 'lionel@example.com',
  first_name: 'Lionel',
  last_name: 'Ndongo',
  role: 'ADMIN',
  permissions: ['stock.view'],
};

/** Résout un résultat de guard qui peut être synchrone OU Observable (Lot 2). */
async function resolveGuardResult<T>(result: T | Observable<T>): Promise<T> {
  if (isObservable(result)) {
    return firstValueFrom(result);
  }
  return result;
}

describe('Authentification, intercepteurs, guards et toasts', () => {
  let http: HttpTestingController;
  let httpClient: HttpClient;
  let auth: AuthService;
  let toast: ToastService;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', children: [] },
          { path: '**', children: [] },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    httpClient = TestBed.inject(HttpClient);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('connexion réussie met à jour l état et remplace le jeton CSRF en mémoire', async () => {
    auth.setCsrfToken('ancien-jeton');

    const promise = firstValueFrom(
      auth.login({ identifier: '  lionel  ', password: 'secret' }),
    );

    const req = http.expectOne(`${API}/auth/login/`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ identifier: 'lionel', password: 'secret' });
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.headers.get('X-CSRFToken')).toBe('ancien-jeton');

    req.flush({ user: MOCK_USER, csrfToken: 'nouveau-jeton' });

    const user = await promise;
    expect(user).toEqual(MOCK_USER);
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.status()).toBe('authenticated');
    expect(auth.getCsrfToken()).toBe('nouveau-jeton');
    expect(auth.hasRole('ADMIN')).toBe(true);
    expect(auth.hasRole('SUPER_ADMIN')).toBe(false);
    expect(auth.hasPermission('stock.view')).toBe(true);
  });

  it('connexion gère 401, 400 et 429 en propageant ApiError normalisée', async () => {
    auth.setCsrfToken('csrf-test');

    const p401 = firstValueFrom(auth.login({ identifier: 'x', password: 'y' })).catch((e) => e);
    http
      .expectOne(`${API}/auth/login/`)
      .flush(
        { code: 'invalid_credentials', detail: 'Identifiant ou mot de passe incorrect.' },
        { status: 401, statusText: 'Unauthorized' },
      );
    const err401: ApiError = await p401;
    expect(err401.status).toBe(401);
    expect(err401.code).toBe('invalid_credentials');

    const p400 = firstValueFrom(auth.login({ identifier: '', password: '' })).catch((e) => e);
    http
      .expectOne(`${API}/auth/login/`)
      .flush(
        { code: 'validation_error', detail: 'Erreur de validation', errors: { identifier: ['Requis'] } },
        { status: 400, statusText: 'Bad Request' },
      );
    const err400: ApiError = await p400;
    expect(err400.status).toBe(400);
    expect(err400.errors?.['identifier']).toEqual(['Requis']);

    const p429 = firstValueFrom(auth.login({ identifier: 'x', password: 'y' })).catch((e) => e);
    http
      .expectOne(`${API}/auth/login/`)
      .flush(
        { code: 'too_many_attempts', detail: 'Trop de tentatives', retry_after: 120 },
        { status: 429, statusText: 'Too Many Requests' },
      );
    const err429: ApiError = await p429;
    expect(err429.status).toBe(429);
    expect(err429.retryAfter).toBe(120);
  });

  it('chargement initial via loadCurrentUser gère 200, 401 silencieux et erreur réseau', async () => {
    const p200 = firstValueFrom(auth.loadCurrentUser());
    http.expectOne(`${API}/auth/me/`).flush({ user: MOCK_USER });
    expect(await p200).toEqual(MOCK_USER);
    expect(auth.isAuthenticated()).toBe(true);

    const p401 = firstValueFrom(auth.loadCurrentUser());
    http
      .expectOne(`${API}/auth/me/`)
      .flush({ code: 'not_authenticated', detail: 'Non authentifié' }, { status: 401, statusText: 'Unauthorized' });
    expect(await p401).toBeNull();
    expect(auth.status()).toBe('anonymous');
    expect(toast.toasts().length).toBe(0);

    // ← ADAPTÉ LOT 2 : une erreur réseau ne déconnecte PLUS visuellement.
    // Avant : status() === 'anonymous'. Désormais : status() === 'unreachable'.
    auth.resetLocalState();
    const pNet = firstValueFrom(auth.loadCurrentUser());
    http.expectOne(`${API}/auth/me/`).error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    expect(await pNet).toBeNull();
    expect(auth.status()).toBe('unreachable');
    expect(auth.isUnreachable()).toBe(true);
    expect(auth.isAuthenticated()).toBe(false);
    // Aucun toast de déconnexion n'est émis par AuthService lui-même.
    // (Les toasts réseau sont gérés par httpErrorInterceptor, testés plus bas.)
  });

  it('déconnexion réussie et déconnexion avec échec réseau vident l état local', async () => {
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    auth.setCsrfToken('token-1');

    const pOk = firstValueFrom(auth.logout());
    http.expectOne(`${API}/auth/logout/`).flush(null, { status: 204, statusText: 'No Content' });
    await pOk;
    expect(auth.getCsrfToken()).toBeNull();
    expect(auth.status()).toBe('anonymous');
    expect(toast.toasts().some((t) => t.message === 'Vous avez été déconnecté.')).toBe(true);
    expect(navSpy).toHaveBeenCalledWith('/login');

    toast.clear();
    auth.setCsrfToken('token-2');
    const pFail = firstValueFrom(auth.logout()).catch((e) => e);
    http.expectOne(`${API}/auth/logout/`).error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    await pFail;
    expect(auth.getCsrfToken()).toBeNull();
    expect(auth.status()).toBe('anonymous');
    expect(toast.toasts().some((t) => t.type === 'warning')).toBe(true);
  });

  it('intercepteur applique credentials et CSRF sur POST/PUT/PATCH/DELETE vers API, pas sur GET ni autre origine', () => {
    auth.setCsrfToken('csrf-abc');

    httpClient.get(`${API}/items/`).subscribe();
    const getReq = http.expectOne(`${API}/items/`);
    expect(getReq.request.withCredentials).toBe(true);
    expect(getReq.request.headers.has('X-CSRFToken')).toBe(false);
    getReq.flush([]);

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      httpClient.request(method, `${API}/items/`).subscribe();
      const mutReq = http.expectOne(`${API}/items/`);
      expect(mutReq.request.withCredentials).toBe(true);
      expect(mutReq.request.headers.get('X-CSRFToken')).toBe('csrf-abc');
      mutReq.flush({});
    }

    httpClient.post('https://externe.example.org/hook', { a: 1 }).subscribe();
    const extReq = http.expectOne('https://externe.example.org/hook');
    expect(extReq.request.withCredentials).toBe(false);
    expect(extReq.request.headers.has('X-CSRFToken')).toBe(false);
    extReq.flush({});
  });

  it('intercepteur récupère un jeton manquant puis rejoue UNE seule fois sur 403 csrf_failed', () => {
    auth.clearCsrfToken();

    let receivedBody: unknown;
    httpClient.post(`${API}/orders/`, { qty: 2 }).subscribe({
      next: (res) => {
        receivedBody = res;
      },
    });

    const csrfReq = http.expectOne(`${API}/auth/csrf/`);
    csrfReq.flush({ csrfToken: 'jeton-initial' });

    const firstPost = http.expectOne(`${API}/orders/`);
    expect(firstPost.request.headers.get('X-CSRFToken')).toBe('jeton-initial');
    firstPost.flush(
      { code: 'csrf_failed', detail: 'CSRF invalide' },
      { status: 403, statusText: 'Forbidden' },
    );

    const refreshCsrf = http.expectOne(`${API}/auth/csrf/`);
    refreshCsrf.flush({ csrfToken: 'jeton-rafraichi' });

    const secondPost = http.expectOne(`${API}/orders/`);
    expect(secondPost.request.headers.get('X-CSRFToken')).toBe('jeton-rafraichi');
    secondPost.flush({ id: 99 });

    expect(receivedBody).toEqual({ id: 99 });

    let failedErr: ApiError | undefined;
    httpClient.post(`${API}/orders/`, { qty: 3 }).subscribe({
      error: (e: ApiError) => {
        failedErr = e;
      },
    });
    const postAgain = http.expectOne(`${API}/orders/`);
    postAgain.flush(
      { code: 'csrf_failed', detail: 'CSRF invalide' },
      { status: 403, statusText: 'Forbidden' },
    );
    const refreshAgain = http.expectOne(`${API}/auth/csrf/`);
    refreshAgain.flush({ csrfToken: 'jeton-3' });
    const retryOnce = http.expectOne(`${API}/orders/`);
    retryOnce.flush(
      { code: 'csrf_failed', detail: 'Toujours invalide' },
      { status: 403, statusText: 'Forbidden' },
    );

    http.expectNone(`${API}/auth/csrf/`);
    expect(failedErr?.status).toBe(403);
  });

  it('intercepteur affiche un seul toast pour plusieurs 401 not_authenticated simultanés et ignore 401 de auth/me/', () => {
    const navByUrlSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    httpClient.get(`${API}/auth/me/`).subscribe({ error: () => undefined });
    http
      .expectOne(`${API}/auth/me/`)
      .flush({ code: 'not_authenticated', detail: 'Non connecté' }, { status: 401, statusText: 'Unauthorized' });
    expect(toast.toasts().length).toBe(0);

    httpClient.get(`${API}/a/`).subscribe({ error: () => undefined });
    httpClient.get(`${API}/b/`).subscribe({ error: () => undefined });

    http
      .expectOne(`${API}/a/`)
      .flush({ code: 'not_authenticated', detail: 'Expiré' }, { status: 401, statusText: 'Unauthorized' });
    http
      .expectOne(`${API}/b/`)
      .flush({ code: 'not_authenticated', detail: 'Expiré' }, { status: 401, statusText: 'Unauthorized' });

    const expiredToasts = toast
      .toasts()
      .filter((t) => t.message === 'Votre session a expiré. Veuillez vous reconnecter.');
    expect(expiredToasts.length).toBe(1);
    expect(navByUrlSpy.mock.calls.length + navSpy.mock.calls.length).toBeGreaterThan(0);
  });

  it('toasts globaux gèrent réseau, 5xx et 403 permission_denied sans doublon', () => {
    httpClient.get(`${API}/r1/`).subscribe({ error: () => undefined });
    httpClient.get(`${API}/r2/`).subscribe({ error: () => undefined });
    http.expectOne(`${API}/r1/`).error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    http.expectOne(`${API}/r2/`).error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });

    expect(
      toast.toasts().filter((t) => t.message === 'Impossible de joindre le serveur. Vérifiez votre connexion.').length,
    ).toBe(1);

    toast.clear();
    httpClient.get(`${API}/s1/`).subscribe({ error: () => undefined });
    http
      .expectOne(`${API}/s1/`)
      .flush({ code: 'server_error', detail: 'Erreur interne' }, { status: 500, statusText: 'Server Error' });
    expect(
      toast.toasts().some((t) => t.message === 'Le serveur a rencontré une erreur. Réessayez dans un instant.'),
    ).toBe(true);

    toast.clear();
    httpClient.get(`${API}/p1/`).subscribe({ error: () => undefined });
    http
      .expectOne(`${API}/p1/`)
      .flush({ code: 'permission_denied', detail: 'Interdit' }, { status: 403, statusText: 'Forbidden' });
    expect(
      toast.toasts().some((t) => t.message === "Vous n'avez pas les droits nécessaires pour cette action."),
    ).toBe(true);
  });

  it('toasts respectent les durées avec minuteries simulées, maximum 4 visibles et anti-doublon', () => {
    vi.useFakeTimers();

    toast.info('Message unique');
    toast.info('Message unique');
    expect(toast.toasts().length).toBe(1);

    toast.clear();
    toast.success('Succès');
    toast.info('Info');
    toast.warning('Attention');
    toast.error('Erreur');
    toast.info('Cinquième');
    expect(toast.toasts().length).toBe(4);

    vi.advanceTimersByTime(4000);
    expect(toast.toasts().some((t) => t.message === 'Succès')).toBe(false);
  });

  it('guards et sanitizeReturnUrl refusent //evil.com, https://evil.com et javascript:', async () => {
    expect(sanitizeReturnUrl('/commandes/12')).toBe('/commandes/12');
    expect(sanitizeReturnUrl('//evil.com')).toBeNull();
    expect(sanitizeReturnUrl('https://evil.com/phish')).toBeNull();
    expect(sanitizeReturnUrl('javascript:alert(1)')).toBeNull();

    auth.resetLocalState();
    const state = { url: 'https://evil.com' } as RouterStateSnapshot;

    // ← ADAPTÉ LOT 2 : les guards peuvent retourner un Observable si l'état
    // est 'unknown'. On résout via resolveGuardResult().
    const guardRes = await resolveGuardResult(
      TestBed.runInInjectionContext(() => authGuard({} as never, state)),
    );
    expect(guardRes).toBeInstanceOf(UrlTree);
    const treeSerialized = router.serializeUrl(guardRes as UrlTree);
    expect(treeSerialized).toContain('/login');
    expect(treeSerialized).not.toContain('evil.com');

    const guestRes = await resolveGuardResult(
      TestBed.runInInjectionContext(() => guestGuard({} as never, state)),
    );
    expect(guestRes).toBe(true);
  });
});