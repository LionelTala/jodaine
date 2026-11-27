import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  BankAccount,
  BankSummary,
  BankTransaction,
  BankingApiService,
} from '../../core/banking/banking.api';
import { ToastService } from '../../core/toast/toast';
import { BankingCancelModalComponent } from './banking-cancel-modal';
import { BankingDashboardComponent } from './banking-dashboard';
import { BankingOperationFormComponent } from './banking-operation-form';
import { BankingOperationsComponent } from './banking-operations';
import { BankingReportsComponent } from './banking-reports';
import { BankingTransactionDetailComponent } from './banking-transaction-detail';

const sampleAccount: BankAccount = {
  id: 1,
  bank_name: 'BGFI Bank Cameroun',
  account_holder: 'Jodaine Africa SARL',
  account_number: 'CM21 10008 00012 00987654321 44',
  extra_info: 'Agence principale Douala',
  is_active: true,
  created_at: '2026-01-10T08:00:00Z',
  updated_at: '2026-11-20T10:30:00Z',
};

const sampleSummary: BankSummary = {
  total_deposits: '450000.00',
  total_withdrawals: '125000.00',
  balance: '325000.00',
  count_deposits: 3,
  count_withdrawals: 2,
};

const sampleDeposit: BankTransaction = {
  id: 101,
  reference: 'BQ-DEP-2026-000101',
  direction: 'DEPOSIT',
  direction_label: 'Dépôt',
  amount: '450000.00',
  description: 'Dépôt initial — Mise en service',
  external_reference: 'VIR-2026-01',
  reverses: null,
  reversed_by: null,
  is_cancelled: false,
  is_counter_operation: false,
  cancel_reason: '',
  has_attachment: true,
  created_by: { id: 1, username: 'admin_jd' },
  created_at: '2026-11-20T09:00:00Z',
};

const sampleWithdrawal: BankTransaction = {
  id: 102,
  reference: 'BQ-WIT-2026-000102',
  direction: 'WITHDRAWAL',
  direction_label: 'Retrait',
  amount: '125000.00',
  description: 'Règlement fournisseur logistique',
  external_reference: 'CHQ-8841',
  reverses: null,
  reversed_by: null,
  is_cancelled: false,
  is_counter_operation: false,
  cancel_reason: '',
  has_attachment: true,
  created_by: { id: 2, username: 'employe1' },
  created_at: '2026-11-21T14:15:00Z',
};

