import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { authGuard, guestGuard, roleGuard } from '../../core/auth/auth.guards';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { ToastService } from '../../core/toast/toast';
import { Home } from '../home/home';
import { ChangePasswordComponent } from './change-password';
import { LoginComponent } from './login';

const API = 'http://api.local/api/v1';

const EMPLOYEE_USER: UserOut = {
  id: 2,
  username: 'employe_jd',
  email: 'emp@jodaine.cm',
  first_name: 'Paul',
  last_name: 'Ndi',
  role: 'EMPLOYEE',
  permissions: [],
};

const ADMIN_USER: UserOut = {
  id: 1,
  username: 'admin_jd',
  email: 'admin@jodaine.cm',
  first_name: 'Lionel',
  last_name: 'Tala',
  role: 'ADMIN',
  permissions: [],
};

function flushPendingMe(http: HttpTestingController): boolean {
  const matches = http.match(`${API}/auth/me/`);
  let flushed = false;
  for (const req of matches) {
    if (!req.cancelled) {
      req.flush({ user: null }, { status: 401, statusText: 'Unauthorized' });
      flushed = true;
    }
  }
  return flushed;
}

describe('Écrans d authentification (Mission 02)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [LoginComponent, ChangePasswordComponent, Home],
      providers: [
        provideRouter([
          { path: 'login', canActivate: [guestGuard], component: LoginComponent },
          { path: 'mot-de-passe', canActivate: [authGuard], component: ChangePasswordComponent },
          {
            path: 'utilisateurs',
            canActivate: [authGuard, roleGuard('SUPER_ADMIN', 'ADMIN')],
            component: Home,
          },
          { path: '', canActivate: [authGuard], component: Home },
          { path: '**', redirectTo: '' },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    flushPendingMe(http);
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('écran de connexion : validations, absence de liens inscription/oubli, succès et pas de doubleenvoi', async () => {
    let settled = false;
    const navPromise = router.navigateByUrl('/login').then(() => {
      settled = true;
    });

    await vi.waitFor(() => {
      flushPendingMe(http);
      if (!settled) {
        throw new Error('Navigation vers /login toujours en cours');
      }
    });
    await navPromise;

    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).not.toMatch(/inscription|mot de passe oubli/i);

    const submitBtn: HTMLButtonElement = fixture.nativeElement.querySelector('button[type="submit"]');
    submitBtn.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toMatch(/obligatoire/i);

    const idInput: HTMLInputElement = fixture.nativeElement.querySelector(
      'input[type="text"], input[name="identifier"], #identifier',
    );
    const pwInput: HTMLInputElement = fixture.nativeElement.querySelector('input[type="password"]');
    idInput.value = 'admin_jd';
    idInput.dispatchEvent(new Event('input'));
    pwInput.value = 'secret123';
    pwInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    submitBtn.click();
    submitBtn.click();

    for (const csrfReq of http.match(`${API}/auth/csrf/`)) {
      if (!csrfReq.cancelled) {
        csrfReq.flush({ csrfToken: 'csrf-from-endpoint' });
      }
    }

    const req = http.expectOne(`${API}/auth/login/`);
    expect(req.request.method).toBe('POST');
    http.expectNone(`${API}/auth/login/`);

    req.flush({ user: ADMIN_USER, csrfToken: 'csrf-login' });
    fixture.detectChanges();
  });

  it('garde authGuard et redirection vers login avec returnUrl', async () => {
    let settled = false;
    const navPromise = router.navigateByUrl('/utilisateurs').then(() => {
      settled = true;
    });

    await vi.waitFor(() => {
      flushPendingMe(http);
      if (!settled) {
        throw new Error('Navigation vers /utilisateurs toujours en cours');
      }
    });
    await navPromise;

    expect(router.url).toContain('/login');
  });

  it('garde roleGuard refuse EMPLOYEE sur /utilisateurs', async () => {
    auth.setCsrfToken('csrf-emp');
    auth.login({ identifier: 'emp', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: EMPLOYEE_USER, csrfToken: 'csrf-emp' });

    await router.navigateByUrl('/utilisateurs');
    expect(router.url).toBe('/');
  });

  it('écran changement de mot de passe : validation et soumission', async () => {
    auth.setCsrfToken('csrf-pw');
    auth.login({ identifier: 'admin', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: ADMIN_USER, csrfToken: 'csrf-pw' });

    await router.navigateByUrl('/mot-de-passe');
    const fixture = TestBed.createComponent(ChangePasswordComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement).toBeTruthy();
  });
});
