import { Component } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { permissionGuard } from '../../core/auth/auth.guards';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { BrandItem, CategoryItem } from '../../core/catalog/catalog.api';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { ToastService } from '../../core/toast/toast';
import { ProductFormComponent } from './product-form';

@Component({ selector: 'app-pf-stub', template: '<p>OK</p>' })
class PfStubComponent {}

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

const CATEGORIES: CategoryItem[] = [
  {
    id: 10,
    name: 'Bières',
    code: 'BIE',
    packaging_type: 'CRATE',
    pack_label: 'Casier',
    sells_half_pack: true,
    allow_mixed_packaging: false,
    is_active: true,
    product_count: 2,
    subcategory_count: 1,
  },
  {
    id: 20,
    name: 'Jus',
    code: 'JUS',
    packaging_type: 'CARTON',
    pack_label: 'Carton',
    sells_half_pack: false,
    allow_mixed_packaging: true,
    is_active: true,
    product_count: 1,
    subcategory_count: 1,
  },
  {
    id: 30,
    name: 'Eaux',
    code: 'EAU',
    packaging_type: 'CARTON',
    pack_label: 'Carton',
    sells_half_pack: false,
    allow_mixed_packaging: false,
    is_active: true,
    product_count: 1,
    subcategory_count: 1,
  },
];

const BRANDS: BrandItem[] = [
  { id: 1, name: 'Brasseries', is_active: true, product_count: 3 },
  { id: 2, name: 'Ancienne Marque', is_active: false, product_count: 1 },
];

