import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService, UserOut } from '../../core/auth/auth.service';
import {
  DashboardApiService,
  DashboardSummaryResponse,
} from '../../core/dashboard/dashboard.api';
import { DashboardSummaryComponent } from './dashboard-summary';

function makeUser(role: 'SUPER_ADMIN' | 'ADMIN' | 'EMPLOYEE', permissions: string[] = []): UserOut {
  return {
    id: 1,
    username: 'test.user',
    email: 'test@jodaine.cm',
    first_name: 'Test',
    last_name: 'User',
    role,
    permissions,
  };
}

function makeSummary(overrides: Partial<DashboardSummaryResponse['modules']> = {}): DashboardSummaryResponse {
  return {
    period: {
      code: 'this_month',
      label: 'Ce mois',
      date_from: '2026-11-01',
      date_to: '2026-11-23',
    },
    modules: {
      sales: {
        revenue: '1250000',
        orders_count: 14,
        average_basket: '89285',
        top_products: [
          {
            product_id: 10,
            reference: 'PRD-01',
            name: 'Boisson Gazeuse 33cl',
            quantity: 120,
            revenue: '600000',
          },
        ],
      },
      customers: {
        total_active: 48,
        created_in_period: 6,
      },
      stock: {
        products_in_rupture: 1,
        products_in_alert: 3,
        recent_movements_count: 25,
        total_bottles: 4320,
      },
      cash: {
        total_in: '900000',
        total_out: '350000',
        balance: '550000',
        balance_all_time: '2400000',
      },
      banking: {
        deposits_in_period: '700000',
        withdrawals_in_period: '200000',
        balance_all_time: '5100000',
        deposits_count: 4,
        withdrawals_count: 2,
      },
      ...overrides,
    },
  };
}

describe('DashboardSummaryComponent', () => {
  const currentUser = signal<UserOut | null>(makeUser('ADMIN', ['orders.view', 'stock.view', 'cash.view', 'customers.view', 'banking.view']));
  const getSummaryMock = vi.fn();

  beforeEach(async () => {
    currentUser.set(makeUser('ADMIN', ['orders.view', 'stock.view', 'cash.view', 'customers.view', 'banking.view']));
    getSummaryMock.mockReset();
    getSummaryMock.mockReturnValue(of(makeSummary()));

    await TestBed.configureTestingModule({
      imports: [DashboardSummaryComponent],
      providers: [
        {
          provide: AuthService,
          useValue: {
            user: currentUser.asReadonly(),
          },
        },
        {
          provide: DashboardApiService,
          useValue: {
            getSummary: getSummaryMock,
          },
        },
      ],
    }).compileComponents();
  });

  it('charge le tableau de bord global ADMIN avec tous les modules y compris Banque', () => {
    const fixture = TestBed.createComponent(DashboardSummaryComponent);
    fixture.detectChanges();

    expect(getSummaryMock).toHaveBeenCalledWith({
      period: 'this_month',
      date_from: undefined,
      date_to: undefined,
    });

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain("Ventes et chiffre d'affaires");
    expect(text).toContain('Clients');
    expect(text).toContain('Stock');
    expect(text).toContain('Caisse');
    expect(text).toContain('Banque');
    expect(text).toContain('Boisson Gazeuse 33cl');
  });

  it('masque strictement la carte Banque pour un EMPLOYEE meme si modules.banking est non null', () => {
    currentUser.set(makeUser('EMPLOYEE', ['stock.view', 'banking.view']));
    getSummaryMock.mockReturnValue(
      of(
        makeSummary({
          sales: null,
          customers: null,
          cash: null,
          stock: {
            products_in_rupture: 0,
            products_in_alert: 2,
            recent_movements_count: 8,
            total_bottles: 1500,
          },
          banking: {
            deposits_in_period: '999000',
            withdrawals_in_period: '100000',
            balance_all_time: '8888000',
            deposits_count: 3,
            withdrawals_count: 1,
          },
        }),
      ),
    );

    const fixture = TestBed.createComponent(DashboardSummaryComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Stock');
    expect(text).not.toContain("Ventes et chiffre d'affaires");
    expect(text).not.toContain('Caisse');
    expect(text).not.toContain('Banque');
    expect(text).not.toContain('8 888 000 FCFA');
  });

  it('affiche un etat vide propre quand aucun module nest accessible pour EMPLOYEE', () => {
    currentUser.set(makeUser('EMPLOYEE', []));
    getSummaryMock.mockReturnValue(
      of(
        makeSummary({
          sales: null,
          customers: null,
          stock: null,
          cash: null,
          banking: null,
        }),
      ),
    );

    const fixture = TestBed.createComponent(DashboardSummaryComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Aucun indicateur disponible pour vos permissions actuelles sur cette période.');
  });

  it('recharge le resume lors du clic sur un filtre de periode', () => {
    const fixture = TestBed.createComponent(DashboardSummaryComponent);
    fixture.detectChanges();

    const buttons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('.period-btn'),
    );
    const todayBtn = buttons.find((b) => b.textContent?.includes("Aujourd'hui"));
    todayBtn?.click();
    fixture.detectChanges();

    expect(getSummaryMock).toHaveBeenLastCalledWith({
      period: 'today',
      date_from: undefined,
      date_to: undefined,
    });
  });

  it('soumet une periode personnalisee via un vrai evenement submit sur le formulaire', () => {
    const fixture = TestBed.createComponent(DashboardSummaryComponent);
    fixture.detectChanges();

    const buttons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('.period-btn'),
    );
    const customBtn = buttons.find((b) => b.textContent?.includes('Période personnalisée'));
    customBtn?.click();
    fixture.detectChanges();

    const dateInputs: HTMLInputElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('form.custom-range input[type="date"]'),
    );
    expect(dateInputs.length).toBe(2);

    dateInputs[0].value = '2026-10-01';
    dateInputs[0].dispatchEvent(new Event('input'));
    dateInputs[1].value = '2026-10-31';
    dateInputs[1].dispatchEvent(new Event('input'));

    const form: HTMLFormElement | null = fixture.nativeElement.querySelector('form.custom-range');
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(getSummaryMock).toHaveBeenLastCalledWith({
      period: 'custom',
      date_from: '2026-10-01',
      date_to: '2026-10-31',
    });
  });

  it('affiche un message derreur et permet de reessayer en cas deechec API', () => {
    getSummaryMock.mockReturnValueOnce(throwError(() => ({ detail: 'Erreur serveur 500' })));
    getSummaryMock.mockReturnValueOnce(of(makeSummary()));

    const fixture = TestBed.createComponent(DashboardSummaryComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Erreur serveur 500');

    const retryBtn: HTMLButtonElement | null = fixture.nativeElement.querySelector('.btn-retry');
    retryBtn?.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain("Ventes et chiffre d'affaires");
  });
});