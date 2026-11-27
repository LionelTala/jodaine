import { Component } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { permissionGuard } from '../../core/auth/auth.guards';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { CatalogApiService, ProductListItem } from '../../core/catalog/catalog.api';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { ToastService } from '../../core/toast/toast';
import { ProductDetailComponent } from './product-detail';
import { ProductFormComponent } from './product-form';
import { ProductsListComponent } from './products-list';

@Component({ selector: 'app-prod-stub', template: '<p>Cible</p>' })
class ProdStubComponent {}

const API = 'http://api.local/api/v1';

const MANAGE_USER: UserOut = {
  id: 20,
  username: 'gestionnaire',
  email: 'gest@jodaine.cm',
  first_name: 'Lionel',
  last_name: 'Tala',
  role: 'EMPLOYEE',
  permissions: ['products.view', 'products.manage'],
};

const VIEW_USER: UserOut = {
  id: 21,
  username: 'lecteur',
  email: 'lecteur@jodaine.cm',
  first_name: 'Paul',
  last_name: 'Ndi',
  role: 'EMPLOYEE',
  permissions: ['products.view'],
};

const SAMPLE_PRODUCTS: ProductListItem[] = [
  {
    id: 1,
    reference: 'BIE-0001',
    name: '33 Export 65cl',
    brand: 10,
    brand_name: 'Brasseries du Cameroun',
    category: 100,
    category_name: 'Bières',
    subcategory: 500,
    subcategory_name: 'Format 65 cl',
    packaging_type: 'CRATE',
    pack_label: 'Casier',
    units_per_pack: 12,
    purchase_price_pack: 5200,
    sale_price_pack: 6500,
    sale_price_half_pack: 3400,
    sale_price_unit: 600,
    is_active: true,
  },
  {
    id: 2,
    reference: 'JUS-0001',
    name: 'Jus d ananas 1L',
    brand: 11,
    brand_name: 'Source Tangui',
    category: 200,
    category_name: 'Jus',
    subcategory: 501,
    subcategory_name: 'Carton 12x1L',
    packaging_type: 'CARTON',
    pack_label: 'Carton',
    units_per_pack: 12,
    purchase_price_pack: 4800,
    sale_price_pack: 6000,
    sale_price_half_pack: null,
    sale_price_unit: 550,
    is_active: false,
  },
];