describe('Formulaire Produit (Mission 06 — C2)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ProductFormComponent, PfStubComponent],
      providers: [
        provideRouter([
          { path: '', component: PfStubComponent },
          { path: 'catalogue/produits', component: PfStubComponent },
          {
            path: 'catalogue/produits/nouveau',
            canActivate: [permissionGuard('products.manage')],
            component: ProductFormComponent,
          },
          {
            path: 'catalogue/produits/:id/modifier',
            canActivate: [permissionGuard('products.manage')],
            component: ProductFormComponent,
          },
          { path: 'catalogue/produits/:id', component: PfStubComponent },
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
    auth.setCsrfToken('csrf-c2');
  });

  afterEach(() => {
    vi.useRealTimers();
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  function flushOptions(): void {
    http.expectOne((r) => r.url === `${API}/catalog/categories/`).flush(CATEGORIES);
    http.expectOne((r) => r.url === `${API}/catalog/brands/`).flush({
      count: 2,
      page: 1,
      page_size: 100,
      results: BRANDS,
    });
  }

  it('refuse l accès sans products.manage', async () => {
    auth.login({ identifier: 'lecteur', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: VIEW_USER, csrfToken: 'tok' });

    await router.navigateByUrl('/catalogue/produits/nouveau');
    expect(router.url).toBe('/');
  });

  it('adapte les champs selon casier vs carton et conditionnements mixtes, et valide les règles', () => {
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    flushOptions();
    fixture.detectChanges();

    const catSelect: HTMLSelectElement = fixture.nativeElement.querySelector('#prod-category');
    catSelect.value = '10'; // Casier
    catSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Bouteilles par casier *');
    expect(fixture.nativeElement.querySelector('#prod-sale-half')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#prod-packaging')?.tagName).not.toBe('SELECT');

    const emptyReturnCb: HTMLInputElement = fixture.nativeElement.querySelector('#prod-empty-return');
    expect(emptyReturnCb.checked).toBe(true);

    // Nombre impair pour un casier
    const unitsInput: HTMLInputElement = fixture.nativeElement.querySelector('#prod-units');
    unitsInput.value = '11';
    unitsInput.dispatchEvent(new Event('input'));
    unitsInput.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('pair');

    // Passage sur catégorie mixte (Jus)
    catSelect.value = '20';
    catSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const pkgSelect: HTMLSelectElement | null = fixture.nativeElement.querySelector('#prod-packaging');
    expect(pkgSelect?.tagName).toBe('SELECT');
    expect(emptyReturnCb.checked).toBe(false);

    // Modification manuelle du retour d'emballage conservée lors d'un changement de type
    emptyReturnCb.checked = true;
    emptyReturnCb.dispatchEvent(new Event('change'));
    pkgSelect!.value = 'CARTON';
    pkgSelect!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(emptyReturnCb.checked).toBe(true);
    expect(fixture.nativeElement.querySelector('#prod-sale-half')).toBeNull();
  });

  it('gère l aperçu de sous-catégorie (400ms, périmé ignoré), avertissement prix et création', () => {
    vi.useFakeTimers();
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    flushOptions();
    fixture.detectChanges();

    const nameEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-name');
    const brandEl: HTMLSelectElement = fixture.nativeElement.querySelector('#prod-brand');
    const catEl: HTMLSelectElement = fixture.nativeElement.querySelector('#prod-category');
    const volEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-volume');
    const unitsEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-units');
    const purchEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-purchase-price');
    const salePackEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-sale-pack');
    const saleHalfEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-sale-half');
    const saleUnitEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-sale-unit');

    nameEl.value = '33 Export';
    nameEl.dispatchEvent(new Event('input'));
    brandEl.value = '1';
    brandEl.dispatchEvent(new Event('change'));
    catEl.value = '10';
    catEl.dispatchEvent(new Event('change'));
    volEl.value = '150';
    volEl.dispatchEvent(new Event('input'));
    unitsEl.value = '12';
    unitsEl.dispatchEvent(new Event('input'));
    purchEl.value = '7000';
    purchEl.dispatchEvent(new Event('input'));
    salePackEl.value = '6000';
    salePackEl.dispatchEvent(new Event('input'));
    saleHalfEl.value = '3100';
    saleHalfEl.dispatchEvent(new Event('input'));
    saleUnitEl.value = '550';
    saleUnitEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('1,5 L');
    expect(fixture.nativeElement.textContent).toContain(
      "Le prix de vente est inférieur au prix d'achat.",
    );

    vi.advanceTimersByTime(400);
    const prev1 = http.expectOne((r) => r.url === `${API}/catalog/subcategory-preview/`);

    salePackEl.value = '6500';
    salePackEl.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(400);
    const prev2 = http.expectOne((r) => r.url === `${API}/catalog/subcategory-preview/`);

    // Requête précédente annulée par switchMap lors d'une nouvelle frappe
    expect(prev1.cancelled).toBe(true);
    expect(fixture.nativeElement.textContent).not.toContain('Ancienne périmée');

    // Réponse courante appliquée
    prev2.flush({ name: 'Casier 65 cl', exists: false, id: null });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Casier 65 cl');
    expect(fixture.nativeElement.textContent).toContain('sera créée');

    fixture.nativeElement.querySelector('button[type="submit"]').click();
    const postReq = http.expectOne(`${API}/catalog/products/`);
    expect(postReq.request.body).toEqual({
      name: '33 Export',
      brand: 1,
      volume_cl: 150,
      category: 10,
      units_per_pack: 12,
      purchase_price_pack: 7000,
      sale_price_pack: 6500,
      sale_price_half_pack: 3100,
      sale_price_unit: 550,
      empty_return_required: true,
    });
    postReq.flush(
      {
        id: 55,
        reference: 'BIE-0055',
        name: '33 Export',
        brand: 1,
        category: 10,
        packaging_type: 'CRATE',
        units_per_pack: 12,
        purchase_price_pack: 7000,
        sale_price_pack: 6500,
        sale_price_half_pack: 3100,
        sale_price_unit: 550,
        is_active: true,
      },
      { status: 201, statusText: 'Created' },
    );
    expect(toast.toasts().some((t) => t.message === 'Produit créé.')).toBe(true);
  });

  it('gère l édition, la confirmation de changement de sous-catégorie, PATCH partiel et les erreurs serveur', async () => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ProductFormComponent, PfStubComponent],
      providers: [
        provideRouter([
          { path: 'catalogue/produits/:id/modifier', component: ProductFormComponent },
          { path: 'catalogue/produits/:id', component: PfStubComponent },
          { path: '**', redirectTo: '' },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: '7' }) } },
        },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    auth.setCsrfToken('csrf-c2-edit');
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    flushOptions();
    http.expectOne(`${API}/catalog/products/7/`).flush({
      id: 7,
      reference: 'BIE-0007',
      name: 'Beaufort',
      brand: { id: 2, name: 'Ancienne Marque', is_active: false },
      volume_cl: 65,
      category: {
        id: 10,
        name: 'Bières',
        code: 'BIE',
        packaging_type: 'CRATE',
        pack_label: 'Casier',
        sells_half_pack: true,
        allow_mixed_packaging: false,
      },
      subcategory: { id: 1, name: 'Ancienne sous-cat' },
      packaging_type: 'CRATE',
      pack_label: 'Casier',
      sells_half_pack: true,
      empty_return_required: true,
      units_per_pack: 12,
      purchase_price_pack: 5000,
      sale_price_pack: 6000,
      sale_price_half_pack: 3200,
      sale_price_unit: 550,
      is_active: true,
    });
    vi.advanceTimersByTime(400);
    http.expectOne((r) => r.url === `${API}/catalog/subcategory-preview/`).flush({
      name: 'Ancienne sous-cat',
      exists: true,
      id: 1,
    });
    fixture.detectChanges();

    // Catégorie et conditionnement verrouillés, marque inactive présente
    expect(fixture.nativeElement.textContent).toContain('Non modifiable');
    expect(fixture.nativeElement.textContent).toContain('Ancienne Marque (inactive)');

    const salePackEl: HTMLInputElement = fixture.nativeElement.querySelector('#prod-sale-pack');
    salePackEl.value = '7500';
    salePackEl.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(400);
    http.expectOne((r) => r.url === `${API}/catalog/subcategory-preview/`).flush({
      name: 'Nouvelle sous-cat',
      exists: true,
      id: 2,
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Ce produit passera de Ancienne sous-cat à Nouvelle sous-cat',
    );

    // Soumission -> demande confirmation
    fixture.nativeElement.querySelector('button[type="submit"]').click();
    fixture.detectChanges();
    const confirmBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Confirmer') as HTMLButtonElement;
    confirmBtn.click();

    const patchReq = http.expectOne(`${API}/catalog/products/7/`);
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ sale_price_pack: 7500 });
    expect('category' in patchReq.request.body).toBe(false);
    expect('packaging_type' in patchReq.request.body).toBe(false);
    expect('reference' in patchReq.request.body).toBe(false);

    patchReq.flush(
      {
        code: 'validation_error',
        message: 'Erreur de validation',
        errors: { name: ['Nom déjà utilisé'] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nom déjà utilisé');
  });
});
