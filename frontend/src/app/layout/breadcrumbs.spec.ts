import { Component, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AuthService, UserOut } from '../core/auth/auth.service';
import { API_BASE_URL } from '../core/config/api-base-url.token';
import { NavigationService } from '../core/navigation/navigation.service';
import { ToastService } from '../core/toast/toast';
import { ChangePasswordComponent } from '../features/auth/change-password';
import { Home } from '../features/home/home';
import { AuditHistoryComponent } from '../features/users/audit-history';
import { UserDetailModalComponent } from '../features/users/user-detail';
import { UsersListComponent } from '../features/users/users-list';
import { AppLayoutComponent } from './app-layout';

@Component({ selector: 'app-crumb-stub', template: '<p>Vue</p>' })
class CrumbStubComponent {}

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

describe('Fil d Ariane dynamique et unicité des h1 (Mission 04 — Tâche T3)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let router: Router;
  let nav: NavigationService & {
    setBreadcrumbLabel?: (key: string, paramValue: string, label: string) => void;
  };

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [
        AppLayoutComponent,
        CrumbStubComponent,
        Home,
        UsersListComponent,
        UserDetailModalComponent,
        AuditHistoryComponent,
        ChangePasswordComponent,
      ],
      providers: [
        provideRouter([
          {
            path: '',
            component: AppLayoutComponent,
            data: { breadcrumb: 'Accueil' },
            children: [
              { path: '', pathMatch: 'full', component: CrumbStubComponent },
              {
                path: 'utilisateurs',
                data: { breadcrumb: 'Utilisateurs' },
                children: [
                  { path: '', pathMatch: 'full', component: CrumbStubComponent },
                  {
                    path: 'historique',
                    data: { breadcrumb: 'Historique' },
                    component: CrumbStubComponent,
                  },
                  {
                    path: ':id',
                    data: {
                      breadcrumb: 'Fiche utilisateur',
                      breadcrumbKey: 'user',
                      breadcrumbParam: 'id',
                    },
                    children: [
                      { path: '', pathMatch: 'full', component: CrumbStubComponent },
                      {
                        path: 'modifier',
                        data: { breadcrumb: 'Modification' },
                        component: CrumbStubComponent,
                      },
                      {
                        path: 'permissions',
                        data: { breadcrumb: 'Permissions' },
                        component: CrumbStubComponent,
                      },
                      {
                        path: 'historique',
                        data: { breadcrumb: 'Historique' },
                        component: CrumbStubComponent,
                      },
                    ],
                  },
                ],
              },
            ],
          },
          { path: '**', redirectTo: '' },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    router = TestBed.inject(Router);
    nav = TestBed.inject(NavigationService);
    auth.setCsrfToken('csrf-t3');
    auth.login({ identifier: 'admin', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: ADMIN_USER, csrfToken: 'tok' });
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('libellé dynamique par paramètre, repli, isolation entre ids et conservation des enfants', async () => {
    await router.navigateByUrl('/utilisateurs/1');
    expect(nav.breadcrumbs().map((c) => c.label)).toEqual([
      'Accueil',
      'Utilisateurs',
      'Fiche utilisateur',
    ]);

    nav.setBreadcrumbLabel?.('user', '1', 'Jean Doe');
    expect(nav.breadcrumbs()).toEqual([
      { label: 'Accueil', url: '/' },
      { label: 'Utilisateurs', url: '/utilisateurs' },
      { label: 'Jean Doe', url: null },
    ]);
    expect(nav.pageTitle()).toBe('Jean Doe — JODAINE AFRICA');

    await router.navigateByUrl('/utilisateurs/2');
    expect(nav.breadcrumbs().map((c) => c.label)).toEqual([
      'Accueil',
      'Utilisateurs',
      'Fiche utilisateur',
    ]);

    nav.setBreadcrumbLabel?.('user', '1', 'Jean Doe');
    await router.navigateByUrl('/utilisateurs/1/modifier');
    expect(nav.breadcrumbs()).toEqual([
      { label: 'Accueil', url: '/' },
      { label: 'Utilisateurs', url: '/utilisateurs' },
      { label: 'Jean Doe', url: '/utilisateurs/1' },
      { label: 'Modification', url: null },
    ]);
    expect(nav.pageTitle()).toBe('Modification — JODAINE AFRICA');

    await router.navigateByUrl('/utilisateurs/1/permissions');
    expect(nav.breadcrumbs().at(-1)?.label).toBe('Permissions');

    await router.navigateByUrl('/utilisateurs/1/historique');
    expect(nav.breadcrumbs().at(-1)?.label).toBe('Historique');
  });

  it('unicité du h1 sur les écrans liste, fiche, historique et mot de passe', () => {
    const listFixture = TestBed.createComponent(UsersListComponent);
    listFixture.detectChanges();
    http.expectOne((r) => r.url === `${API}/users/`).flush({
      count: 0,
      page: 1,
      page_size: 10,
      results: [],
    });
    listFixture.detectChanges();
    expect(listFixture.nativeElement.querySelectorAll('h1').length).toBeLessThanOrEqual(1);
    listFixture.destroy();

    const modalFixture = TestBed.createComponent(UserDetailModalComponent);
    const openSig = signal(true);
    const idSig = signal<number | null>(1);
    void openSig;
    void idSig;
    modalFixture.componentRef.setInput('userId', 1);
    modalFixture.componentRef.setInput('open', true);
    modalFixture.detectChanges();
    http.expectOne(`${API}/users/1/`).flush({
      id: 1,
      username: 'jdoe',
      first_name: 'Jean',
      last_name: 'Doe',
      email: 'jean@jodaine.cm',
      role: 'EMPLOYEE',
      is_active: true,
      date_joined: '2026-01-01T00:00:00Z',
      last_login: null,
      extra_permissions: [],
      effective_permissions: [],
      can: {
        edit: false,
        toggle_active: false,
        change_role: false,
        reset_password: false,
        manage_permissions: false,
      },
    });
    modalFixture.detectChanges();
    expect(modalFixture.nativeElement.querySelectorAll('h1').length).toBeLessThanOrEqual(1);
    modalFixture.destroy();

    const histFixture = TestBed.createComponent(AuditHistoryComponent);
    histFixture.detectChanges();
    http.expectOne((r) => r.url === `${API}/audit/`).flush({
      count: 0,
      page: 1,
      page_size: 15,
      results: [],
    });
    histFixture.detectChanges();
    expect(histFixture.nativeElement.querySelectorAll('h1').length).toBeLessThanOrEqual(1);
    histFixture.destroy();

    const pwdFixture = TestBed.createComponent(ChangePasswordComponent);
    pwdFixture.detectChanges();
    expect(pwdFixture.nativeElement.querySelectorAll('h1').length).toBeLessThanOrEqual(1);
    pwdFixture.destroy();
  });
});
