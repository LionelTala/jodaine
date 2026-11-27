import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { CatalogApiService } from '../../core/catalog/catalog.api';
import { CustomerItem, CustomersApiService } from '../../core/customers/customers.api';
import { OrderItem, OrdersApiService } from '../../core/orders/orders.api';
import { StockApiService } from '../../core/stock/stock.api';
import { ToastService } from '../../core/toast/toast';
import { OrderCreateComponent } from './order-create';
import { OrderDetailComponent } from './order-detail';
import { OrdersListComponent } from './orders-list';

const sampleCustomer: CustomerItem = {
  id: 10,
  name: 'Bar Le Refuge',
  customer_type: 'BAR',
  customer_type_label: 'Bar',
  contact_name: 'M. Talla',
  phone: '+237690000001',
  phone_secondary: '',
  city: 'Douala',
  district: 'Bonabéri',
  address: 'Carrefour Mutzig',
  notes: '',
  is_active: true,
  created_at: '2026-11-01T08:00:00Z',
  updated_at: '2026-11-01T08:00:00Z',
  created_by: { id: 1, username: 'vendeur1' },
};

const sampleOrder: OrderItem = {
  id: 55,
  reference: 'CMD-2026-0055',
  status: 'VALIDATED',
  payment_status: 'PAID',
  customer: {
    id: 10,
    name: 'Bar Le Refuge',
  },
  created_by: { id: 1, username: 'vendeur1' },
  payment_recorded_by: { id: 1, username: 'vendeur1' },
  payment_recorded_at: '2026-11-22T10:00:00Z',
  total_catalogue: '24000.00',
  total_discount: '2000.00',
  total_paid: '22000.00',
  notes: 'Commande test',
  created_at: '2026-11-22T10:00:00Z',
  lines: [],
};

