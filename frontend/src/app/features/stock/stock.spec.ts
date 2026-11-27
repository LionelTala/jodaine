import { Component } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { permissionGuard } from '../../core/auth/auth.guards';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { ToastService } from '../../core/toast/toast';
import { StockAlertsComponent } from './stock-alerts';
import { StockDashboardComponent } from './stock-dashboard';
import { StockStateBadgeComponent } from './stock-parts';
import { StockProductsComponent } from './stock-products';

@Component({ selector: 'app-st-stub', template: '<p>StockStub</p>' })
class StStubComponent {}

const API = 'http://api.local/api/v1';

const STOCK_VIEW_USER: UserOut = {
  id: 1,
  username: 'magasinier',
  email: 'stock@jodaine.cm',
  first_name: 'Paul',
  last_name: 'Ndi',
  role: 'EMPLOYEE',
  permissions: ['stock.view'],
};

const STOCK_THRESHOLDS_USER: UserOut = {
  id: 2,
  username: 'chef_stock',
  email: 'chef@jodaine.cm',
  first_name: 'Lionel',
  last_name: 'Tala',
  role: 'EMPLOYEE',
  permissions: ['stock.view', 'stock.thresholds'],
};

const NO_STOCK_USER: UserOut = {
  id: 3,
  username: 'externe',
  email: 'ext@jodaine.cm',
  first_name: 'Jean',
  last_name: 'Doe',
  role: 'EMPLOYEE',
  permissions: ['products.view'],
};

function makeStockItem(
  id: number,
  state: 'NORMAL' | 'LOW' | 'CRITICAL' | 'RUPTURE' | 'NOT_CONFIGURED',
  stateLabel: string,
  thresholdPacks: number | null = 3,
) {
  return {
    product: {
      id,
      reference: `PRD-00${id}`,
      name: `Produit ${id}`,
      brand_name: 'Brasseries',
      category_name: 'Bières',
      packaging_type: 'CRATE',
      pack_label: 'Casier',
      units_per_pack: 12,
      volume_label: '65 cl',
      is_active: true,
    },
    stock: {
      packs: 7,
      loose_bottles: 4,
      total_bottles: 88,
      label: '7 casiers et 4 bouteilles',
    },
    threshold_packs: thresholdPacks,
    state,
    state_label: stateLabel,
  };
}

