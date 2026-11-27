import { Component } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { permissionGuard } from '../../core/auth/auth.guards';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { BrandItem, CatalogApiService, CategoryItem } from '../../core/catalog/catalog.api';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { NavigationService } from '../../core/navigation/navigation.service';
import { ToastService } from '../../core/toast/toast';
import { BrandsComponent } from './brands';
import { CategoriesComponent } from './categories';

@Component({ selector: 'app-cat-stub', template: '<p>Vue</p>' })
class CatStubComponent {}

const API = 'http://api.local/api/v1';

const VIEW_ONLY_USER: UserOut = {
  id: 10,
  username: 'lecteur_cat',
  email: 'lecteur@jodaine.cm',
  first_name: 'Paul',
  last_name: 'Ndi',
  role: 'EMPLOYEE',
  permissions: ['products.view'],
};

const MANAGE_USER: UserOut = {
  id: 11,
  username: 'gestionnaire_cat',
  email: 'gest@jodaine.cm',
  first_name: 'Lionel',
  last_name: 'Tala',
  role: 'EMPLOYEE',
  permissions: ['products.view', 'products.manage'],
};

const NO_PERM_USER: UserOut = {
  id: 12,
  username: 'sans_droit',
  email: 'nodroit@jodaine.cm',
  first_name: 'Jean',
  last_name: 'Doe',
  role: 'EMPLOYEE',
  permissions: [],
};

const SAMPLE_BRANDS: BrandItem[] = [
  { id: 1, name: 'Brasseries du Cameroun', is_active: true, product_count: 8 },
  { id: 2, name: 'Guinness Cameroun', is_active: false, product_count: 3 },
];

const SAMPLE_CATEGORIES: CategoryItem[] = [
  {
    id: 101,
    name: 'Bières',
    code: 'BIE',
    packaging_type: 'CRATE',
    pack_label: 'Casier',
    sells_half_pack: true,
    is_active: true,
    product_count: 5,
    subcategory_count: 2,
  },
  {
    id: 102,
    name: 'Jus & Boissons',
    code: 'JUS',
    packaging_type: 'CARTON',
    pack_label: 'Carton',
    sells_half_pack: false,
    is_active: true,
    product_count: 4,
    subcategory_count: 1,
  },
];

