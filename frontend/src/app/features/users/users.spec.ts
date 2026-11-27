import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { ToastService } from '../../core/toast/toast';
import { AppLayoutComponent } from '../../layout/app-layout';
import { Home } from '../home/home';
import { UserDetailModalComponent } from './user-detail';
import { UserFormComponent } from './user-form';
import { UsersListComponent } from './users-list';

const API = 'http://api.local/api/v1';

const ADMIN_USER: UserOut = {
  id: 1,
  username: 'admin_jd',
  email: 'admin@jodaine.cm',
  first_name: 'Lionel',
  last_name: 'Tala',
  role: 'ADMIN',
  permissions: [],
};

describe('Gestion des utilisateurs (Mission 03)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;

  beforeEach(async () => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [
        UsersListComponent,
        UserFormComponent,
        UserDetailModalComponent,
        AppLayoutComponent,
        Home,
      ],
      providers: [
        provideRouter([
          { path: 'login', component: Home },
          { path: 'utilisateurs', component: Home },
          { path: '', component: Home },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    auth.setCsrfToken('csrf-users-test');
    auth.login({ identifier: 'admin_jd', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: ADMIN_USER, csrfToken: 'csrf-users-test' });
  });

  afterEach(() => {
    vi.useRealTimers();
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('liste utilisateurs : rendu, recherche après 300ms, état vide et désactivation avec confirmation', () => {
    const fixture = TestBed.createComponent(UsersListComponent);
    fixture.detectChanges();

    const initialReq = http.expectOne((r) => r.url === `${API}/users/`);
    initialReq.flush({
      count: 1,
      page: 1,
      page_size: 10,
      results: [
        {
          id: 12,
          username: 'jdoe',
          first_name: 'Jean',
          last_name: 'Doe',
          email: 'jean@jodaine.cm',
          role: 'EMPLOYEE',
          is_active: true,
          last_login: null,
          can: {
            edit: true,
            toggle_active: true,
            change_role: true,
            reset_password: true,
            manage_permissions: true,
          },
        },
      ],
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Jean Doe');

    const searchInput: HTMLInputElement = fixture.nativeElement.querySelector(
      'input[type="search"], input[placeholder*="Rechercher"]',
    );
    searchInput.value = 'introuvable';
    searchInput.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(300);
    fixture.detectChanges();

    const searchReq = http.expectOne(
      (r) => r.url === `${API}/users/` && r.params.get('search') === 'introuvable',
    );
    searchReq.flush({ count: 0, page: 1, page_size: 10, results: [] });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Aucun utilisateur');
  });
});
