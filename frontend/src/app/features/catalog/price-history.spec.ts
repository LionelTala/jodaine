import { Component } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { permissionGuard } from '../../core/auth/auth.guards';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { PriceHistoryComponent } from './price-history';

@Component({ selector: 'app-ph-stub', template: '<p>Stub</p>' })
class PhStubComponent {}

const API = 'http://api.local/api/v1';

const VIEW_USER: UserOut = {
  id: 1,
  username: 'lecteur',
  email: 'lecteur@jodaine.cm',
  first_name: 'Paul',
  last_name: 'Ndi',
  role: 'EMPLOYEE',
  permissions: ['products.view'],
};

const MANAGE_USER: UserOut = {
  id: 2,
  username: 'gestionnaire',
  email: 'gest@jodaine.cm',
  first_name: 'Lionel',
  last_name: 'Tala',
  role: 'EMPLOYEE',
  permissions: ['products.view', 'products.manage'],
};

const NO_PERM_USER: UserOut = {
  id: 3,
  username: 'aucun',
  email: 'none@jodaine.cm',
  first_name: 'Jean',
  last_name: 'Doe',
  role: 'EMPLOYEE',
  permissions: [],
};

describe('Historique des prix produit (Mission 06 — F4)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [PriceHistoryComponent, PhStubComponent],
      providers: [
        provideRouter([
          { path: '', component: PhStubComponent },
          { path: 'catalogue/produits/:id', component: PhStubComponent },
          {
            path: 'catalogue/produits/:id/historique',
            canActivate: [permissionGuard('products.view')],
            component: PriceHistoryComponent,
          },
          { path: '**', redirectTo: '' },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: '42' }) } },
        },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    auth.setCsrfToken('csrf-f4');
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('refuse l accès sans products.view', async () => {
    auth.login({ identifier: 'aucun', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: NO_PERM_USER, csrfToken: 'tok' });

    await router.navigateByUrl('/catalogue/produits/42/historique');
    expect(router.url).toBe('/');
  });

  it('affiche la chronologie, les changements formatés en FCFA, la version initiale et masque le prix achat sans products.manage', () => {
    auth.login({ identifier: 'lecteur', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: VIEW_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(PriceHistoryComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/catalog/products/42/`).flush({
      id: 42,
      reference: 'BIE-0042',
      name: 'Castel 65cl',
      brand: 1,
      category: 10,
      packaging_type: 'CRATE',
      units_per_pack: 12,
      purchase_price_pack: null,
      sale_price_pack: 6500,
      sale_price_unit: 600,
      is_active: true,
    });

    const histReq = http.expectOne(
      (r) =>
        r.url === `${API}/catalog/products/42/price-history/` &&
        r.params.get('page') === '1' &&
        r.params.get('page_size') === '10',
    );
    histReq.flush({
      count: 12,
      page: 1,
      page_size: 10,
      results: [
        {
          id: 202,
          effective_from: '2026-03-10T10:30:00Z',
          changed_by: { id: 9, username: 'alice', display_name: 'Alice Nguema' },
          purchase_price_pack: null,
          sale_price_pack: 6500,
          sale_price_half_pack: 3400,
          sale_price_unit: 600,
          units_per_pack: 12,
          subcategory: { id: 5, name: 'Grand format' },
          note: 'Hausse tarifaire',
          is_initial: false,
          changes: [
            { field: 'sale_price_pack', label: 'Prix de vente casier', old: 6000, new: 6500 },
            { field: 'units_per_pack', label: 'Bouteilles par casier', old: 12, new: 12 },
          ],
        },
        {
          id: 201,
          effective_from: '2026-01-05T08:00:00Z',
          changed_by: null,
          purchase_price_pack: null,
          sale_price_pack: 6000,
          sale_price_half_pack: 3200,
          sale_price_unit: 550,
          units_per_pack: 12,
          subcategory: { id: 4, name: 'Standard' },
          note: null,
          is_initial: true,
          changes: [],
        },
      ],
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('BIE-0042 · Castel 65cl');
    expect(text).toContain('Alice Nguema');
    expect(text).toContain('Système');
    expect(text).toContain('Création');
    expect(text).toContain('Hausse tarifaire');
    expect(text).toContain('Prix de vente casier : 6 000 FCFA → 6 500 FCFA');
    expect(text).toContain('Bouteilles par casier : 12 → 12');
    expect(text).toContain('6 000 FCFA');
    expect(text).not.toContain("Prix d'achat");
    expect(text).toContain('Page 1 sur 2');

    // Pagination page 2
    const nextBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('.pagination-btns button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').includes('Suivant')) as HTMLButtonElement;
    nextBtn.click();

    const p2Req = http.expectOne(
      (r) =>
        r.url === `${API}/catalog/products/42/price-history/` && r.params.get('page') === '2',
    );
    p2Req.flush({ count: 12, page: 2, page_size: 10, results: [] });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Aucun historique de prix disponible pour ce produit.',
    );
  });

  it('affiche le prix d achat si products.manage est présent et gère le rendu défensif', () => {
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(PriceHistoryComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/catalog/products/42/`).flush({
      id: 42,
      reference: 'BIE-0042',
      name: 'Castel 65cl',
      brand: 1,
      category: 10,
      packaging_type: 'CRATE',
      units_per_pack: 12,
      purchase_price_pack: 5000,
      sale_price_pack: 6500,
      sale_price_unit: 600,
      is_active: true,
    });

    http
      .expectOne((r) => r.url === `${API}/catalog/products/42/price-history/`)
      .flush({
        count: 2,
        page: 1,
        page_size: 10,
        results: [
          {
            id: 302,
            effective_from: null,
            changed_by: { username: 'gest' },
            is_initial: false,
            changes: null,
          },
          {
            id: 301,
            effective_from: '2026-01-01T00:00:00Z',
            changed_by: null,
            purchase_price_pack: 5000,
            sale_price_pack: 6500,
            sale_price_unit: 600,
            is_initial: true,
            changes: [],
          },
        ],
      });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain("Prix d'achat");
    expect(text).toContain('5 000 FCFA');
    expect(text).toContain('Aucun détail de modification enregistré.');
  });
});