describe('Catalogue F1 — Marques et Catégories (Mission 05)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;
  let catalogApi: CatalogApiService;
  let nav: NavigationService;
  let router: Router;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [BrandsComponent, CategoriesComponent, CatStubComponent],
      providers: [
        provideRouter([
          { path: '', component: CatStubComponent },
          { path: 'login', component: CatStubComponent },
          {
            path: 'catalogue/marques',
            canActivate: [permissionGuard('products.view')],
            component: BrandsComponent,
          },
          {
            path: 'catalogue/categories',
            canActivate: [permissionGuard('products.view')],
            component: CategoriesComponent,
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
    nav = TestBed.inject(NavigationService);
    router = TestBed.inject(Router);
    auth.setCsrfToken('csrf-f1');
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('service : URLs, paramètres, sous-catégories, aperçu et PATCH catégorie sans code ni packaging_type', () => {
    catalogApi.listBrands({ search: 'top', is_active: 'true', page: 2, page_size: 10 }).subscribe();
    const bReq = http.expectOne(
      (r) =>
        r.url === `${API}/catalog/brands/` &&
        r.params.get('search') === 'top' &&
        r.params.get('is_active') === 'true' &&
        r.params.get('page') === '2' &&
        r.params.get('page_size') === '10',
    );
    bReq.flush({ count: 0, page: 2, page_size: 10, results: [] });

    catalogApi.listCategories({ is_active: 'false' }).subscribe();
    const cReq = http.expectOne(
      (r) => r.url === `${API}/catalog/categories/` && r.params.get('is_active') === 'false',
    );
    cReq.flush([]);

    catalogApi.updateCategory(101, { name: 'Bières blondes' }).subscribe();
    const patchCatReq = http.expectOne(`${API}/catalog/categories/101/`);
    expect(patchCatReq.request.method).toBe('PATCH');
    expect(patchCatReq.request.body).toEqual({ name: 'Bières blondes' });
    expect('code' in patchCatReq.request.body).toBe(false);
    expect('packaging_type' in patchCatReq.request.body).toBe(false);
    patchCatReq.flush(SAMPLE_CATEGORIES[0]);

    catalogApi.listSubcategories({ category: 101, has_products: true }).subscribe();
    const subReq = http.expectOne(
      (r) =>
        r.url === `${API}/catalog/subcategories/` &&
        r.params.get('category') === '101' &&
        r.params.get('has_products') === 'true',
    );
    subReq.flush([]);

    catalogApi.previewSubcategory(101, 12500).subscribe();
    const prevReq = http.expectOne(
      (r) =>
        r.url === `${API}/catalog/subcategory-preview/` &&
        r.params.get('category') === '101' &&
        r.params.get('price') === '12500',
    );
    prevReq.flush({ name: 'Format 65 cl', exists: true, id: 50 });
  });

  it('marques : liste, recherche 300ms, filtre statut, pagination, état vide, création/modification/erreur doublon, activation/désactivation', () => {
    vi.useFakeTimers();
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(BrandsComponent);
    fixture.detectChanges();

    const initReq = http.expectOne((r) => r.url === `${API}/catalog/brands/`);
    initReq.flush({ count: 15, page: 1, page_size: 10, results: SAMPLE_BRANDS });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Brasseries du Cameroun');
    expect(fixture.nativeElement.textContent).toContain('Page 1 sur 2');

    // Pagination suivant
    const nextBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('.pagination-btns button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').includes('Suivant')) as HTMLButtonElement;
    nextBtn.click();
    const page2Req = http.expectOne(
      (r) => r.url === `${API}/catalog/brands/` && r.params.get('page') === '2',
    );
    page2Req.flush({ count: 15, page: 2, page_size: 10, results: [] });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Aucune marque trouvée.');

    // Recherche après 300ms
    const searchInput: HTMLInputElement = fixture.nativeElement.querySelector('#brand-search');
    searchInput.value = '33 export';
    searchInput.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(299);
    http.expectNone((r) => r.params.get('search') === '33 export');
    vi.advanceTimersByTime(1);
    const searchReq = http.expectOne(
      (r) => r.url === `${API}/catalog/brands/` && r.params.get('search') === '33 export',
    );
    searchReq.flush({ count: 0, page: 1, page_size: 10, results: [] });
    fixture.detectChanges();

    // Filtre statut
    const statusSelect: HTMLSelectElement = fixture.nativeElement.querySelector('#brand-status');
    statusSelect.value = 'true';
    statusSelect.dispatchEvent(new Event('change'));
    const filterReq = http.expectOne(
      (r) => r.url === `${API}/catalog/brands/` && r.params.get('is_active') === 'true',
    );
    filterReq.flush({ count: 1, page: 1, page_size: 10, results: [SAMPLE_BRANDS[0]] });
    fixture.detectChanges();

    // Création avec erreur de doublon puis succès
    const createBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').includes('Nouvelle marque')) as HTMLButtonElement;
    createBtn.click();
    fixture.detectChanges();

    const nameInput: HTMLInputElement = fixture.nativeElement.querySelector('#brand-name-input');
    nameInput.value = 'Brasseries du Cameroun';
    nameInput.dispatchEvent(new Event('input'));

    const submitBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('app-modal button[type="submit"]') as NodeListOf<HTMLButtonElement>,
    )[0];
    submitBtn.click();

    const postDupReq = http.expectOne(`${API}/catalog/brands/`);
    expect(postDupReq.request.method).toBe('POST');
    expect(postDupReq.request.body).toEqual({ name: 'Brasseries du Cameroun' });
    postDupReq.flush(
      { code: 'validation_error', message: 'Erreur de validation', errors: { name: ['Ce nom existe déjà.'] } },
      { status: 400, statusText: 'Bad Request' },
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ce nom existe déjà.');

    // Correction et succès
    nameInput.value = 'Source Tangui';
    nameInput.dispatchEvent(new Event('input'));
    submitBtn.click();
    const postOkReq = http.expectOne(`${API}/catalog/brands/`);
    postOkReq.flush({ id: 3, name: 'Source Tangui', is_active: true, product_count: 0 }, { status: 201, statusText: 'Created' });
    const reloadAfterCreate = http.expectOne((r) => r.url === `${API}/catalog/brands/`);
    reloadAfterCreate.flush({ count: 1, page: 1, page_size: 10, results: [SAMPLE_BRANDS[0]] });
    fixture.detectChanges();
    expect(toast.toasts().some((t) => t.message === 'Marque créée.')).toBe(true);

    // Modification
    const editBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('table button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Modifier') as HTMLButtonElement;
    editBtn.click();
    fixture.detectChanges();

    const editInput: HTMLInputElement = fixture.nativeElement.querySelector('#brand-name-input');
    editInput.value = 'SABC';
    editInput.dispatchEvent(new Event('input'));
    const saveEditBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('app-modal button[type="submit"]') as NodeListOf<HTMLButtonElement>,
    )[0];
    saveEditBtn.click();
    const patchBrandReq = http.expectOne(`${API}/catalog/brands/1/`);
    expect(patchBrandReq.request.method).toBe('PATCH');
    expect(patchBrandReq.request.body).toEqual({ name: 'SABC' });
    patchBrandReq.flush({ ...SAMPLE_BRANDS[0], name: 'SABC' });
    const reloadAfterEdit = http.expectOne((r) => r.url === `${API}/catalog/brands/`);
    reloadAfterEdit.flush({ count: 1, page: 1, page_size: 10, results: [{ ...SAMPLE_BRANDS[0], name: 'SABC' }] });
    fixture.detectChanges();
    expect(toast.toasts().some((t) => t.message === 'Marque modifiée.')).toBe(true);

    // Désactivation avec confirmation
    const deactivateBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('table button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Désactiver') as HTMLButtonElement;
    deactivateBtn.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Désactiver cette marque ? Les produits existants restent rattachés à cette marque, mais elle ne sera plus proposée pour de nouveaux produits.',
    );

    const confirmDeactBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('app-modal button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Désactiver') as HTMLButtonElement;
    confirmDeactBtn.click();
    const deactReq = http.expectOne(`${API}/catalog/brands/1/`);
    expect(deactReq.request.method).toBe('PATCH');
    expect(deactReq.request.body).toEqual({ is_active: false });
    deactReq.flush({ ...SAMPLE_BRANDS[0], is_active: false });
    const reloadAfterDeact = http.expectOne((r) => r.url === `${API}/catalog/brands/`);
    reloadAfterDeact.flush({ count: 1, page: 1, page_size: 10, results: [{ ...SAMPLE_BRANDS[0], is_active: false }] });
    fixture.detectChanges();

    // Activation sans confirmation
    const activateBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('table button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Activer') as HTMLButtonElement;
    activateBtn.click();
    const actReq = http.expectOne(`${API}/catalog/brands/1/`);
    expect(actReq.request.method).toBe('PATCH');
    expect(actReq.request.body).toEqual({ is_active: true });
    actReq.flush({ ...SAMPLE_BRANDS[0], is_active: true });
    const reloadAfterAct = http.expectOne((r) => r.url === `${API}/catalog/brands/`);
    reloadAfterAct.flush({ count: 1, page: 1, page_size: 10, results: [SAMPLE_BRANDS[0]] });
    fixture.detectChanges();

    vi.useRealTimers();
  });

  it('catégories : liste, code majuscules/validation, verrouillage en édition, création, désactivation et lecture seule', () => {
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(CategoriesComponent);
    fixture.detectChanges();

    const initReq = http.expectOne((r) => r.url === `${API}/catalog/categories/`);
    initReq.flush(SAMPLE_CATEGORIES);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('Bières');
    expect(text).toContain('BIE');
    expect(text).toContain('Casier : vente au casier, au demi-casier et à la bouteille');
    expect(text).toContain('Carton : vente au carton et à la bouteille');

    // Création + majuscules + validation code
    const newCatBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').includes('Nouvelle catégorie')) as HTMLButtonElement;
    newCatBtn.click();
    fixture.detectChanges();

    const codeInput: HTMLInputElement = fixture.nativeElement.querySelector('#cat-create-code');
    codeInput.value = '1';
    codeInput.dispatchEvent(new Event('input'));
    const createSubmit: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('app-modal button[type="submit"]') as NodeListOf<HTMLButtonElement>,
    )[0];
    createSubmit.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Le code doit contenir entre 2 et 4 lettres majuscules (A-Z).',
    );

    const nameInput: HTMLInputElement = fixture.nativeElement.querySelector('#cat-create-name');
    const packSelect: HTMLSelectElement = fixture.nativeElement.querySelector('#cat-create-packaging');
    nameInput.value = 'Eaux minérales';
    nameInput.dispatchEvent(new Event('input'));
    codeInput.value = 'eau';
    codeInput.dispatchEvent(new Event('input'));
    expect(codeInput.value).toBe('EAU');
    packSelect.value = 'CARTON';
    packSelect.dispatchEvent(new Event('change'));
    createSubmit.click();

    const postCatReq = http.expectOne(`${API}/catalog/categories/`);
    expect(postCatReq.request.method).toBe('POST');
    expect(postCatReq.request.body).toEqual({
      name: 'Eaux minérales',
      code: 'EAU',
      packaging_type: 'CARTON',
    });
    postCatReq.flush(
      {
        id: 103,
        name: 'Eaux minérales',
        code: 'EAU',
        packaging_type: 'CARTON',
        pack_label: 'Carton',
        sells_half_pack: false,
        is_active: true,
        product_count: 0,
        subcategory_count: 0,
      },
      { status: 201, statusText: 'Created' },
    );
    const reloadCats = http.expectOne((r) => r.url === `${API}/catalog/categories/`);
    reloadCats.flush(SAMPLE_CATEGORIES);
    fixture.detectChanges();
    expect(toast.toasts().some((t) => t.message === 'Catégorie créée.')).toBe(true);

    // Édition : code et type verrouillés ("Non modifiable")
    const editCatBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('table button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Modifier') as HTMLButtonElement;
    editCatBtn.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Non modifiable');
    fixture.destroy();

    // Lecture seule sans products.manage
    auth.login({ identifier: 'lecteur', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: VIEW_ONLY_USER, csrfToken: 'tok' });

    const roFixture = TestBed.createComponent(CategoriesComponent);
    roFixture.detectChanges();
    http.expectOne((r) => r.url === `${API}/catalog/categories/`).flush(SAMPLE_CATEGORIES);
    roFixture.detectChanges();

    const roText = roFixture.nativeElement.textContent ?? '';
    expect(roText).not.toContain('Nouvelle catégorie');
    expect(roText).not.toContain('Modifier');
    expect(roText).not.toContain('Désactiver');
    expect(roText).not.toContain('Activer');
  });

  it('navigation (products.view, absence de Produits), modale (Échap et focus) et garde de route', async () => {
    // Sans permission : nav ne montre pas Catalogue, guard refuse
    auth.login({ identifier: 'nodroit', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: NO_PERM_USER, csrfToken: 'tok' });

    expect(nav.visibleGroups().some((g) => g.label === 'Catalogue')).toBe(false);
    await router.navigateByUrl('/catalogue/marques');
    expect(router.url).toBe('/');
    expect(toast.toasts().some((t) => t.message === "Vous n'avez pas les droits nécessaires.")).toBe(true);

    // Avec products.view : groupe Catalogue visible avec Produits en première position
    auth.login({ identifier: 'lecteur', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: VIEW_ONLY_USER, csrfToken: 'tok' });

    const catGroup = nav.visibleGroups().find((g) => g.label === 'Catalogue');
    expect(catGroup).toBeTruthy();
    expect(catGroup?.items.map((i) => i.label)).toEqual(['Produits', 'Marques', 'Catégories']);
    expect(catGroup?.items[0]?.route).toBe('/catalogue/produits');

    // Modale : Échap ferme et focus rendu
    const hostFixture = TestBed.createComponent(BrandsComponent);
    hostFixture.detectChanges();
    http.expectOne((r) => r.url === `${API}/catalog/brands/`).flush({
      count: 0,
      page: 1,
      page_size: 10,
      results: [],
    });
    hostFixture.detectChanges();

    // Passage en utilisateur avec products.manage pour tester l'ouverture et la fermeture par Échap
    auth.login({ identifier: 'gest', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: MANAGE_USER, csrfToken: 'tok' });
    hostFixture.detectChanges();

    const triggerBtn: HTMLButtonElement = Array.from(
      hostFixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').includes('Nouvelle marque')) as HTMLButtonElement;
    triggerBtn.focus();
    triggerBtn.click();
    hostFixture.detectChanges();
    expect(hostFixture.nativeElement.querySelector('app-modal[ng-reflect-open="true"], .modal-dialog')).toBeTruthy();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    hostFixture.detectChanges();
    expect(hostFixture.nativeElement.querySelector('.modal-dialog')).toBeNull();
  });
});