describe('Module Banque (Mission 10 - F1)', () => {
  const queryParams$ = new BehaviorSubject(convertToParamMap({}));

  const currentUserSignal = signal<{
    id: number;
    username: string;
    role: string;
    is_superuser?: boolean;
  } | null>({
    id: 1,
    username: 'admin_jd',
    role: 'ADMIN',
    is_superuser: false,
  });

  const permissionsSet = new Set<string>([
    'banking.view',
    'banking.create',
    'banking.cancel',
    'banking.manage_account',
  ]);

  const bankingApiMock = {
    getAccount: vi.fn().mockReturnValue(of(sampleAccount)),
    updateAccount: vi.fn().mockReturnValue(of(sampleAccount)),
    getSummary: vi.fn().mockReturnValue(of(sampleSummary)),
    listTransactions: vi.fn().mockReturnValue(
      of({
        count: 2,
        page: 1,
        page_size: 20,
        results: [sampleWithdrawal, sampleDeposit],
      }),
    ),
    getTransactionById: vi.fn().mockReturnValue(of(sampleWithdrawal)),
    createDeposit: vi.fn().mockReturnValue(of(sampleDeposit)),
    createWithdrawal: vi.fn().mockReturnValue(of(sampleWithdrawal)),
    cancelTransaction: vi.fn().mockReturnValue(
      of({
        ...sampleDeposit,
        id: 103,
        reference: 'BQ-DEP-2026-000103',
        reverses: 102,
        is_counter_operation: true,
        cancel_reason: 'Erreur de référence',
      }),
    ),
    getAttachmentUrl: vi
      .fn()
      .mockImplementation((id: number) => `/api/v1/banking/transactions/${id}/attachment/`),
    fetchAttachmentBlob: vi
      .fn()
      .mockReturnValue(of(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))),
    downloadReportPdf: vi
      .fn()
      .mockReturnValue(of(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))),
  };

  const authMock = {
    user: currentUserSignal,
    hasPermission: vi.fn((perm: string) => permissionsSet.has(perm)),
  };

  const toastMock = {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    queryParams$.next(convertToParamMap({}));
    currentUserSignal.set({
      id: 1,
      username: 'admin_jd',
      role: 'ADMIN',
      is_superuser: false,
    });
    permissionsSet.clear();
    permissionsSet.add('banking.view');
    permissionsSet.add('banking.create');
    permissionsSet.add('banking.cancel');
    permissionsSet.add('banking.manage_account');

    TestBed.configureTestingModule({
      imports: [
        BankingDashboardComponent,
        BankingOperationsComponent,
        BankingOperationFormComponent,
        BankingCancelModalComponent,
        BankingTransactionDetailComponent,
        BankingReportsComponent,
      ],
      providers: [
        provideRouter([]),
        { provide: BankingApiService, useValue: bankingApiMock },
        { provide: AuthService, useValue: authMock },
        { provide: ToastService, useValue: toastMock },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ id: '102' }) },
            paramMap: of(convertToParamMap({ id: '102' })),
            queryParamMap: queryParams$.asObservable(),
          },
        },
      ],
    });
  });

  it('affiche le compte, le solde et les totaux de synthèse sur le tableau de bord bancaire', () => {
    const fixture = TestBed.createComponent(BankingDashboardComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('BGFI Bank Cameroun');
    expect(text).toContain('Jodaine Africa SARL');
    expect(text).toContain('325 000 FCFA');
    expect(text).toContain('450 000 FCFA');
    expect(text).toContain('125 000 FCFA');
    expect(text).toContain('BQ-WIT-2026-000102');
  });

  it('synchronise les filtres avec l’URL et affiche les opérations dans la liste', () => {
    queryParams$.next(convertToParamMap({ direction: 'WITHDRAWAL', page: '1' }));
    const fixture = TestBed.createComponent(BankingOperationsComponent);
    fixture.detectChanges();

    expect(bankingApiMock.listTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: 'WITHDRAWAL',
        page: 1,
      }),
    );
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('BQ-WIT-2026-000102');
  });

  it('exige un justificatif obligatoire et permet le motif de dépôt initial', () => {
    const fixture = TestBed.createComponent(BankingOperationFormComponent);
    fixture.componentRef.setInput('direction', 'DEPOSIT');
    fixture.detectChanges();

    const presetBtn: HTMLButtonElement | undefined = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ).find((b) =>
      (b as HTMLButtonElement).textContent?.includes('Dépôt initial — Mise en service'),
    ) as HTMLButtonElement | undefined;
    presetBtn?.click();

    const amountInput: HTMLInputElement | null =
      fixture.nativeElement.querySelector('#bof-amount');
    if (amountInput) {
      amountInput.value = '100000';
      amountInput.dispatchEvent(new Event('input'));
    }

    const comp = fixture.componentInstance as unknown as {
      onSubmit: () => void;
      attachmentError: () => string | null;
    };
    comp.onSubmit();
    fixture.detectChanges();

    expect(bankingApiMock.createDeposit).not.toHaveBeenCalled();
    expect(comp.attachmentError()).toBe('Le justificatif est obligatoire.');
    expect(fixture.nativeElement.textContent).toContain(
      'Le justificatif est obligatoire.',
    );
  });

  it('affiche l’opération initiale, son montant et le mouvement inverse dans la modale d’annulation', () => {
    const fixture = TestBed.createComponent(BankingCancelModalComponent);
    fixture.componentRef.setInput('transaction', sampleWithdrawal);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('BQ-WIT-2026-000102');
    expect(text).toContain('125 000 FCFA');
    expect(text).toContain('Dépôt (contre-opération)');
  });

  it('affiche la fiche complète d’une opération et le lien vers l’opération inverse', () => {
    const cancelledOriginal: BankTransaction = {
      ...sampleWithdrawal,
      is_cancelled: true,
      reversed_by: 103,
    };
    bankingApiMock.getTransactionById.mockReturnValueOnce(of(cancelledOriginal));

    const fixture = TestBed.createComponent(BankingTransactionDetailComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('BQ-WIT-2026-000102');
    expect(text).toContain('CHQ-8841');
    expect(text).toContain('Annulée');
    expect(text).toContain('Contre-opération #103');
  });

  it('présente les filtres et totaux avant génération et déclenche le téléchargement PDF', () => {
    const fixture = TestBed.createComponent(BankingReportsComponent);
    fixture.detectChanges();

    const genBtn: HTMLButtonElement | undefined = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ).find((b) =>
      (b as HTMLButtonElement).textContent?.includes('Générer le rapport PDF'),
    ) as HTMLButtonElement | undefined;

    expect(genBtn).toBeTruthy();
    genBtn?.click();
    fixture.detectChanges();

    expect(bankingApiMock.downloadReportPdf).toHaveBeenCalled();
  });
});