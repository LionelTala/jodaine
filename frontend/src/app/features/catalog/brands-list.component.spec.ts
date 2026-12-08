import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BrandsComponent } from './brands';
import { BrandItem, CatalogApiService, Paginated } from '../../core/catalog/catalog.api';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/toast/toast';
import { API_BASE_URL } from '../../core/config/api-base-url.token';

const BRANDS: BrandItem[] = [
  { id: 1, name: 'Alpha', is_active: true, product_count: 3 },
  { id: 2, name: 'Beta', is_active: false, product_count: 1 },
];

// count = 15 pour avoir 2 pages (pageSize = 10) → bouton "Suivant" actif
const PAGE: Paginated<BrandItem> = {
  count: 15,
  page: 1,
  page_size: 10,
  results: BRANDS,
};

/** Convertit un Record<string,string> en objet compatible ParamMap. */
function asParamMap(params: Record<string, string>) {
  return {
    get: (key: string) => params[key] ?? null,
    has: (key: string) => key in params,
    getAll: (key: string) => (key in params ? [params[key]] : []),
    keys: Object.keys(params),
  };
}

class CatalogApiMock {
  listBrands = vi.fn((_query: unknown) => of(PAGE));
  createBrand = vi.fn(() => of(BRANDS[0]));
  updateBrand = vi.fn(() => of({ ...BRANDS[0], is_active: false }));
}

describe('BrandsComponent — Lot 1 (une seule requête par action)', () => {
  let fixture: ComponentFixture<BrandsComponent>;
  let catalogApi: CatalogApiMock;
  let router: Router;
  let paramSubject: BehaviorSubject<ReturnType<typeof asParamMap>>;
  let navigateSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    catalogApi = new CatalogApiMock();
    paramSubject = new BehaviorSubject(asParamMap({}));

    await TestBed.configureTestingModule({
      imports: [BrandsComponent],
      providers: [
        provideRouter([]),
        { provide: API_BASE_URL, useValue: 'http://api.local/api/v1' },
        { provide: CatalogApiService, useValue: catalogApi },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: paramSubject.asObservable(),
            snapshot: { queryParamMap: asParamMap({}) },
          },
        },
        {
          provide: AuthService,
          useValue: {
            hasPermission: () => true,
            isAuthenticated: () => true,
            status: () => 'authenticated',
            handleSessionExpired: () => {},
            getCsrfToken: () => 'csrf-token',
            fetchCsrfToken: () => of('csrf-token'),
          },
        },
        {
          provide: ToastService,
          useValue: { success: () => {}, error: () => {}, info: () => {}, warning: () => {} },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BrandsComponent);
    router = TestBed.inject(Router);

    navigateSpy = vi.spyOn(router, 'navigate').mockImplementation(
      (...args: unknown[]) => {
        const [, extras] = args as [unknown, { queryParams?: Record<string, string> }];
        const next = { ...(extras?.queryParams ?? {}) };
        // Simule l'émission de queryParamMap après navigation
        paramSubject.next(asParamMap(next));
        return Promise.resolve(true);
      },
    );

    fixture.detectChanges();
  });

  afterEach(() => {
    navigateSpy?.mockRestore();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  function flushInitialLoad(): void {
    fixture.detectChanges();
    expect(catalogApi.listBrands).toHaveBeenCalledTimes(1);
  }

  it('charge une seule fois au démarrage', () => {
    flushInitialLoad();
  });

  it('émet UNE SEULE requête GET par changement de recherche', async () => {
    flushInitialLoad();
    const searchInput = fixture.nativeElement.querySelector('#brand-search') as HTMLInputElement;
    searchInput.value = 'alpha';
    searchInput.dispatchEvent(new Event('input'));

    // Attend le debounce de 300 ms
    await new Promise((resolve) => setTimeout(resolve, 350));

    expect(catalogApi.listBrands).toHaveBeenCalledTimes(2); // initial + recherche
    const lastCall = catalogApi.listBrands.mock.calls.at(-1);
    expect(lastCall?.[0]).toMatchObject({ search: 'alpha' });
  });

  it('émet UNE SEULE requête GET par changement de statut', () => {
    flushInitialLoad();
    const select = fixture.nativeElement.querySelector('#brand-status') as HTMLSelectElement;
    select.value = 'true';
    select.dispatchEvent(new Event('change'));

    expect(catalogApi.listBrands).toHaveBeenCalledTimes(2);
    const lastCall = catalogApi.listBrands.mock.calls.at(-1);
    expect(lastCall?.[0]).toMatchObject({ is_active: 'true' });
  });

  it('émet UNE SEULE requête GET par clic sur "Suivant"', () => {
    flushInitialLoad();
    const buttons = fixture.nativeElement.querySelectorAll('.pagination-btns button');
    const nextBtn = buttons[1] as HTMLButtonElement;
    // Le bouton doit être actif : totalPages = ceil(15/10) = 2, page = 1
    expect(nextBtn.disabled).toBe(false);
    nextBtn.click();

    expect(catalogApi.listBrands).toHaveBeenCalledTimes(2);
    const lastCall = catalogApi.listBrands.mock.calls.at(-1);
    expect(lastCall?.[0]).toMatchObject({ page: 2 });
  });

  it('émet UNE requête PATCH (+ reload) par désactivation', () => {
    flushInitialLoad();

    const deactivateBtn = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ).find((b) =>
      (b as HTMLButtonElement).textContent?.includes('Désactiver'),
    ) as HTMLButtonElement;
    deactivateBtn.click();
    fixture.detectChanges();

    const confirmBtn = Array.from(
      fixture.nativeElement.querySelectorAll('.modal-actions button'),
    ).find((b) =>
      (b as HTMLButtonElement).textContent?.includes('Désactiver'),
    ) as HTMLButtonElement;
    confirmBtn.click();

    expect(catalogApi.updateBrand).toHaveBeenCalledTimes(1);
    expect(catalogApi.listBrands).toHaveBeenCalledTimes(2); // initial + reload
  });
});