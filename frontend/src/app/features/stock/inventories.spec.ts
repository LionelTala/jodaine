import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { InventoryItem, InventoryLineItem } from '../../core/stock/inventories.api';
import { ToastService } from '../../core/toast/toast';
import { InventoriesListComponent } from './inventories-list';
import { InventoryDetailComponent } from './inventory-detail';

const API = 'http://api.local/api/v1';

function makeInventory(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 50,
    reference: 'INV-2026-001',
    status: 'IN_PROGRESS',
    status_label: 'En cours',
    category: null,
    note: 'Inventaire mensuel',
    created_by: { id: 1, username: 'operateur', display_name: 'Paul Ndi' },
    created_at: '2026-04-12T09:00:00Z',
    summary: {
      lines_total: 10,
      lines_excluded: 1,
      lines_counted: 4,
      lines_with_variance: 2,
      surplus_bottles: 6,
      shortage_bottles: 3,
    },
    ...overrides,
  };
}

function makeLine(overrides: Partial<InventoryLineItem> = {}): InventoryLineItem {
  return {
    id: 1,
    product: {
      id: 10,
      reference: 'BIE-0010',
      name: 'Castel 65cl',
      brand_name: 'Brasseries',
      pack_label: 'Casier',
      packaging_type: 'CRATE',
      units_per_pack: 12,
    },
    excluded: false,
    counted: false,
    theoretical: { packs: 5, loose_bottles: 0, total_bottles: 60, label: '5 casiers' },
    counted_stock: null,
    variance: null,
    justification: null,
    ...overrides,
  };
}

describe('Inventaires de stock (Mission 06 — S4)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [InventoriesListComponent, InventoryDetailComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: '50' }) },
            queryParamMap: of(convertToParamMap({})),
          },
        },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    auth.setCsrfToken('csrf-s4');
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('liste : affiche progression et Nouvel inventaire avec stock.inventory_start', () => {
    vi.spyOn(auth, 'hasPermission').mockImplementation((perm: string) => perm === 'stock.inventory_start');

    const fixture = TestBed.createComponent(InventoriesListComponent);
    fixture.detectChanges();

    http.expectOne((r) => r.url.startsWith(`${API}/catalog/categories/`)).flush([]);
    const listReq = http.expectOne((r) => r.url.startsWith(`${API}/stock/inventories/`));
    listReq.flush({
      count: 1,
      page: 1,
      page_size: 10,
      results: [makeInventory()],
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('INV-2026-001');
    expect(text).toContain('Tous les produits actifs');
    expect(text).toContain('4/9 lignes comptées');
    expect(text).toContain('Nouvel inventaire');
  });

  it('détail : affiche les cartes de synthèse, lignes et gère le comptage avec justification obligatoire si écart', () => {
    vi.spyOn(auth, 'hasPermission').mockImplementation((perm: string) => perm === 'stock.inventory_start');

    const fixture = TestBed.createComponent(InventoryDetailComponent);
    fixture.detectChanges();

    http.expectOne(`${API}/stock/inventories/50/`).flush(makeInventory());
    http
      .expectOne((r) => r.url.startsWith(`${API}/stock/inventories/50/lines/`))
      .flush({
        count: 1,
        page: 1,
        page_size: 10,
        results: [makeLine()],
      });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('4 / 10');
    expect(text).toContain('+ 6 bouteilles');
    expect(text).toContain('− 3 bouteilles');

    const countBtn: HTMLButtonElement = Array.from(
      fixture.nativeElement.querySelectorAll('button.btn-sm') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'Compter') as HTMLButtonElement;
    countBtn.click();
    fixture.detectChanges();

    const packsInput: HTMLInputElement = fixture.nativeElement.querySelector('#count-packs');
    packsInput.value = '6';
    packsInput.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('app-modal form').dispatchEvent(new Event('submit'));

    const putReq = http.expectOne(`${API}/stock/inventories/50/lines/1/count/`);
    expect(putReq.request.method).toBe('PUT');
    expect(putReq.request.body).toEqual({ packs: 6, bottles: 0 });
    putReq.flush(
      makeLine({
        counted: true,
        counted_stock: { packs: 6, loose_bottles: 0, total_bottles: 72, label: '6 casiers' },
        variance: { bottles: 12, direction: 'SURPLUS', label: '12 bouteilles en plus' },
      }),
    );

    http.expectOne(`${API}/stock/inventories/50/`).flush(makeInventory());
    http
      .expectOne((r) => r.url.startsWith(`${API}/stock/inventories/50/lines/`))
      .flush({ count: 1, page: 1, page_size: 10, results: [makeLine({ counted: true })] });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Écart constaté (12 bouteilles en plus) : saisissez une justification.',
    );
  });

  it('détail : affiche Valider et Renvoyer en comptage pour stock.inventory_validate en TO_VALIDATE', () => {
    vi.spyOn(auth, 'hasPermission').mockImplementation(
      (perm: string) => perm === 'stock.inventory_validate',
    );

    const fixture = TestBed.createComponent(InventoryDetailComponent);
    fixture.detectChanges();

    http
      .expectOne(`${API}/stock/inventories/50/`)
      .flush(makeInventory({ status: 'TO_VALIDATE', status_label: 'À valider' }));
    http
      .expectOne((r) => r.url.startsWith(`${API}/stock/inventories/50/lines/`))
      .flush({ count: 0, page: 1, page_size: 10, results: [] });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('Valider');
    expect(text).toContain('Renvoyer en comptage');
  });
});
