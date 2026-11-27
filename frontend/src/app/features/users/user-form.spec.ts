import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastService } from '../../core/toast/toast';
import { UserFormComponent } from './user-form';
import { UsersService } from './users.service';

describe('UserFormComponent - soumission DOM reelle', () => {
  const createMock = vi.fn();
  const updateMock = vi.fn();
  const toastSuccessMock = vi.fn();
  const toastErrorMock = vi.fn();

  beforeEach(async () => {
    createMock.mockReset();
    updateMock.mockReset();
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();

    createMock.mockReturnValue(
      of({
        id: 5,
        username: 'caissier01',
        first_name: 'Paul',
        last_name: 'Nguema',
        email: null,
        role: 'EMPLOYEE',
        is_active: true,
        date_joined: '2026-11-23',
        last_login: null,
        can: {
          edit: true,
          toggle_active: true,
          change_role: true,
          reset_password: true,
          manage_permissions: true,
        },
        extra_permissions: [],
        effective_permissions: [],
      }),
    );

    await TestBed.configureTestingModule({
      imports: [UserFormComponent],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        {
          provide: UsersService,
          useValue: {
            create: createMock,
            update: updateMock,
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

  it('soumet le formulaire utilisateur via un vrai evenement submit du DOM', () => {
    const fixture = TestBed.createComponent(UserFormComponent);
    fixture.detectChanges();

    const usernameEl = fixture.nativeElement.querySelector('#username') as HTMLInputElement | null;
    const firstNameEl = fixture.nativeElement.querySelector('#first_name') as HTMLInputElement | null;
    const lastNameEl = fixture.nativeElement.querySelector('#last_name') as HTMLInputElement | null;
    const roleEl = fixture.nativeElement.querySelector('#role') as HTMLSelectElement | null;

    if (usernameEl) {
      usernameEl.value = 'caissier01';
      usernameEl.dispatchEvent(new Event('input'));
    }
    if (firstNameEl) {
      firstNameEl.value = 'Paul';
      firstNameEl.dispatchEvent(new Event('input'));
    }
    if (lastNameEl) {
      lastNameEl.value = 'Nguema';
      lastNameEl.dispatchEvent(new Event('input'));
    }
    if (roleEl) {
      roleEl.value = 'EMPLOYEE';
      roleEl.dispatchEvent(new Event('change'));
    }

    const pwInputs: HTMLInputElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('form input[type="password"]'),
    );
    for (const pw of pwInputs) {
      pw.value = 'SecretPass123!';
      pw.dispatchEvent(new Event('input'));
    }

    fixture.detectChanges();
    const form: HTMLFormElement | null = fixture.nativeElement.querySelector('form');
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        username: 'caissier01',
        first_name: 'Paul',
        last_name: 'Nguema',
        role: 'EMPLOYEE',
      }),
    );
  });
});