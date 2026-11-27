import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BankingApiService } from '../../core/banking/banking.api';
import { ToastService } from '../../core/toast/toast';
import { BankingOperationFormComponent } from './banking-operation-form';

describe('BankingOperationFormComponent - soumission DOM reelle', () => {
  const createDepositMock = vi.fn();
  const createWithdrawalMock = vi.fn();
  const toastSuccessMock = vi.fn();
  const toastErrorMock = vi.fn();

  beforeEach(async () => {
    createDepositMock.mockReset();
    createWithdrawalMock.mockReset();
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();

    createDepositMock.mockReturnValue(of({ id: 101 }));
    createWithdrawalMock.mockReturnValue(of({ id: 102 }));

    await TestBed.configureTestingModule({
      imports: [BankingOperationFormComponent],
      providers: [
        {
          provide: BankingApiService,
          useValue: {
            createDeposit: createDepositMock,
            createWithdrawal: createWithdrawalMock,
          },
        },
        {
          provide: ToastService,
          useValue: {
            success: toastSuccessMock,
            error: toastErrorMock,
          },
        },
      ],
    }).compileComponents();
  });

  it('declenche un vrai evenement submit sur le formulaire bancaire sans rechargement natif', () => {
    const fixture = TestBed.createComponent(BankingOperationFormComponent);
    fixture.componentRef.setInput('direction', 'DEPOSIT');
    fixture.detectChanges();

    const form: HTMLFormElement | null = fixture.nativeElement.querySelector('form');
    expect(form).not.toBeNull();

    const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
    form?.dispatchEvent(submitEvent);
    fixture.detectChanges();

    expect(submitEvent.defaultPrevented).toBe(true);
  });
});