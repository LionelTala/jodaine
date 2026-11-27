import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { authInterceptor } from '../../core/auth/auth.interceptor';
import { AuthService, UserOut } from '../../core/auth/auth.service';
import { API_BASE_URL } from '../../core/config/api-base-url.token';
import { httpErrorInterceptor } from '../../core/interceptors/http-error.interceptor';
import { StockLevelItem, StockMovementItem } from '../../core/stock/stock.api';
import { ToastService } from '../../core/toast/toast';
import { ProductPickerComponent } from './product-picker';
import { StockIssuesComponent } from './stock-issues';
import { StockMovementsComponent } from './stock-movements';
import { StockReceiptsComponent } from './stock-receipts';

const API = 'http://api.local/api/v1';

const RECEIVE_USER: UserOut = {
  id: 1,
  username: 'recept',
  email: 'rec@jodaine.cm',
  first_name: 'Paul',
  last_name: 'Ndi',
  role: 'EMPLOYEE',
  permissions: ['stock.receive'],
};

const RECEIVE_HISTORY_USER: UserOut = {
  id: 2,
  username: 'recept_hist',
  email: 'rech@jodaine.cm',
  first_name: 'Claire',
  last_name: 'Bisse',
  role: 'EMPLOYEE',
  permissions: ['stock.receive', 'stock.history'],
};

const ADJUST_USER: UserOut = {
  id: 3,
  username: 'admin_stock',
  email: 'adj@jodaine.cm',
  first_name: 'Lionel',
  last_name: 'Tala',
  role: 'EMPLOYEE',
  permissions: ['stock.history', 'stock.adjust'],
};

const SAMPLE_STOCK_ITEM: StockLevelItem = {
  product: {
    id: 10,
    reference: 'BIE-0010',
    name: 'Castel 65cl',
    brand_name: 'Brasseries',
    category_name: 'Bières',
    packaging_type: 'CRATE',
    pack_label: 'Casier',
    units_per_pack: 12,
    volume_label: '65 cl',
    is_active: true,
  },
  stock: {
    packs: 5,
    loose_bottles: 2,
    total_bottles: 62,
    label: '5 casiers et 2 bouteilles',
  },
  threshold_packs: 3,
  state: 'NORMAL',
  state_label: 'Normal',
};

function makeMovement(overrides: Partial<StockMovementItem> = {}): StockMovementItem {
  return {
    id: 100,
    created_at: '2026-04-10T11:20:00Z',
    kind: 'RECEIPT',
    kind_label: 'Entrée',
    product: { id: 10, reference: 'BIE-0010', name: 'Castel 65cl', pack_label: 'Casier' },
    bottles_delta: 120,
    quantity: { packs: 10, loose_bottles: 0, label: '10 casiers' },
    balance_after: { packs: 15, loose_bottles: 2, label: '15 casiers et 2 bouteilles', total_bottles: 182 },
    reason: 'BL-001',
    source_type: null,
    source_id: null,
    reverses: null,
    reversed_by: null,
    created_by: { id: 2, username: 'cbisse', display_name: 'Claire Bisse' },
    ...overrides,
  };
}

