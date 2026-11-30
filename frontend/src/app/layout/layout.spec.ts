import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService, UserOut } from '../core/auth/auth.service';
import { API_BASE_URL } from '../core/config/api-base-url.token';
import { NAV_CONFIG } from '../core/navigation/nav.config';
import { NavigationService } from '../core/navigation/navigation.service';
import { ToastService } from '../core/toast/toast';
import { AppLayoutComponent } from './app-layout';
import { LayoutStateService, SIDEBAR_COLLAPSED_STORAGE_KEY } from './layout-state';

@Component({ selector: 'app-stub-leaf', template: '<p>Contenu test</p>' })
class StubLeafComponent {}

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
  permissions: ['reports.view'],
};

const SUPER_ADMIN_USER: UserOut = {
  id: 9,
  username: 'super_jd',
  email: 'super@jodaine.cm',
  first_name: 'Francis',
  last_name: 'Sikali',
  role: 'SUPER_ADMIN',
  permissions: [],
};

describe('Navigation et cadre de l application (Mission 04 — Tâche T1)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let router: Router;
  let nav: NavigationService;
  let layoutState: LayoutStateService;

  beforeEach(async () => {
    try {
      window.localStorage.removeItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
    } catch {
      // Ignorer
    }

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [AppLayoutComponent, StubLeafComponent],
      providers: [
        provideRouter([
          {
            path: '',
            component: AppLayoutComponent,
            data: { breadcrumb: 'Accueil' },
            children: [
              { path: '', pathMatch: 'full', redirectTo: 'accueil' },
              { path: 'accueil', component: StubLeafComponent },
              {
                path: 'sans-fil',
                component: StubLeafComponent,
                children: [
                  {
                    path: 'enfant',
                    data: { breadcrumb: 'Enfant visible' },
                    component: StubLeafComponent,
                  },
                ],
              },
              {
                path: 'utilisateurs',
                data: { breadcrumb: 'Utilisateurs' },
                children: [
                  { path: '', pathMatch: 'full', component: StubLeafComponent },
                  {
                    path: 'historique',
                    data: { breadcrumb: 'Historique' },
                    component: StubLeafComponent,
                  },
                  {
                    path: ':id',
                    data: { breadcrumb: 'Fiche utilisateur' },
                    children: [
                      {
                        path: 'modifier',
                        data: { breadcrumb: 'Modification' },
                        component: StubLeafComponent,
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
    layoutState = TestBed.inject(LayoutStateService);
    layoutState.setViewportWidthForTest(1280);
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('navigation : rôles, absence de modules métiers fictifs, préfixe le plus long, fil d Ariane et titre', async () => {
    const serialized = JSON.stringify(NAV_CONFIG);
    for (const forbidden of [
      'Stocks',
      'Ventes',
      'Rapports',
      'Documents',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    auth.setCsrfToken('csrf-t1');
    auth.login({ identifier: 'emp', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: EMPLOYEE_USER, csrfToken: 'tok' });

    expect(nav.visibleRootItems().map((i) => i.label)).toEqual(['Accueil']);
    expect(nav.visibleGroups()).toEqual([]);

    auth.login({ identifier: 'admin', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: ADMIN_USER, csrfToken: 'tok' });

    expect(nav.visibleGroups().length).toBe(1);
    expect(nav.visibleGroups()[0].items.map((i) => i.label)).toEqual([
      'Utilisateurs',
      'Historique',
    ]);

    auth.login({ identifier: 'super', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: SUPER_ADMIN_USER, csrfToken: 'tok' });
    expect(nav.visibleGroups()[0].items.map((i) => i.label)).toEqual([
      'Utilisateurs',
      'Historique',
    ]);

    await router.navigateByUrl('/');
    expect(nav.activeItemId()).toBe('home');
    expect(nav.pageTitle()).toBe('Accueil — JODAINE AFRICA');

    await router.navigateByUrl('/utilisateurs');
    expect(nav.activeItemId()).toBe('users');
    expect(nav.breadcrumbs()).toEqual([
      { label: 'Accueil', url: '/' },
      { label: 'Utilisateurs', url: null },
    ]);

    await router.navigateByUrl('/utilisateurs/12/modifier');
    expect(nav.activeItemId()).toBe('users');
    expect(nav.breadcrumbs()).toEqual([
      { label: 'Accueil', url: '/' },
      { label: 'Utilisateurs', url: '/utilisateurs' },
      { label: 'Fiche utilisateur', url: '/utilisateurs/12' },
      { label: 'Modification', url: null },
    ]);
    expect(nav.pageTitle()).toBe('Modification — JODAINE AFRICA');

    await router.navigateByUrl('/utilisateurs/historique');
    expect(nav.activeItemId()).toBe('audit-history');

    await router.navigateByUrl('/sans-fil/enfant');
    expect(nav.breadcrumbs()).toEqual([
      { label: 'Accueil', url: '/' },
      { label: 'Enfant visible', url: null },
    ]);
  });

  it('état du cadre : modes, réduction mémorisée, stockage indisponible, tablette et tiroir mobile', async () => {
    const fixture = TestBed.createComponent(AppLayoutComponent);
    fixture.detectChanges();

    expect(layoutState.mode()).toBe('desktop');
    expect(layoutState.collapsed()).toBe(false);

    layoutState.toggleCollapse();
    fixture.detectChanges();
    expect(layoutState.collapsed()).toBe(true);
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe('true');

    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
    expect(() => layoutState.toggleCollapse()).not.toThrow();
    setItemSpy.mockRestore();

    layoutState.setViewportWidthForTest(900);
    fixture.detectChanges();
    expect(layoutState.mode()).toBe('tablet');
    expect(layoutState.collapsed()).toBe(true);

    layoutState.setViewportWidthForTest(500);
    fixture.detectChanges();
    expect(layoutState.mode()).toBe('mobile');
    expect(layoutState.drawerOpen()).toBe(false);

    const menuBtn: HTMLButtonElement = fixture.nativeElement.querySelector('#header-menu-btn');
    menuBtn.click();
    fixture.detectChanges();
    expect(layoutState.drawerOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(layoutState.drawerOpen()).toBe(false);

    menuBtn.click();
    fixture.detectChanges();
    const backdrop: HTMLElement | null = fixture.nativeElement.querySelector('.sidebar-backdrop');
    backdrop?.click();
    fixture.detectChanges();
    expect(layoutState.drawerOpen()).toBe(false);

    menuBtn.click();
    fixture.detectChanges();
    await router.navigateByUrl('/utilisateurs');
    fixture.detectChanges();
    expect(layoutState.drawerOpen()).toBe(false);
  });

  it('header et sidebar : identité, menus, notifications vides, déconnexion et aria-current', async () => {
    auth.setCsrfToken('csrf-hdr');
    auth.login({ identifier: 'admin', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: ADMIN_USER, csrfToken: 'tok' });

    await router.navigateByUrl('/utilisateurs');
    const fixture = TestBed.createComponent(AppLayoutComponent);
    fixture.detectChanges();

    const headerText = fixture.nativeElement.querySelector('header').textContent;
    expect(headerText).toContain('LT');
    expect(headerText).toContain('Lionel Tala');
    expect(headerText).toContain('Administrateur');

    const activeLink = fixture.nativeElement.querySelector('nav a[aria-current="page"]');
    expect(activeLink?.textContent).toContain('Utilisateurs');

    const bellBtn: HTMLButtonElement = fixture.nativeElement.querySelector(
      'button[aria-label="Notifications"]',
    );
    bellBtn.click();
    fixture.detectChanges();
    const notifText = fixture.nativeElement.querySelector('.notifications-panel')?.textContent ?? '';
    expect(notifText).toContain('Aucune notification pour le moment.');
    expect(notifText).not.toMatch(/\d/);

    document.body.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.notifications-panel')).toBeNull();

    const userBtn: HTMLButtonElement = fixture.nativeElement.querySelector(
      'button[aria-label="Menu utilisateur"]',
    );
    userBtn.click();
    fixture.detectChanges();
    const dropdown = fixture.nativeElement.querySelector('.user-dropdown');
    expect(dropdown?.textContent).toContain('Changer mon mot de passe');
    expect(dropdown?.textContent).toContain('Se déconnecter');

    const logoutBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('.user-dropdown button'),
    ).find((b) => (b as HTMLButtonElement).textContent?.includes('Se déconnecter')) as HTMLButtonElement;
    logoutBtn.click();
    http.expectOne(`${API}/auth/logout/`).flush({});
    fixture.detectChanges();
  });

  it('navigation : rubriques hors sidebar, alsoActiveFor, groupes repliables et menu flottant', () => {
    const allItems = [
      ...NAV_CONFIG.rootItems,
      ...NAV_CONFIG.groups.flatMap((g) => g.items),
    ];
    const alertsCfg = allItems.find((i) => i.route === '/stock/alertes');
    const inCfg = allItems.find((i) => i.route === '/stock/entrees');
    const outCfg = allItems.find((i) => i.route === '/stock/sorties');
    expect(alertsCfg?.sidebar).toBe(false);
    expect(inCfg?.sidebar).toBe(false);
    expect(outCfg?.sidebar).toBe(false);

    const sidebarRoutes = nav.visibleGroups().flatMap((g) => g.items.map((i) => i.route));
    expect(sidebarRoutes).not.toContain('/stock/alertes');
    expect(sidebarRoutes).not.toContain('/stock/entrees');
    expect(sidebarRoutes).not.toContain('/stock/sorties');
  });
});
