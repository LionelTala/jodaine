import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/toast/toast';
import { LoginComponent } from './login';

@Component({ selector: 'app-home-stub', template: '' })
class HomeStubComponent {}

describe('LoginComponent - soumission DOM reelle', () => {
  const loginMock = vi.fn();
  const toastErrorMock = vi.fn();
  const toastSuccessMock = vi.fn();
  const toastInfoMock = vi.fn();

  beforeEach(async () => {
    loginMock.mockReset();
    toastErrorMock.mockReset();
    toastSuccessMock.mockReset();
    toastInfoMock.mockReset();
    loginMock.mockReturnValue(
      of({
        id: 1,
        username: 'admin',
        email: 'admin@jodaine.cm',
        first_name: 'Admin',
        last_name: 'Jodaine',
        role: 'ADMIN',
        permissions: [],
      }),
    );

    await TestBed.configureTestingModule({
      imports: [LoginComponent, HomeStubComponent],
      providers: [
        provideRouter([
          { path: 'accueil', component: HomeStubComponent },
          { path: '**', redirectTo: 'accueil' },
        ]),
        { provide: AuthService, useValue: { login: loginMock } },
        {
          provide: ToastService,
          useValue: {
            error: toastErrorMock,
            success: toastSuccessMock,
            info: toastInfoMock,
          },
        },
      ],
    }).compileComponents();
  });

  it('declenche AuthService.login lors dun vrai evenement submit sur le formulaire', () => {
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();

    const inputs: HTMLInputElement[] = Array.from(fixture.nativeElement.querySelectorAll('form input'));
    expect(inputs.length).toBeGreaterThanOrEqual(2);

    inputs[0].value = 'admin@jodaine.cm';
    inputs[0].dispatchEvent(new Event('input'));
    inputs[1].value = 'MotDePasse123!';
    inputs[1].dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form: HTMLFormElement | null = fixture.nativeElement.querySelector('form');
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(loginMock).toHaveBeenCalledTimes(1);
    expect(loginMock).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'admin@jodaine.cm',
        password: 'MotDePasse123!',
      }),
    );
  });
});
