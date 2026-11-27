import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { CashApiService, CashMovement, CashSummary } from '../../core/cash/cash.api';
import { ToastService } from '../../core/toast/toast';
import { CashCancelModalComponent } from './cash-cancel-modal';
import { CashDashboardComponent } from './cash-dashboard';
import { CashMovementDetailComponent } from './cash-movement-detail';
import { CashMovementFormComponent } from './cash-movement-form';
import { CashOperationsComponent } from './cash-operations';
import { CashReportSectionComponent } from './cash-report-section';

const sampleSummary: CashSummary = {
  total_in: '150000.00',
  total_out: '45000.00',
  balance: '105000.00',
  count_in: 4,
  count_out: 2,
};

const sampleMovementIn: CashMovement = {
  id: 12,
  reference: 'CAI-IN-2026-000012',
  direction: 'IN',
  direction_label: 'Entrée',
  amount: '50000.00',
  payment_method: 'CASH',
  payment_method_label: 'Espèces',
  expense_category: null,
  expense_category_label: null,
  description: 'Encaissement commande CMD-2026-0010',
  origin: 'ORDER',
  origin_label: 'Commande',
  order: { id: 10, reference: 'CMD-2026-0010' },
  reverses: null,
  reversed_by: null,
  is_cancelled: false,
  is_counter_operation: false,
  cancel_reason: '',
  has_attachment: false,
  created_by: { id: 1, username: 'caissier1' },
  created_at: '2026-11-22T09:15:00Z',
};

const sampleMovementOut: CashMovement = {
  id: 13,
  reference: 'CAI-OUT-2026-000013',
  direction: 'OUT',
  direction_label: 'Sortie',
  amount: '15000.00',
  payment_method: 'MTN_MOMO',
  payment_method_label: 'MTN MoMo',
  expense_category: 'TRANSPORT',
  expense_category_label: 'Transport',
  description: 'Livraison zone Bonabéri',
  origin: 'MANUAL',
  origin_label: 'Opération manuelle',
  order: null,
  reverses: null,
  reversed_by: null,
  is_cancelled: false,
  is_counter_operation: false,
  cancel_reason: '',
  has_attachment: true,
  created_by: { id: 1, username: 'caissier1' },
  created_at: '2026-11-22T10:30:00Z',
};

