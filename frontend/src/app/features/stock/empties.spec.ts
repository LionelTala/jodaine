import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { permissionGuard } from '../../core/auth/auth.guards';
import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { NAV_CONFIG, NavGroup, NavItem } from '../../core/navigation/nav.config';
import { ToastService } from '../../core/toast/toast';
import { EmptiesContainersComponent } from './empties-containers';
import { EmptiesCountsComponent } from './empties-counts';
import { EmptiesLevelsComponent } from './empties-levels';
import { EmptiesMovementsComponent } from './empties-movements';

const API = 'http://api.local/api/v1';

describe('Emballages vides (Mission 06 — S6)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [
        EmptiesLevelsComponent,
        EmptiesMovementsComponent,
        EmptiesCountsComponent,
        EmptiesContainersComponent,
      ],
      providers: [
        provideRouter([
          { path: 'login', component: EmptiesLevelsComponent },
          {
            path: 'stock/emballages',
            canActivate: [permissionGuard('stock.empties_view')],
            component: EmptiesLevelsComponent,
          },
          {
            path: 'stock/emballages/mouvements',
            canActivate: [permissionGuard('stock.empties_view')],
            component: EmptiesMovementsComponent,
          },
          {
            path: 'stock/emballages/comptages',
            canActivate: [permissionGuard('stock.empties_view')],
            component: EmptiesCountsComponent,
          },
          {
            path: 'stock/emballages/types',
            canActivate: [permissionGuard('stock.empties_view')],
            component: EmptiesContainersComponent,
          },
        ]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({}) },
            queryParamMap: of(convertToParamMap({})),
          },
        },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    auth.setCsrfToken('csrf-s6');
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('navigation et guard : rubrique Emballages vides et blocage sans stock.empties_view', async () => {
    const stockGroup = NAV_CONFIG.groups.find((g: NavGroup) => g.label === 'Stock');
    const emptiesNav = stockGroup?.items.find((i: NavItem) => i.route === '/stock/emballages');
    expect(emptiesNav).toBeDefined();
    expect(emptiesNav?.label).toBe('Emballages vides');
    expect(emptiesNav?.permission).toBe('stock.empties_view');

    auth.markAppInitialized();
    vi.spyOn(auth, 'hasPermission').mockReturnValue(false);
    const router = TestBed.inject(Router);
    const navPromise = router.navigateByUrl('/stock/emballages');
    http.match(`${API}/auth/me/`).forEach((req) => req.flush({ detail: 'Non authentifié' }, { status: 401, statusText: 'Unauthorized' }));
    await navPromise;
    expect(router.url).toContain('/login');
  });

  it('soldes : affiche cartes serveur, barre d onglets, menu selon stock.empties_manage, charges utiles, casse/ajustement et toast comptage', () => {
    vi.spyOn(auth, 'hasPermission').mockImplementation(
      (perm: string) => perm === 'stock.empties_manage',
    );

    const fixture = TestBed.createComponent(EmptiesLevelsComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/stock/empties/summary/`).flush({
      container_types: 2,
      total_bottles: 48,
      counts_with_variance_last_30_days: 1,
    });
    http.expectOne((r) => r.url.startsWith(`${API}/stock/empties/levels/`)).flush({
      count: 1,
      page: 1,
      page_size: 10,
      results: [
        {
          container: { id: 10, name: 'Bouteille 65cl Brasseries', is_active: true },
          products: [
            { id: 1, name: 'Castel 65cl', empty_return_required: true },
            { id: 2, name: '33 Export 65cl', empty_return_required: true },
          ],
          bottles: 48,
          last_movement_at: '2026-04-12T10:00:00Z',
        },
      ],
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('Soldes');
    expect(text).toContain('Mouvements');
    expect(text).toContain('Comptages');
    expect(text).toContain('Types de contenant');
    expect(text).toContain('48');
    expect(text).toContain('48 bouteilles vides');
    expect(text).not.toContain('retour client');

    // Ouvrir le menu d'actions et tester Casse sans justification -> erreur
    const actionsBtn: HTMLButtonElement = fixture.nativeElement.querySelector('button.btn-sm');
    actionsBtn.click();
    fixture.detectChanges();

    const breakageMenuBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button.menu-item') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').includes('Casse')) as HTMLButtonElement;
    breakageMenuBtn.click();
    fixture.detectChanges();

    const bottlesInput: HTMLInputElement = fixture.nativeElement.querySelector('#empties-bottles-input');
    bottlesInput.value = '3';
    bottlesInput.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('La justification est obligatoire.');

    const reasonInput: HTMLTextAreaElement = fixture.nativeElement.querySelector('#empties-reason-input');
    reasonInput.value = 'Chute caisse';
    reasonInput.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));

    const postBreak = http.expectOne(`${API}/stock/empties/breakage/`);
    expect(postBreak.request.method).toBe('POST');
    expect(postBreak.request.body).toEqual({
      container: 10,
      bottles: 3,
      reason: 'Chute caisse',
    });
    postBreak.flush({ id: 91 });

    http.expectOne(`${API}/stock/empties/summary/`).flush({
      container_types: 2,
      total_bottles: 45,
      counts_with_variance_last_30_days: 1,
    });
    http.expectOne((r) => r.url.startsWith(`${API}/stock/empties/levels/`)).flush({
      count: 1,
      page: 1,
      page_size: 10,
      results: [
        {
          container: { id: 10, name: 'Bouteille 65cl Brasseries', is_active: true },
          products: [],
          bottles: 45,
          last_movement_at: null,
        },
      ],
    });
    fixture.detectChanges();

    // Tester Comptage avec écart -> toast avertissement avec libellé et ajustement
    const actionsBtn2: HTMLButtonElement = fixture.nativeElement.querySelector('button.btn-sm');
    actionsBtn2.click();
    fixture.detectChanges();
    const countMenuBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button.menu-item') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').includes('Compter les vides')) as HTMLButtonElement;
    countMenuBtn.click();
    fixture.detectChanges();

    const cntInput: HTMLInputElement = fixture.nativeElement.querySelector('#empties-bottles-input');
    cntInput.value = '40';
    cntInput.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));

    const postCount = http.expectOne(`${API}/stock/empties/counts/`);
    expect(postCount.request.method).toBe('POST');
    expect(postCount.request.body).toEqual({ container: 10, counted_bottles: 40 });
    postCount.flush({
      id: 77,
      container: { id: 10, name: 'Bouteille 65cl Brasseries' },
      theoretical_bottles: 45,
      counted_bottles: 40,
      variance_bottles: -5,
      variance_label: '5 bouteilles en moins',
      movement: 302,
      counted_by: 'Paul',
      counted_at: '2026-04-12T12:00:00Z',
    });

    http.expectOne(`${API}/stock/empties/summary/`).flush({
      container_types: 2,
      total_bottles: 40,
      counts_with_variance_last_30_days: 2,
    });
    http.expectOne((r) => r.url.startsWith(`${API}/stock/empties/levels/`)).flush({
      count: 0,
      page: 1,
      page_size: 10,
      results: [],
    });
    fixture.detectChanges();

    const toasts = toast.toasts();
    expect(toasts.some((t) => t.message.includes('Écart constaté : 5 bouteilles en moins. Un ajustement a été enregistré.'))).toBe(true);
  });

  it('mouvements : affiche filtres, signe, origines, mention Corrigé et action Corriger avec motif', () => {
    vi.spyOn(auth, 'hasPermission').mockImplementation(
      (perm: string) => perm === 'stock.empties_manage',
    );

    const fixture = TestBed.createComponent(EmptiesMovementsComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/stock/empties/containers/`).flush([]);
    http.expectOne((r) => r.url.startsWith(`${API}/stock/empties/movements/`)).flush({
      count: 2,
      page: 1,
      page_size: 10,
      results: [
        {
          id: 1,
          created_at: '2026-04-12T08:00:00Z',
          kind: 'RETURN_FROM_CLIENT',
          kind_label: 'Retour client',
          container: { id: 10, name: '65cl' },
          product: { id: 5, name: 'Castel 65cl' },
          bottles_delta: 12,
          balance_after: 12,
          reason: null,
          source_type: 'RETURN_FROM_CLIENT',
          source_id: 100,
          reverses: null,
          reversed_by: 2,
          created_by: { id: 1, username: 'ops', display_name: 'Paul' },
        },
        {
          id: 2,
          created_at: '2026-04-12T09:00:00Z',
          kind: 'BREAKAGE',
          kind_label: 'Casse',
          container: { id: 10, name: '65cl' },
          product: null,
          bottles_delta: -3,
          balance_after: 9,
          reason: 'Casse dépôt',
          source_type: 'empty_count',
          source_id: 55,
          reverses: null,
          reversed_by: null,
          created_by: { id: 1, username: 'ops', display_name: 'Paul' },
        },
      ],
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('+ 12 bouteilles vides');
    expect(text).toContain('− 3 bouteilles vides');
    expect(text).toContain('Retour client — Castel 65cl');
    expect(text).toContain('Comptage n° 55');
    expect(text).toContain('Corrigé');
    expect(text).toContain('Corriger');

    const fixBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button.btn-sm') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Corriger') as HTMLButtonElement;
    fixBtn.click();
    fixture.detectChanges();

    const revReason: HTMLTextAreaElement = fixture.nativeElement.querySelector('#reverse-reason-input');
    revReason.value = 'Erreur de saisie';
    revReason.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));

    const postRev = http.expectOne(`${API}/stock/empties/movements/2/reverse/`);
    expect(postRev.request.method).toBe('POST');
    expect(postRev.request.body).toEqual({ reason: 'Erreur de saisie' });
    postRev.flush({ id: 3 });

    http.expectOne((r) => r.url.startsWith(`${API}/stock/empties/movements/`)).flush({
      count: 0,
      page: 1,
      page_size: 10,
      results: [],
    });
    fixture.detectChanges();
  });

  it('comptages : filtre d écarts, pastilles et libellés', () => {
    vi.spyOn(auth, 'hasPermission').mockReturnValue(false);

    const fixture = TestBed.createComponent(EmptiesCountsComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/stock/empties/containers/`).flush([]);
    http.expectOne((r) => r.url.startsWith(`${API}/stock/empties/counts/`)).flush({
      count: 1,
      page: 1,
      page_size: 10,
      results: [
        {
          id: 11,
          container: { id: 10, name: '65cl' },
          theoretical_bottles: 20,
          counted_bottles: 24,
          variance_bottles: 4,
          variance_label: '4 bouteilles en plus',
          justification: 'Retour non pointé',
          movement: 88,
          counted_by: { id: 1, username: 'aud', display_name: 'Claire' },
          counted_at: '2026-04-12T11:00:00Z',
        },
      ],
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('4 bouteilles en plus');
    expect(fixture.nativeElement.textContent).toContain('Ajustement n° 88');

    const toggle: HTMLInputElement = fixture.nativeElement.querySelector('#cnt-variance-toggle');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const filteredReq = http.expectOne((r) =>
      r.url.startsWith(`${API}/stock/empties/counts/`) && r.params.get('with_variance') === 'true',
    );
    filteredReq.flush({ count: 0, page: 1, page_size: 10, results: [] });
    fixture.detectChanges();
  });

  it('types : création, renommage, désactivation avec confirmation, regroupement avec filtre empty_return_required et lecture seule', async () => {
    vi.spyOn(auth, 'hasPermission').mockReturnValue(false);
    const roFixture = TestBed.createComponent(EmptiesContainersComponent);
    roFixture.detectChanges();
    http.expectOne(`${API}/stock/empties/containers/`).flush([
      {
        id: 1,
        name: '65cl',
        is_active: true,
        products: [{ id: 10, name: 'Castel 65cl' }],
      },
    ]);
    roFixture.detectChanges();
    expect(roFixture.nativeElement.textContent).not.toContain('Nouveau type de contenant');
    roFixture.destroy();

    vi.spyOn(auth, 'hasPermission').mockImplementation(
      (perm: string) => perm === 'stock.empties_manage',
    );
    const fixture = TestBed.createComponent(EmptiesContainersComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/stock/empties/containers/`).flush([
      {
        id: 1,
        name: '65cl',
        is_active: true,
        products: [],
      },
    ]);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Regroupez les produits dont les bouteilles vides sont interchangeables (même brasserie, même contenance).',
    );

    const createBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Nouveau type de contenant') as HTMLButtonElement;
    createBtn.click();
    fixture.detectChanges();

    const nameInput: HTMLInputElement = fixture.nativeElement.querySelector('#container-create-name');
    nameInput.value = '33cl Consigne';
    nameInput.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));

    const postCreate = http.expectOne(`${API}/stock/empties/containers/`);
    expect(postCreate.request.method).toBe('POST');
    expect(postCreate.request.body).toEqual({ name: '33cl Consigne' });
    postCreate.flush({ id: 2, name: '33cl Consigne', is_active: true, products: [] });

    http.expectOne(`${API}/stock/empties/containers/`).flush([
      { id: 1, name: '65cl', is_active: true, products: [{ id: 10, name: 'Castel 65cl' }] },
      { id: 2, name: '33cl Consigne', is_active: true, products: [] },
    ]);
    fixture.detectChanges();

    // Renommer le contenant #1
    const renameBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Renommer') as HTMLButtonElement;
    renameBtn.click();
    fixture.detectChanges();

    const renameInput: HTMLInputElement = fixture.nativeElement.querySelector('#container-rename-name');
    renameInput.value = '65cl Verre';
    renameInput.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));

    const patchRen = http.expectOne(`${API}/stock/empties/containers/1/`);
    expect(patchRen.request.method).toBe('PATCH');
    expect(patchRen.request.body).toEqual({ name: '65cl Verre' });
    patchRen.flush({ id: 1, name: '65cl Verre', is_active: true, products: [] });
    http.expectOne(`${API}/stock/empties/containers/`).flush([
      { id: 1, name: '65cl Verre', is_active: true, products: [] },
    ]);
    fixture.detectChanges();
    const deactBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Désactiver') as HTMLButtonElement;
    deactBtn.click();
    fixture.detectChanges();

    const confirmDeactBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Confirmer la désactivation') as HTMLButtonElement;
    confirmDeactBtn.click();
    const patchDeact = http.expectOne(`${API}/stock/empties/containers/1/`);
    expect(patchDeact.request.method).toBe('PATCH');
    expect(patchDeact.request.body).toEqual({ is_active: false });
    patchDeact.flush({ id: 1, name: '65cl Verre', is_active: false, products: [] });
    http.expectOne(`${API}/stock/empties/containers/`).flush([
      { id: 1, name: '65cl Verre', is_active: false, products: [] },
    ]);
    fixture.detectChanges();

    const assignBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Regrouper des produits') as HTMLButtonElement;
    assignBtn.click();
    fixture.detectChanges();

    const searchInput: HTMLInputElement = fixture.nativeElement.querySelector('#assign-product-search');
    searchInput.value = 'Cas';
    searchInput.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350));
    fixture.detectChanges();

    const prodReq = http.expectOne((r) => r.url.startsWith(`${API}/catalog/products/`));
    prodReq.flush({
      results: [
        { id: 10, name: 'Castel Casier', empty_return_required: true },
        { id: 11, name: 'Carton Jus', empty_return_required: false },
      ],
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Castel Casier');
    expect(fixture.nativeElement.textContent).not.toContain('Carton Jus');

    const checkboxes = fixture.nativeElement.querySelectorAll('.product-checklist input[type="checkbox"]') as NodeListOf<HTMLInputElement>;
    checkboxes[0].checked = true;
    checkboxes[0].dispatchEvent(new Event('change'));
    fixture.detectChanges();

    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));
    const postAssign = http.expectOne(`${API}/stock/empties/containers/1/assign/`);
    expect(postAssign.request.method).toBe('POST');
    expect(postAssign.request.body).toEqual({ products: [10] });
    postAssign.flush(
      {
        detail: 'Certains produits ne peuvent pas être regroupés.',
        errors: { products: ['Ce type de contenant a déjà des mouvements.'] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Castel Casier : Ce type de contenant a déjà des mouvements.',
    );
  });
});