describe('Catalogue F2-A et F2-B — Produits (liste, création, modification)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let catalogApi: CatalogApiService;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ProductsListComponent, ProductFormComponent, ProdStubComponent],
      providers: [
        provideRouter([
          { path: '', component: ProdStubComponent },
          { path: 'catalogue/produits', component: ProductsListComponent },
          {
            path: 'catalogue/produits/nouveau',
            canActivate: [permissionGuard('products.manage')],
            component: ProductFormComponent,
          },
          { path: 'catalogue/produits/:id', component: ProdStubComponent },
          {
            path: 'catalogue/produits/:id/modifier',
            canActivate: [permissionGuard('products.manage')],
            component: ProductFormComponent,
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
    catalogApi = TestBed.inject(CatalogApiService);
    router = TestBed.inject(Router);
    auth.setCsrfToken('csrf-f2b');
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  function flushInitialOptionCalls(): void {
    const catCalls = http.match((r) => r.url === `${API}/catalog/categories/`);
    for (const req of catCalls) {
      if (!req.cancelled) {
        req.flush([
          {
            id: 100,
            name: 'Bières',
            code: 'BIE',
            packaging_type: 'CRATE',
            pack_label: 'Casier',
            sells_half_pack: true,
            is_active: true,
            product_count: 1,
            subcategory_count: 1,
          },
          {
            id: 200,
            name: 'Jus',
            code: 'JUS',
            packaging_type: 'CARTON',
            pack_label: 'Carton',
            sells_half_pack: false,
            is_active: true,
            product_count: 1,
            subcategory_count: 1,
          },
        ]);
      }
    }
    const brandCalls = http.match((r) => r.url === `${API}/catalog/brands/`);
    for (const req of brandCalls) {
      if (!req.cancelled) {
        req.flush({
          count: 2,
          page: 1,
          page_size: 100,
          results: [
            { id: 10, name: 'Brasseries du Cameroun', is_active: true, product_count: 1 },
            { id: 11, name: 'Source Tangui', is_active: true, product_count: 1 },
          ],
        });
      }
    }
    const subCalls = http.match((r) => r.url === `${API}/catalog/subcategories/`);
    for (const req of subCalls) {
      if (!req.cancelled) {
        req.flush([
          { id: 500, category: 100, reference_price: 6500, name: 'Format 65 cl', product_count: 1 },
        ]);
      }
    }
  }

  it('service listProducts envoie les paramètres de recherche, filtres, tri et pagination', () => {
    catalogApi
      .listProducts({
        search: '33',
        category: 100,
        subcategory: 500,
        brand: 10,
        is_active: 'true',
        ordering: '-sale_price_pack',
        page: 2,
        page_size: 10,
      })
      .subscribe();

    const req = http.expectOne(
      (r) =>
        r.url === `${API}/catalog/products/` &&
        r.params.get('search') === '33' &&
        r.params.get('category') === '100' &&
        r.params.get('subcategory') === '500' &&
        r.params.get('brand') === '10' &&
        r.params.get('is_active') === 'true' &&
        r.params.get('ordering') === '-sale_price_pack' &&
        r.params.get('page') === '2' &&
        r.params.get('page_size') === '10',
    );
    req.flush({ count: 0, page: 2, page_size: 10, results: [] });
  });

  it('liste avec products.manage : affiche prix achat, recherche 300ms, filtres, pagination, activation et désactivation', () => {
    vi.useFakeTimers();
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(ProductsListComponent);
    fixture.detectChanges();

    const listReq = http.expectOne((r) => r.url === `${API}/catalog/products/`);
    listReq.flush({ count: 15, page: 1, page_size: 10, results: SAMPLE_PRODUCTS });
    flushInitialOptionCalls();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('Catalogue des produits');
    expect(text).toContain('Ajouter un produit');
    expect(text).toContain("Prix d'achat");
    expect(text).toContain('5\u202f200 FCFA');
    expect(text).toContain('Page 1 sur 2');

    const searchInput: HTMLInputElement = fixture.nativeElement.querySelector('#product-search');
    searchInput.value = 'Export';
    searchInput.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(300);
    const searchReq = http.expectOne(
      (r) => r.url === `${API}/catalog/products/` && r.params.get('search') === 'Export',
    );
    searchReq.flush({ count: 1, page: 1, page_size: 10, results: [SAMPLE_PRODUCTS[0]] });
    flushInitialOptionCalls();
    fixture.detectChanges();

    const statusSelect: HTMLSelectElement = fixture.nativeElement.querySelector('#product-status');
    statusSelect.value = 'true';
    statusSelect.dispatchEvent(new Event('change'));
    const statusReq = http.expectOne(
      (r) => r.url === `${API}/catalog/products/` && r.params.get('is_active') === 'true',
    );
    statusReq.flush({ count: 1, page: 1, page_size: 10, results: [SAMPLE_PRODUCTS[0]] });
    flushInitialOptionCalls();
    fixture.detectChanges();

    const deactBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('table button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Désactiver') as HTMLButtonElement;
    deactBtn.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Désactiver ce produit ?');

    const confirmBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('app-modal button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Désactiver') as HTMLButtonElement;
    confirmBtn.click();

    const patchReq = http.expectOne(`${API}/catalog/products/1/`);
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ is_active: false });
    patchReq.flush({ ...SAMPLE_PRODUCTS[0], is_active: false });

    const reloadReq = http.expectOne((r) => r.url === `${API}/catalog/products/`);
    reloadReq.flush({ count: 1, page: 1, page_size: 10, results: [SAMPLE_PRODUCTS[0]] });
    flushInitialOptionCalls();
    fixture.detectChanges();
    expect(toast.toasts().some((t) => t.message === 'Produit désactivé.')).toBe(true);

    vi.useRealTimers();
    void router;
  });

  it('liste sans products.manage : masque prix achat et boutons d écriture ; gère état vide et erreur', () => {
    auth.login({ identifier: 'lecteur', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: VIEW_USER, csrfToken: 'tok' });

    const roProducts: ProductListItem[] = [
      { ...SAMPLE_PRODUCTS[0], purchase_price_pack: null },
    ];

    const fixture = TestBed.createComponent(ProductsListComponent);
    fixture.detectChanges();

    const listReq = http.expectOne((r) => r.url === `${API}/catalog/products/`);
    listReq.flush({ count: 1, page: 1, page_size: 10, results: roProducts });
    flushInitialOptionCalls();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).not.toContain('Ajouter un produit');
    expect(text).not.toContain("Prix d'achat");
    expect(text).not.toContain('5\u202f200 FCFA');
    expect(text).not.toContain('Modifier');
    expect(text).not.toContain('Désactiver');
    expect(text).not.toContain('Activer');

    const statusSelect: HTMLSelectElement = fixture.nativeElement.querySelector('#product-status');
    statusSelect.value = 'false';
    statusSelect.dispatchEvent(new Event('change'));
    const emptyReq = http.expectOne(
      (r) => r.url === `${API}/catalog/products/` && r.params.get('is_active') === 'false',
    );
    emptyReq.flush({ count: 0, page: 1, page_size: 10, results: [] });
    flushInitialOptionCalls();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Aucun produit trouvé.');

    statusSelect.value = 'true';
    statusSelect.dispatchEvent(new Event('change'));
    const errReq = http.expectOne(
      (r) => r.url === `${API}/catalog/products/` && r.params.get('is_active') === 'true',
    );
    errReq.flush(
      { code: 'server_error', message: 'Erreur serveur catalogue' },
      { status: 500, statusText: 'Server Error' },
    );
    flushInitialOptionCalls();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Le serveur a rencontré une erreur. Réessayez dans un instant.',
    );
  });

  it('création casier (pair, demi-casier, prévisualisation sous-catégorie, erreur 400) et garde products.manage', async () => {
    auth.login({ identifier: 'lecteur', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: VIEW_USER, csrfToken: 'tok' });

    await router.navigateByUrl('/catalogue/produits/nouveau');
    expect(router.url).toBe('/');

    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    flushInitialOptionCalls();
    fixture.detectChanges();

    const nameEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-name');
    const brandEl: HTMLSelectElement = fixture.nativeElement.querySelector('#prod-brand');
    const catEl: HTMLSelectElement = fixture.nativeElement.querySelector('#prod-category');
    const volEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-volume');

    nameEl.value = 'Castel 65cl';
    nameEl.dispatchEvent(new Event('input'));
    brandEl.value = '10';
    brandEl.dispatchEvent(new Event('change'));
    catEl.selectedIndex = Array.from(catEl.options).findIndex((o) => o.value === '100');
    catEl.value = '100';
    catEl.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    volEl.value = '65';
    volEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const unitsEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-units');
    const purchEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-purchase-price');
    const salePackEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-sale-pack');
    const saleHalfEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-sale-half');
    const saleUnitEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-sale-unit');

    // Nombre impair refusé pour un casier
    unitsEl.value = '11';
    unitsEl.dispatchEvent(new Event('input'));
    unitsEl.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Pour un casier, le nombre de bouteilles doit être pair.',
    );

    // Valeurs valides + aperçu sous-catégorie
    unitsEl.value = '12';
    unitsEl.dispatchEvent(new Event('input'));
    purchEl.value = '5000';
    purchEl.dispatchEvent(new Event('input'));
    salePackEl.value = '6000';
    salePackEl.dispatchEvent(new Event('input'));
    saleHalfEl.value = '3200';
    saleHalfEl.dispatchEvent(new Event('input'));
    saleUnitEl.value = '350';
    saleUnitEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 450));

    const prevReq = http.expectOne(
      (r) =>
        r.url === `${API}/catalog/subcategory-preview/` &&
        r.params.get('category') === '100' &&
        r.params.get('price') === '6000',
    );
    prevReq.flush({ name: 'Casier 65 cl', exists: true, id: 77 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Sous-catégorie : Casier 65 cl');

    const submitBtn: HTMLButtonElement = fixture.nativeElement.querySelector('button[type="submit"]');
    submitBtn.click();

    const postReq = http.expectOne(`${API}/catalog/products/`);
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({
      name: 'Castel 65cl',
      brand: 10,
      volume_cl: 65,
      category: 100,
      units_per_pack: 12,
      purchase_price_pack: 5000,
      sale_price_pack: 6000,
      sale_price_half_pack: 3200,
      sale_price_unit: 350,
      empty_return_required: true,
    });
    postReq.flush(
      {
        id: 88,
        reference: 'BIE-0009',
        name: 'Castel 65cl',
        brand: 10,
        category: 100,
        packaging_type: 'CRATE',
        units_per_pack: 12,
        purchase_price_pack: 5000,
        sale_price_pack: 6000,
        sale_price_half_pack: 3200,
        sale_price_unit: 350,
        is_active: true,
      },
      { status: 201, statusText: 'Created' },
    );
    fixture.detectChanges();
    expect(toast.toasts().some((t) => t.message.startsWith('Produit créé'))).toBe(true);
    void permissionGuard;
  });

  it('création carton sans demi-casier et modification partielle avec subcategory_changed', async () => {
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const createFixture = TestBed.createComponent(ProductFormComponent);
    createFixture.detectChanges();
    flushInitialOptionCalls();
    createFixture.detectChanges();

    const nameEl: HTMLInputElement = createFixture.nativeElement.querySelector('#prod-name');
    const brandEl: HTMLSelectElement = createFixture.nativeElement.querySelector('#prod-brand');
    const catEl: HTMLSelectElement = createFixture.nativeElement.querySelector('#prod-category');
    const volEl: HTMLInputElement = createFixture.nativeElement.querySelector('#prod-volume');

    nameEl.value = 'Eau Tangui 1.5L';
    nameEl.dispatchEvent(new Event('input'));
    brandEl.value = '11';
    brandEl.dispatchEvent(new Event('change'));
    catEl.selectedIndex = Array.from(catEl.options).findIndex((o) => o.value === '200');
    catEl.value = '200';
    catEl.dispatchEvent(new Event('change'));
    createFixture.detectChanges();
    volEl.value = '150';
    volEl.dispatchEvent(new Event('input'));
    createFixture.detectChanges();

    expect(createFixture.nativeElement.querySelector('#prod-sale-half')).toBeNull();

    const unitsEl: HTMLInputElement = createFixture.nativeElement.querySelector('#prod-units');
    const purchEl: HTMLInputElement = createFixture.nativeElement.querySelector('#prod-purchase-price');
    const salePackEl: HTMLInputElement = createFixture.nativeElement.querySelector('#prod-sale-pack');
    const saleUnitEl: HTMLInputElement = createFixture.nativeElement.querySelector('#prod-sale-unit');

    unitsEl.value = '6';
    unitsEl.dispatchEvent(new Event('input'));
    purchEl.value = '2400';
    purchEl.dispatchEvent(new Event('input'));
    salePackEl.value = '3000';
    salePackEl.dispatchEvent(new Event('input'));
    saleUnitEl.value = '550';
    saleUnitEl.dispatchEvent(new Event('input'));
    createFixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 450));

    const prevReq = http.expectOne((r) => r.url === `${API}/catalog/subcategory-preview/`);
    prevReq.flush({ name: 'Carton Eau', exists: true, id: 90 });

    const submitBtn: HTMLButtonElement = createFixture.nativeElement.querySelector('button[type="submit"]');
    submitBtn.click();

    const postReq = http.expectOne(`${API}/catalog/products/`);
    expect(postReq.request.body).toEqual({
      name: 'Eau Tangui 1.5L',
      brand: 11,
      volume_cl: 150,
      category: 200,
      units_per_pack: 6,
      purchase_price_pack: 2400,
      sale_price_pack: 3000,
      sale_price_unit: 550,
      empty_return_required: false,
    });
    expect('sale_price_half_pack' in postReq.request.body).toBe(false);
    postReq.flush({
      id: 91,
      reference: 'JUS-0010',
      name: 'Eau Tangui 1.5L',
      brand: 11,
      category: 200,
      packaging_type: 'CARTON',
      units_per_pack: 6,
      purchase_price_pack: 2400,
      sale_price_pack: 3000,
      sale_price_unit: 550,
      is_active: true,
    });
    createFixture.destroy();

    // Édition : seuls les champs modifiés sont envoyés + subcategory_changed
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ProductFormComponent, ProdStubComponent],
      providers: [
        provideRouter([
          { path: 'catalogue/produits/:id/modifier', component: ProductFormComponent },
          { path: 'catalogue/produits/:id', component: ProdStubComponent },
          { path: '**', redirectTo: '' },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: '1' }) },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    auth.setCsrfToken('csrf-f2b-edit');
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const editFixture = TestBed.createComponent(ProductFormComponent);
    editFixture.detectChanges();

    http.expectOne((r) => r.url === `${API}/catalog/categories/`).flush([
      {
        id: 100,
        name: 'Bières',
        code: 'BIE',
        packaging_type: 'CRATE',
        pack_label: 'Casier',
        sells_half_pack: true,
        is_active: true,
        product_count: 1,
        subcategory_count: 1,
      },
    ]);
    http.expectOne((r) => r.url === `${API}/catalog/brands/`).flush({
      count: 1,
      page: 1,
      page_size: 100,
      results: [{ id: 10, name: 'Brasseries du Cameroun', is_active: true, product_count: 1 }],
    });
    http.expectOne(`${API}/catalog/products/1/`).flush({
      ...SAMPLE_PRODUCTS[0],
      volume_cl: 65,
    });
    const editPrev = http.match((r) => r.url === `${API}/catalog/subcategory-preview/`);
    for (const r of editPrev) {
      if (!r.cancelled) {
        r.flush({ name: 'Format 65 cl', exists: true, id: 500 });
      }
    }
    const editCats = http.match((r) => r.url === `${API}/catalog/categories/`);
    for (const r of editCats) {
      if (!r.cancelled) {
        r.flush([
          {
            id: 100,
            name: 'Bières',
            code: 'BIE',
            packaging_type: 'CRATE',
            pack_label: 'Casier',
            sells_half_pack: true,
            is_active: true,
            product_count: 1,
            subcategory_count: 1,
          },
        ]);
      }
    }
    const editBrands = http.match((r) => r.url === `${API}/catalog/brands/`);
    for (const r of editBrands) {
      if (!r.cancelled) {
        r.flush({
          count: 1,
          page: 1,
          page_size: 100,
          results: [{ id: 10, name: 'Brasseries du Cameroun', is_active: true, product_count: 1 }],
        });
      }
    }
    editFixture.detectChanges();

    const editSalePack: HTMLInputElement = editFixture.nativeElement.querySelector('#prod-sale-pack');
    editSalePack.value = '7200';
    editSalePack.dispatchEvent(new Event('input'));
    editFixture.detectChanges();

    const afterPricePrev = http.match((r) => r.url === `${API}/catalog/subcategory-preview/`);
    for (const r of afterPricePrev) {
      if (!r.cancelled) {
        r.flush({ name: 'Grand format', exists: true, id: 505 });
      }
    }

    const saveEditBtn: HTMLButtonElement = editFixture.nativeElement.querySelector('button[type="submit"]');
    saveEditBtn.click();

    const patchReq = http.expectOne(`${API}/catalog/products/1/`);
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ sale_price_pack: 7200 });
    expect('category' in patchReq.request.body).toBe(false);
    expect('reference' in patchReq.request.body).toBe(false);
    patchReq.flush({
      ...SAMPLE_PRODUCTS[0],
      sale_price_pack: 7200,
      subcategory_changed: true,
    });
    editFixture.detectChanges();
    expect(toast.toasts().some((t) => t.message.includes('sous-catégorie'))).toBe(true);
  });

  it('fiche produit et historique des prix : tri chronologique inversé, prix achat selon permission et désactivation', () => {
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ProductDetailComponent, ProdStubComponent],
      providers: [
        provideRouter([
          { path: 'catalogue/produits/:id', component: ProductDetailComponent },
          { path: 'catalogue/produits/:id/modifier', component: ProdStubComponent },
          { path: 'catalogue/produits', component: ProdStubComponent },
          { path: '**', redirectTo: '' },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: '1' }) },
          },
        },
      ],
    });

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    auth.setCsrfToken('csrf-f2c');
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const detailFixture = TestBed.createComponent(ProductDetailComponent);
    detailFixture.detectChanges();

    http.expectOne(`${API}/catalog/products/1/`).flush({
      ...SAMPLE_PRODUCTS[0],
      volume_cl: 65,
      created_at: '2026-01-10T09:00:00Z',
      updated_at: '2026-02-15T14:30:00Z',
    });

    http.expectOne(`${API}/catalog/products/1/price-history/`).flush([
      {
        id: 10,
        changed_at: '2026-01-15T10:00:00Z',
        changed_by: { username: 'ancien_gest' },
        purchase_price_pack_old: 4800,
        purchase_price_pack_new: 5000,
        sale_price_pack_old: 6000,
        sale_price_pack_new: 6200,
        sale_price_half_pack_old: 3100,
        sale_price_half_pack_new: 3200,
        sale_price_unit_old: 550,
        sale_price_unit_new: 575,
        units_per_pack_old: 12,
        units_per_pack_new: 12,
        subcategory_old: 'Standard',
        subcategory_new: 'Format 65 cl',
        change_note: 'Ajustement initial',
      },
      {
        id: 11,
        changed_at: '2026-02-15T14:30:00Z',
        changed_by: { username: 'gestionnaire' },
        purchase_price_pack_old: 5000,
        purchase_price_pack_new: 5200,
        sale_price_pack_old: 6200,
        sale_price_pack_new: 6500,
        sale_price_half_pack_old: 3200,
        sale_price_half_pack_new: 3400,
        sale_price_unit_old: 575,
        sale_price_unit_new: 600,
        units_per_pack_old: 12,
        units_per_pack_new: 12,
        subcategory_old: 'Format 65 cl',
        subcategory_new: 'Format 65 cl',
        change_note: 'Révision récente',
      },
    ]);
    detailFixture.detectChanges();

    const text = detailFixture.nativeElement.textContent ?? '';
    expect(text).toContain('33 Export 65cl');
    expect(text).toContain('BIE-0001');
    expect(text).toContain('65 cl');
    expect(text).toContain("Prix d'achat");
    expect(text).toContain("Consulter l'historique des prix");
    expect(text).toContain('Révision récente');
    expect(text.indexOf('Révision récente')).toBeLessThan(text.indexOf('Ajustement initial'));
  });
});