describe('Module Commandes (Mission 08)', () => {
  const authMock = {
    hasPermission: (perm: string) =>
      perm === 'orders.view' || perm === 'orders.create' || perm === 'customers.create',
  };

  const toastMock = {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  };

  const customersApiMock = {
    list: vi.fn(() =>
      of({ count: 1, next: null, previous: null, results: [sampleCustomer] }),
    ),
    create: vi.fn(() => of(sampleCustomer)),
  };

  const catalogApiMock = {
    getProducts: vi.fn(() =>
      of([
        {
          id: 101,
          reference: 'BIE-33',
          name: 'Bière Blonde 33cl',
          is_active: true,
          brand_name: 'Brasseries Test',
          packaging_type: 'CRATE',
          units_per_pack: 24,
          pack_price: '12000.00',
          half_pack_price: '6500.00',
          unit_price: '600.00',
          category: { code: 'BEER', name: 'Bières', is_crate: true },
          available_stock: 15,
        },
        {
          id: 102,
          reference: 'JUS-50',
          name: 'Jus Tropical 50cl',
          is_active: true,
          brand_name: 'Fruits Test',
          packaging_type: 'PLASTIC',
          units_per_pack: 12,
          pack_price: '4800.00',
          unit_price: '450.00',
          category: { code: 'JUICE', name: 'Jus', plastic_packaging: true },
          available_stock: 20,
        },
      ]),
    ),
  };

  const stockApiMock = {
    getStockLevels: vi.fn(() => of([])),
  };

  const ordersApiMock = {
    list: vi.fn(() =>
      of({ count: 1, next: null, previous: null, results: [sampleOrder] }),
    ),
    getById: vi.fn(() => of(sampleOrder)),
    create: vi.fn(() => of(sampleOrder)),
    getPdfUrl: vi.fn(
      (id: number, docType: string) => `/api/v1/orders/${id}/pdf/${docType}/`,
    ),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [OrdersListComponent, OrderCreateComponent, OrderDetailComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authMock },
        { provide: ToastService, useValue: toastMock },
        { provide: CustomersApiService, useValue: customersApiMock },
        { provide: CatalogApiService, useValue: catalogApiMock },
        { provide: StockApiService, useValue: stockApiMock },
        { provide: OrdersApiService, useValue: ordersApiMock },
      ],
    }).compileComponents();
  });

  it('charge la liste des commandes dans OrdersListComponent', () => {
    const fixture = TestBed.createComponent(OrdersListComponent);
    fixture.detectChanges();
    expect(ordersApiMock.list).toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('CMD-2026-0055');
  });

  it('propose HALF pour un casier avec prix demi-casier et exclut HALF pour un emballage plastique', () => {
    const fixture = TestBed.createComponent(OrderCreateComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      stageProduct: (p: unknown) => void;
      stagedAllowedFormats: () => Array<{ format: string }>;
    };

    comp.stageProduct({
      id: 101,
      name: 'Bière Blonde 33cl',
      packaging_type: 'CRATE',
      units_per_pack: 24,
      pack_price: '12000.00',
      half_pack_price: '6500.00',
      unit_price: '600.00',
      category: { code: 'BEER', is_crate: true },
    });
    expect(comp.stagedAllowedFormats().map((f) => f.format)).toEqual([
      'PACK',
      'HALF',
      'UNIT',
    ]);

    comp.stageProduct({
      id: 102,
      name: 'Jus Tropical 50cl',
      packaging_type: 'PLASTIC',
      units_per_pack: 12,
      pack_price: '4800.00',
      unit_price: '450.00',
      category: { code: 'JUICE', plastic_packaging: true },
    });
    expect(comp.stagedAllowedFormats().map((f) => f.format)).toEqual([
      'PACK',
      'UNIT',
    ]);
  });

  it('calcule les retours consignés et bloque l’envoi si le paiement intégral n’est pas confirmé', () => {
    const fixture = TestBed.createComponent(OrderCreateComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      selectCustomer: (c: CustomerItem) => void;
      stageProduct: (p: unknown) => void;
      addStagedLineToCart: () => void;
      submitOrder: () => void;
      paymentConfirmError: () => string | null;
      emptyReturnsSummary: () => Array<{ label: string; bottles: number }>;
    };

    comp.selectCustomer(sampleCustomer);
    comp.stageProduct({
      id: 101,
      name: 'Bière Blonde 33cl',
      packaging_type: 'CRATE',
      units_per_pack: 24,
      pack_price: '12000.00',
      half_pack_price: '6500.00',
      unit_price: '600.00',
      category: { code: 'BEER', is_crate: true },
    });
    comp.addStagedLineToCart();

    expect(comp.emptyReturnsSummary()[0]?.bottles).toBe(24);

    comp.submitOrder();
    expect(comp.paymentConfirmError()).toBeTruthy();
    expect(ordersApiMock.create).not.toHaveBeenCalled();
  });

  it('envoie POST /api/v1/orders/ et redirige vers /commandes/:id après confirmation', () => {
    const fixture = TestBed.createComponent(OrderCreateComponent);
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      selectCustomer: (c: CustomerItem) => void;
      stageProduct: (p: unknown) => void;
      stagedPriceInput: { set: (v: string) => void };
      addStagedLineToCart: () => void;
      paymentConfirmed: { set: (v: boolean) => void };
      submitOrder: () => void;
    };

    comp.selectCustomer(sampleCustomer);
    comp.stageProduct({
      id: 101,
      name: 'Bière Blonde 33cl',
      packaging_type: 'CRATE',
      units_per_pack: 24,
      pack_price: '12000.00',
      unit_price: '600.00',
      category: { code: 'BEER', is_crate: true },
    });
    comp.stagedPriceInput.set('11000.00');
    comp.addStagedLineToCart();
    comp.paymentConfirmed.set(true);
    comp.submitOrder();

    expect(ordersApiMock.create).toHaveBeenCalledWith({
      customer: 10,
      notes: '',
      lines: [
        {
          product: 101,
          format: 'PACK',
          quantity: 1,
          applied_unit_price: '11000.00',
        },
      ],
    });
    expect(navSpy).toHaveBeenCalledWith(['/commandes', 55]);
  });

  it('affiche les erreurs backend (ex. errors.stock) sans vider le panier', () => {
    ordersApiMock.create.mockReturnValueOnce(
      throwError(() => ({
        message: 'Stock insuffisant.',
        errors: { stock: ['Stock disponible : 2 unités.'] },
      })),
    );

    const fixture = TestBed.createComponent(OrderCreateComponent);
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      selectCustomer: (c: CustomerItem) => void;
      stageProduct: (p: unknown) => void;
      addStagedLineToCart: () => void;
      paymentConfirmed: { set: (v: boolean) => void };
      submitOrder: () => void;
      cartLines: () => unknown[];
      stockOrEmptiesErrors: () => string[];
    };

    comp.selectCustomer(sampleCustomer);
    comp.stageProduct({
      id: 101,
      name: 'Bière Blonde 33cl',
      packaging_type: 'CRATE',
      units_per_pack: 24,
      pack_price: '12000.00',
      unit_price: '600.00',
      category: { code: 'BEER', is_crate: true },
    });
    comp.addStagedLineToCart();
    comp.paymentConfirmed.set(true);
    comp.submitOrder();

    expect(comp.cartLines().length).toBe(1);
    expect(comp.stockOrEmptiesErrors().some((e) => e.includes('Stock disponible'))).toBe(
      true,
    );
  });

  it('affiche la fiche commande et les liens PDF dans OrderDetailComponent', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        paramMap: of(convertToParamMap({ id: '55' })),
      },
    });
    const fixture = TestBed.createComponent(OrderDetailComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('CMD-2026-0055');
    expect(fixture.nativeElement.textContent).toContain('Bon de commande PDF');
    expect(fixture.nativeElement.textContent).toContain('Facture PDF');
    expect(fixture.nativeElement.textContent).toContain('Reçu PDF');
  });
});