describe('Module Caisse (Mission 09)', () => {
  const authMock = {
    user: signal({ id: 1, username: 'caissier1', role: 'EMPLOYEE', is_superuser: false }),
    hasPermission: vi.fn((perm: string) =>
      ['cash.view', 'cash.manage', 'cash.cancel'].includes(perm),
    ),
  };

  const toastMock = {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  };

  const cashApiMock = {
    getSummary: vi.fn(() => of(sampleSummary)),
    listMovements: vi.fn(() =>
      of({
        count: 2,
        page: 1,
        page_size: 20,
        results: [sampleMovementIn, sampleMovementOut],
      }),
    ),
    getMovementById: vi.fn(() => of(sampleMovementOut)),
    createCashIn: vi.fn(() => of(sampleMovementIn)),
    createCashOut: vi.fn(() => of(sampleMovementOut)),
    cancelMovement: vi.fn(() =>
      of({
        ...sampleMovementIn,
        id: 14,
        reference: 'CAI-IN-2026-000014',
        is_counter_operation: true,
        reverses: 13,
      }),
    ),
    getAttachmentUrl: vi.fn((id: number) => `/api/v1/cash/movements/${id}/attachment/`),
    getReportPdfUrl: vi.fn((q: Record<string, unknown> = {}) => {
      const dir = q['direction'] ? `?direction=${q['direction']}` : '';
      return `/api/v1/cash/report/pdf/${dir}`;
    }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [
        CashDashboardComponent,
        CashOperationsComponent,
        CashMovementFormComponent,
        CashCancelModalComponent,
        CashMovementDetailComponent,
        CashReportSectionComponent,
      ],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: authMock },
        { provide: ToastService, useValue: toastMock },
        { provide: CashApiService, useValue: cashApiMock },
      ],
    }).compileComponents();
  });

  it('affiche les indicateurs de synthèse et les dernières opérations dans CashDashboardComponent', () => {
    const fixture = TestBed.createComponent(CashDashboardComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(cashApiMock.getSummary).toHaveBeenCalled();
    expect(cashApiMock.listMovements).toHaveBeenCalled();
    expect(text).toContain('105 000 FCFA');
    expect(text).toContain('150 000 FCFA');
    expect(text).toContain('45 000 FCFA');
    expect(text).toContain('CAI-IN-2026-000012');
    expect(text).toContain('CAI-OUT-2026-000013');
  });

  it('charge la liste des opérations et propose Annuler uniquement sur une opération manuelle autorisée', () => {
    const fixture = TestBed.createComponent(CashOperationsComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('CAI-IN-2026-000012');
    expect(text).toContain('CAI-OUT-2026-000013');

    const comp = fixture.componentInstance as unknown as {
      canCancelMovement: (mv: CashMovement) => boolean;
    };
    expect(comp.canCancelMovement(sampleMovementIn)).toBe(false);
    expect(comp.canCancelMovement(sampleMovementOut)).toBe(true);
  });

  it('exige une description pour une dépense et envoie POST /api/v1/cash/movements/out/', () => {
    const fixture = TestBed.createComponent(CashMovementFormComponent);
    fixture.componentRef.setInput('direction', 'OUT');
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      amount: { set: (v: string) => void };
      description: { set: (v: string) => void };
      onSubmit: () => void;
      descriptionError: () => string | null;
    };

    comp.amount.set('15000');
    comp.description.set('');
    comp.onSubmit();
    expect(comp.descriptionError()).toBeTruthy();
    expect(cashApiMock.createCashOut).not.toHaveBeenCalled();

    comp.description.set('Livraison zone Bonabéri');
    comp.onSubmit();
    expect(cashApiMock.createCashOut).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: '15000',
        payment_method: 'CASH',
        expense_category: 'TRANSPORT',
        description: 'Livraison zone Bonabéri',
      }),
    );
  });

  it('exige un motif obligatoire et envoie POST /api/v1/cash/movements/<id>/cancel/', () => {
    const fixture = TestBed.createComponent(CashCancelModalComponent);
    fixture.componentRef.setInput('movement', sampleMovementOut);
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      reason: { set: (v: string) => void };
      onConfirm: () => void;
      reasonError: () => string | null;
    };

    comp.reason.set('   ');
    comp.onConfirm();
    expect(comp.reasonError()).toBeTruthy();
    expect(cashApiMock.cancelMovement).not.toHaveBeenCalled();

    comp.reason.set('Erreur de saisie de montant');
    comp.onConfirm();
    expect(cashApiMock.cancelMovement).toHaveBeenCalledWith(13, {
      reason: 'Erreur de saisie de montant',
    });
  });

  it('affiche le détail complet d’une opération et le lien justificatif', () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { paramMap: convertToParamMap({ id: '13' }) },
        paramMap: of(convertToParamMap({ id: '13' })),
      },
    });
    const fixture = TestBed.createComponent(CashMovementDetailComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('CAI-OUT-2026-000013');
    expect(text).toContain('Transport');
    expect(text).toContain('Télécharger / ouvrir le justificatif');
  });
  it('déclenche la génération du rapport PDF avec les filtres sélectionnés dans CashReportSectionComponent', () => {
    (cashApiMock as Record<string, unknown>)['downloadReportPdf'] = vi
      .fn()
      .mockReturnValue(of(new Blob(['%PDF-1.4'], { type: 'application/pdf' })));

    const fixture = TestBed.createComponent(CashReportSectionComponent);
    fixture.detectChanges();

    const selectEl: HTMLSelectElement | null =
      fixture.nativeElement.querySelector('#rep-direction');
    if (selectEl) {
      selectEl.value = 'OUT';
      selectEl.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }

    const genBtn: HTMLButtonElement | null =
      Array.from(fixture.nativeElement.querySelectorAll('button')).find((b) =>
        (b as HTMLButtonElement).textContent?.includes('Générer le rapport PDF'),
      ) as HTMLButtonElement | null;

    expect(genBtn).toBeTruthy();
    genBtn?.click();
    fixture.detectChanges();

    expect((cashApiMock as Record<string, unknown>)['downloadReportPdf']).toHaveBeenCalled();
  });
});
