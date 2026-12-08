import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../core/auth/auth.service';
import { StockApiService } from '../../core/stock/stock.api';
import { ToastService } from '../../core/toast/toast';
import { StockReceiptsComponent } from './stock-receipts';

describe('StockReceiptsComponent - soumission DOM reelle', () => {
  const createReceiptMock = vi.fn();

  beforeEach(async () => {
    TestBed.resetTestingModule();
    createReceiptMock.mockReset();
    createReceiptMock.mockReturnValue(of({ id: 1 }));

    await TestBed.configureTestingModule({
      imports: [StockReceiptsComponent],
      providers: [
        provideRouter([]),
        {
          provide: StockApiService,
          useValue: {
            createReceipt: createReceiptMock,
            listMovements: vi.fn().mockReturnValue(of({ count: 0, page: 1, page_size: 10, results: [] })),
            listLevels: vi.fn().mockReturnValue(of({ count: 0, page: 1, page_size: 50, results: [] })),
          },
        },
        {
          provide: AuthService,
          useValue: {
            user: signal(null).asReadonly(),
            hasPermission: vi.fn().mockReturnValue(true),
          },
        },
        {
          provide: ToastService,
          useValue: {
            success: vi.fn(),
            error: vi.fn(),
            warning: vi.fn(),
            info: vi.fn(),
          },
        },
      ],
    }).compileComponents();
  });

  it('declenche un evenement submit sur le formulaire dentree de stock', () => {
    const fixture = TestBed.createComponent(StockReceiptsComponent);
    fixture.detectChanges();

    const form: HTMLFormElement | null = fixture.nativeElement.querySelector('form');
    expect(form).not.toBeNull();
    const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
    form?.dispatchEvent(submitEvent);
    fixture.detectChanges();

    expect(submitEvent.defaultPrevented).toBe(true);
  });
});