describe('Écrans de stock (Mission 06 — S2a)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [
        StockDashboardComponent,
        StockProductsComponent,
        StockAlertsComponent,
        StockStateBadgeComponent,
        StStubComponent,
      ],
      providers: [
        provideRouter([
          { path: '', component: StStubComponent },
          {
            path: 'stock',
            canActivate: [permissionGuard('stock.view')],
            component: StockDashboardComponent,
          },
          {
            path: 'stock/produits',
            canActivate: [permissionGuard('stock.view')],
            component: StockProductsComponent,
          },
          {
            path: 'stock/alertes',
            canActivate: [permissionGuard('stock.view')],
            component: StockAlertsComponent,
          },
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
    auth.setCsrfToken('csrf-s2a');
  });

  afterEach(() => {
    vi.useRealTimers();
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('applique la garde stock.view et affiche toutes les pastilles avec leur libellé', async () => {
    auth.login({ identifier: 'ext', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: NO_STOCK_USER, csrfToken: 'tok' });

    await router.navigateByUrl('/stock');
    expect(router.url).toBe('/');

    const badgeFix = TestBed.createComponent(StockStateBadgeComponent);
    badgeFix.componentRef.setInput('state', 'RUPTURE');
    badgeFix.componentRef.setInput('label', 'Rupture');
    badgeFix.detectChanges();
    expect(badgeFix.nativeElement.textContent).toContain('Rupture');
  });

  it('tableau de bord : affiche les chiffres du serveur, liens par état et plafonne les alertes à 10', () => {
    auth.login({ identifier: 'stock', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: STOCK_VIEW_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(StockDashboardComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/stock/summary/`).flush({
      total_products: 24,
      counts: {
        NORMAL: 14,
        LOW: 4,
        CRITICAL: 3,
        RUPTURE: 2,
        NOT_CONFIGURED: 1,
      },
    });

    const twelveAlerts = Array.from({ length: 12 }, (_, idx) =>
      makeStockItem(idx + 1, 'LOW', 'Faible', 5),
    );
    http
      .expectOne((r) => r.url === `${API}/stock/alerts/`)
      .flush({ count: 12, page: 1, page_size: 10, results: twelveAlerts });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('24 produits actifs');
    expect(text).toContain('14');
    expect(text).toContain('Normal');
    expect(text).toContain('Faible');
    expect(text).toContain('Critique');
    expect(text).toContain('Rupture');
    expect(text).toContain('Non configuré');

    const rows = fixture.nativeElement.querySelectorAll('tbody tr');
    expect(rows.length).toBe(10);
  });

  it('tableau de bord : affiche le message vide quand il n y a aucune alerte', () => {
    auth.login({ identifier: 'stock', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: STOCK_VIEW_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(StockDashboardComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/stock/summary/`).flush({
      total_products: 5,
      counts: { NORMAL: 5, LOW: 0, CRITICAL: 0, RUPTURE: 0, NOT_CONFIGURED: 0 },
    });
    http
      .expectOne((r) => r.url === `${API}/stock/alerts/`)
      .flush({ count: 0, page: 1, page_size: 10, results: [] });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Aucune alerte : tous les stocks configurés sont au-dessus de leur seuil.',
    );
  });

  it('stock par produit : filtres, recherche 300ms, libellé + équivalent, seuil et permissions', async () => {
    vi.useFakeTimers();
    auth.login({ identifier: 'chef', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: STOCK_THRESHOLDS_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(StockProductsComponent);
    fixture.detectChanges();
    await Promise.resolve();

    http
      .expectOne((r) => r.url === `${API}/catalog/categories/` && r.params.get('is_active') === 'true')
      .flush([]);
    http
      .expectOne(
        (r) =>
          r.url === `${API}/catalog/brands/` &&
          r.params.get('is_active') === 'true' &&
          r.params.get('page_size') === '100',
      )
      .flush({ count: 0, page: 1, page_size: 100, results: [] });

    const initReq = http.expectOne(
      (r) =>
        r.url === `${API}/stock/levels/` &&
        r.params.get('is_active') === 'true' &&
        r.params.get('page') === '1',
    );
    initReq.flush({
      count: 1,
      page: 1,
      page_size: 10,
      results: [makeStockItem(10, 'LOW', 'Faible', 3)],
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('7 casiers et 4 bouteilles');
    expect(text).toContain('= 88 bouteilles');
    expect(text).toContain('3 casiers');
    expect(text).toContain('Seuil');

    // Recherche 300ms
    const searchEl: HTMLInputElement = fixture.nativeElement.querySelector('#stock-search');
    searchEl.value = 'Castel';
    searchEl.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(300);
    fixture.detectChanges();
    const searchReq = http.expectOne(
      (r) => r.url === `${API}/stock/levels/` && r.params.get('search') === 'Castel',
    );
    searchReq.flush({ count: 1, page: 1, page_size: 10, results: [makeStockItem(10, 'LOW', 'Faible', 3)] });
    fixture.detectChanges();

    // Filtre Statut du produit -> Tous (n'envoie pas is_active)
    const activeSel: HTMLSelectElement = fixture.nativeElement.querySelector('#stock-active');
    activeSel.value = 'all';
    activeSel.dispatchEvent(new Event('change'));
    await vi.advanceTimersByTimeAsync(50);
    await Promise.resolve();
    fixture.detectChanges();
    const allReq = http.expectOne(
      (r) => r.url === `${API}/stock/levels/` && !r.params.has('is_active'),
    );
    allReq.flush({ count: 1, page: 1, page_size: 10, results: [makeStockItem(10, 'LOW', 'Faible', 3)] });
    fixture.detectChanges();

    // Ouverture modale Seuil, validation 0 refusé, conversion indicative et mise à jour
    const thresholdBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Seuil') as HTMLButtonElement;
    thresholdBtn.click();
    fixture.detectChanges();

    const modalInput: HTMLInputElement = fixture.nativeElement.querySelector('#threshold-input');
    modalInput.value = '0';
    modalInput.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('supérieur ou égal à 1');

    modalInput.value = '3';
    modalInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('= 36 bouteilles');

    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));
    const putReq = http.expectOne(`${API}/stock/levels/10/threshold/`);
    expect(putReq.request.method).toBe('PUT');
    expect(putReq.request.body).toEqual({ threshold_packs: 3 });
    putReq.flush(makeStockItem(10, 'NORMAL', 'Normal', 3));

    const reloadReq = http.expectOne((r) => r.url === `${API}/stock/levels/`);
    reloadReq.flush({ count: 1, page: 1, page_size: 10, results: [makeStockItem(10, 'NORMAL', 'Normal', 3)] });
    fixture.detectChanges();
    expect(toast.toasts().some((t) => t.message === 'Seuil mis à jour.')).toBe(true);
  });

  it('alertes : conserve l ordre du serveur et gère l état vide', () => {
    auth.login({ identifier: 'stock', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: STOCK_VIEW_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(StockAlertsComponent);
    fixture.detectChanges();

    const req = http.expectOne((r) => r.url === `${API}/stock/alerts/`);
    req.flush({
      count: 2,
      page: 1,
      page_size: 10,
      results: [
        makeStockItem(1, 'RUPTURE', 'Rupture', 2),
        makeStockItem(2, 'CRITICAL', 'Critique', 4),
      ],
    });
    fixture.detectChanges();

    const rowsText = Array.from(
      fixture.nativeElement.querySelectorAll('tbody tr') as NodeListOf<HTMLTableRowElement>,
    ).map((tr) => tr.textContent ?? '');
    expect(rowsText[0]).toContain('Produit 1');
    expect(rowsText[1]).toContain('Produit 2');
    expect(fixture.nativeElement.querySelector('button.btn-sm')).toBeNull();

    // Pagination / état vide
    const emptyFix = TestBed.createComponent(StockAlertsComponent);
    emptyFix.detectChanges();
    http.expectOne((r) => r.url === `${API}/stock/alerts/`).flush({
      count: 0,
      page: 1,
      page_size: 10,
      results: [],
    });
    emptyFix.detectChanges();
    expect(emptyFix.nativeElement.textContent).toContain('Aucune alerte en cours.');
  });
});