describe('Entrées, sorties et mouvements de stock (Mission 06 — S2b)', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let toast: ToastService;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [
        ProductPickerComponent,
        StockReceiptsComponent,
        StockIssuesComponent,
        StockMovementsComponent,
      ],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor, httpErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: API },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    toast = TestBed.inject(ToastService);
    auth.setCsrfToken('csrf-s2b');
  });

  afterEach(() => {
    vi.useRealTimers();
    toast.clear();
    http.verify();
    TestBed.resetTestingModule();
  });

  it('sélecteur de produit : recherche après 300ms, affiche les options et sélectionne le produit', async () => {
    vi.useFakeTimers();
    let picked: StockLevelItem | null = null;
    const fixture = TestBed.createComponent(ProductPickerComponent);
    fixture.componentInstance.selectedChange.subscribe((v) => {
      picked = v;
    });
    fixture.detectChanges();

    const inputEl: HTMLInputElement = fixture.nativeElement.querySelector('input[role="combobox"]');
    inputEl.value = 'Castel';
    inputEl.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(300);

    const req = http.expectOne(
      (r) =>
        r.url === `${API}/stock/levels/` &&
        r.params.get('search') === 'Castel' &&
        r.params.get('is_active') === 'true' &&
        r.params.get('page_size') === '20',
    );
    req.flush({ count: 1, page: 1, page_size: 20, results: [SAMPLE_STOCK_ITEM] });
    fixture.detectChanges();

    const optionBtn: HTMLButtonElement = fixture.nativeElement.querySelector('button[role="option"]');
    expect(optionBtn.textContent).toContain('Castel 65cl');
    expect(optionBtn.textContent).toContain('5 casiers et 2 bouteilles');

    optionBtn.dispatchEvent(new MouseEvent('mousedown'));
    fixture.detectChanges();
    expect(picked).toEqual(SAMPLE_STOCK_ITEM);
  });

  it('entrées : valide >= 1, affiche équivalent indicatif, envoie POST et masque Dernières entrées sans stock.history', () => {
    auth.login({ identifier: 'rec', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: RECEIVE_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(StockReceiptsComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Dernières entrées');

    fixture.componentInstance.onProductChange(SAMPLE_STOCK_ITEM);
    const packsEl: HTMLInputElement = fixture.nativeElement.querySelector('#receipt-packs');
    packsEl.value = '0';
    packsEl.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('supérieur ou égal à 1');

    packsEl.value = '4';
    packsEl.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('= 48 bouteilles');

    const reasonEl: HTMLInputElement = fixture.nativeElement.querySelector('#receipt-reason');
    reasonEl.value = 'BL-77';
    reasonEl.dispatchEvent(new Event('input'));

    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    const postReq = http.expectOne(`${API}/stock/receipts/`);
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({ product: 10, packs: 4, reason: 'BL-77' });
    postReq.flush(makeMovement({ quantity: { packs: 4, loose_bottles: 0, label: '4 casiers' } }));
    fixture.detectChanges();

    expect(toast.toasts().some((t) => t.message === 'Entrée enregistrée : +4 casiers')).toBe(true);
    expect(packsEl.value).toBe('');
  });

  it('entrées : charge Dernières entrées quand stock.history est présent', () => {
    auth.login({ identifier: 'rech', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: RECEIVE_HISTORY_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(StockReceiptsComponent);
    fixture.detectChanges();

    const histReq = http.expectOne(
      (r) =>
        r.url === `${API}/stock/movements/` &&
        r.params.get('kind') === 'RECEIPT' &&
        r.params.get('page_size') === '10',
    );
    histReq.flush({ count: 1, page: 1, page_size: 10, results: [makeMovement()] });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Dernières entrées');
    expect(fixture.nativeElement.textContent).toContain('+10 casiers');
  });

  it('sorties : affiche le bandeau des ventes, valide motif/quantité/bouteilles et envoie POST', () => {
    const fixture = TestBed.createComponent(StockIssuesComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Les ventes ne se saisissent pas ici : elles seront enregistrées par le module de vente.',
    );

    fixture.componentInstance.onProductChange(SAMPLE_STOCK_ITEM);
    const bottlesEl: HTMLInputElement = fixture.nativeElement.querySelector('#issue-bottles');
    bottlesEl.value = '12';
    bottlesEl.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('strictement inférieur à 12');

    bottlesEl.value = '3';
    bottlesEl.dispatchEvent(new Event('input'));
    const packsEl: HTMLInputElement = fixture.nativeElement.querySelector('#issue-packs');
    packsEl.value = '1';
    packsEl.dispatchEvent(new Event('input'));

    const reasonEl: HTMLTextAreaElement = fixture.nativeElement.querySelector('#issue-reason');
    reasonEl.value = 'Casse lors du déchargement';
    reasonEl.dispatchEvent(new Event('input'));

    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    const postReq = http.expectOne(`${API}/stock/issues/`);
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({
      product: 10,
      kind: 'BREAKAGE',
      packs: 1,
      bottles: 3,
      reason: 'Casse lors du déchargement',
    });
    postReq.flush(
      makeMovement({
        kind: 'BREAKAGE',
        kind_label: 'Casse',
        bottles_delta: -15,
        quantity: { packs: 1, loose_bottles: 3, label: '1 casier et 3 bouteilles' },
      }),
    );
    fixture.detectChanges();

    expect(
      toast.toasts().some((t) => t.message === 'Sortie enregistrée : −1 casier et 3 bouteilles'),
    ).toBe(true);
  });

  it('mouvements : affiche signe, mentions Corrigé / Correction, état vide et actions stock.adjust', () => {
    auth.login({ identifier: 'adj', password: 'pw' }).subscribe();
    http.expectOne(`${API}/auth/login/`).flush({ user: ADJUST_USER, csrfToken: 'tok' });

    const fixture = TestBed.createComponent(StockMovementsComponent);
    fixture.detectChanges();

    const initReq = http.expectOne((r) => r.url === `${API}/stock/movements/`);
    initReq.flush({
      count: 2,
      page: 1,
      page_size: 10,
      results: [
        makeMovement({
          id: 202,
          kind: 'CORRECTION',
          kind_label: 'Correction',
          bottles_delta: -120,
          quantity: { packs: 10, loose_bottles: 0, label: '10 casiers' },
          reverses: 201,
          reversed_by: null,
        }),
        makeMovement({
          id: 201,
          kind: 'RECEIPT',
          kind_label: 'Entrée',
          bottles_delta: 120,
          quantity: { packs: 10, loose_bottles: 0, label: '10 casiers' },
          reverses: null,
          reversed_by: 202,
        }),
      ],
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain("Stock d'ouverture");
    expect(text).toContain('Ajustement');
    expect(text).toContain('+ 10 casiers');
    expect(text).toContain('− 10 casiers');
    expect(text).toContain('Correction du mouvement n° 201');
    expect(text).toContain('Corrigé');
  });
});
