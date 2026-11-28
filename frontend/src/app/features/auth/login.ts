import { Component, ElementRef, OnDestroy, OnInit, inject, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { AuthService, formatUserDisplayName, sanitizeReturnUrl } from '../../core/auth/auth.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule],
  template: `
    <div class="login-page">
      <section class="brand-panel" aria-label="Présentation Jodaine Africa">
        <div class="brand-panel__inner">
          <div class="brand-header">
            <svg class="brand-logo-svg" viewBox="0 0 88 64" fill="none" aria-hidden="true">
              <rect x="8" y="34" width="10" height="16" rx="2" fill="#2F80ED" />
              <rect x="22" y="25" width="10" height="25" rx="2" fill="#2F80ED" />
              <rect x="36" y="16" width="10" height="34" rx="2" fill="#F7941D" />
              <path
                d="M4 53C24 58 54 53 76 33"
                stroke="#F7941D"
                stroke-width="3.2"
                stroke-linecap="round"
              />
              <path
                d="M65 32L77 32L76 44"
                stroke="#F7941D"
                stroke-width="3.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <div class="brand-wordmark">
              <span>JODAINE</span>
              <span>AFRICA</span>
            </div>
          </div>

          <p class="brand-tagline">Gestion intelligente, performance assurée.</p>

          <div class="brand-visual" aria-hidden="true">
            <svg class="brand-arrow-svg" viewBox="0 0 420 240" fill="none" preserveAspectRatio="none">
              <rect x="32" y="148" width="46" height="72" rx="6" fill="#2F80ED" fill-opacity="0.28" />
              <rect x="98" y="114" width="46" height="106" rx="6" fill="#2F80ED" fill-opacity="0.35" />
              <rect x="164" y="76" width="46" height="144" rx="6" fill="#2F80ED" fill-opacity="0.42" />
              <path
                d="M18 205C115 215 245 182 362 66"
                stroke="#F7941D"
                stroke-width="14"
                stroke-linecap="round"
              />
              <path
                d="M312 62L368 62L366 118"
                stroke="#F7941D"
                stroke-width="14"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>

          <footer class="brand-footer" aria-hidden="true">
            <span class="brand-footer__line"></span>
            <span class="brand-footer__text">JODAINE AFRICA</span>
            <span class="brand-footer__line"></span>
          </footer>
        </div>

        <svg class="brand-wave-mobile" viewBox="0 0 900 56" fill="none" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0H900V24C620 52 280 52 0 24V0Z" fill="#0A2A66" />
          <path
            d="M0 24C280 52 620 52 900 24"
            stroke="#F7941D"
            stroke-width="8"
            stroke-linecap="round"
          />
        </svg>
      </section>

      <main class="form-panel">
        <div class="login-card">
          <h1 class="login-card__title">Bienvenue</h1>
          <p class="login-card__subtitle">Connectez-vous à votre espace de gestion.</p>

          <form [formGroup]="form" (ngSubmit)="onSubmit()" novalidate>
            <div class="field-group">
              <label class="field-label" for="identifier">Identifiant</label>
              <div class="input-wrapper" [class.input-wrapper--invalid]="showIdentifierError()">
                <span class="input-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="none">
                    <circle cx="10" cy="6.5" r="3.2" stroke="currentColor" stroke-width="1.6" />
                    <path
                      d="M3.8 16.5C4.6 13.8 7 12.2 10 12.2C13 12.2 15.4 13.8 16.2 16.5"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                    />
                  </svg>
                </span>
                <input
                  #identifierInput
                  id="identifier"
                  type="text"
                  formControlName="identifier"
                  autocomplete="username"
                  placeholder="Nom d'utilisateur ou adresse e-mail"
                  (keydown.enter)="onSubmit()"
                />
              </div>
              @if (identifierErrorMessage(); as idErr) {
                <p class="field-error" role="alert">{{ idErr }}</p>
              }
            </div>

            <div class="field-group">
              <label class="field-label" for="password">Mot de passe</label>
              <div class="input-wrapper" [class.input-wrapper--invalid]="showPasswordError()">
                <span class="input-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="none">
                    <rect x="4.5" y="9" width="11" height="8" rx="2" stroke="currentColor" stroke-width="1.6" />
                    <path
                      d="M7 9V6.5C7 4.84315 8.34315 3.5 10 3.5C11.6569 3.5 13 4.84315 13 6.5V9"
                      stroke="currentColor"
                      stroke-width="1.6"
                      stroke-linecap="round"
                    />
                  </svg>
                </span>
                <input
                  #passwordInput
                  id="password"
                  [type]="showPassword() ? 'text' : 'password'"
                  formControlName="password"
                  autocomplete="current-password"
                  (keydown.enter)="onSubmit()"
                />
                <button
                  type="button"
                  class="toggle-password-btn"
                  [attr.aria-label]="showPassword() ? 'Masquer le mot de passe' : 'Afficher le mot de passe'"
                  [attr.aria-pressed]="showPassword()"
                  (click)="togglePasswordVisibility()"
                >
                  @if (showPassword()) {
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path
                        d="M3 3L17 17M8.5 8.6C8.1 9 7.9 9.5 7.9 10C7.9 11.16 8.84 12.1 10 12.1C10.5 12.1 11 11.9 11.4 11.5M6.3 6.4C4.5 7.4 3.2 8.9 2.5 10C4 12.7 6.8 14.5 10 14.5C11.6 14.5 13.1 14 14.4 13.2M11.6 5.7C16.2 6.5 17.5 10 17.5 10C17.1 10.7 16.6 11.4 16 12"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                  } @else {
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path
                        d="M2.5 10C4.2 6.8 7 5 10 5C13 5 15.8 6.8 17.5 10C15.8 13.2 13 15 10 15C7 15 4.2 13.2 2.5 10Z"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linejoin="round"
                      />
                      <circle cx="10" cy="10" r="2.3" stroke="currentColor" stroke-width="1.6" />
                    </svg>
                  }
                </button>
              </div>
              @if (passwordErrorMessage(); as pwdErr) {
                <p class="field-error" role="alert">{{ pwdErr }}</p>
              }
            </div>

            <button
              type="submit"
              class="submit-btn"
              [disabled]="submitting() || cooldownSeconds() > 0"
            >
              @if (submitting()) {
                Connexion en cours…
              } @else if (cooldownSeconds() > 0) {
                Réessayez dans {{ cooldownSeconds() }} s
              } @else {
                Se connecter
              }
            </button>
          </form>

          <div class="login-card__footer">
            <span class="login-card__divider"></span>
            <p class="login-card__notice">Accès réservé au personnel autorisé.</p>
          </div>
        </div>
      </main>
    </div>
  `,
  styles: [`
    :host {
      --ja-navy: #0a2a66;
      --ja-btn: #0b4a94;
      --ja-light-blue: #2f80ed;
      --ja-orange: #f7941d;
      --ja-bg: #f4f7fc;
      display: block;
      min-height: 100dvh;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    .login-page {
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      background: var(--ja-bg);
    }

    .brand-panel {
      position: relative;
      background: linear-gradient(160deg, #0d357c 0%, var(--ja-navy) 65%, #071e4a 100%);
      color: #ffffff;
      padding: 2rem 1.5rem 2.75rem;
      text-align: center;
    }

    .brand-panel__inner {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.75rem;
    }

    .brand-header {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.65rem;
    }

    .brand-logo-svg {
      width: 4.5rem;
      height: 3.25rem;
      flex-shrink: 0;
    }

    .brand-wordmark {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      color: var(--ja-light-blue);
      font-weight: 800;
      font-size: 1.55rem;
      line-height: 1.02;
      letter-spacing: 0.03em;
    }

    .brand-tagline {
      margin: 0;
      font-style: italic;
      font-size: 0.95rem;
      color: #ffffff;
      opacity: 0.95;
    }

    .brand-visual {
      display: none;
    }

    .brand-footer {
      display: none;
    }

    .brand-wave-mobile {
      position: absolute;
      left: 0;
      right: 0;
      bottom: -1px;
      width: 100%;
      height: 2.25rem;
      display: block;
    }

    .form-panel {
      flex: 1;
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding: 1.5rem 1.25rem 2.5rem;
      background: #ffffff;
    }

    .login-card {
      width: 100%;
      max-width: 26rem;
      background: #ffffff;
      border-radius: 1.25rem;
      padding: 0.5rem 0.25rem;
    }

    .login-card__title {
      margin: 0;
      text-align: center;
      font-size: 1.85rem;
      font-weight: 800;
      color: var(--ja-navy);
      letter-spacing: -0.015em;
    }

    .login-card__subtitle {
      margin: 0.4rem 0 1.5rem;
      text-align: center;
      font-size: 0.925rem;
      color: #475569;
    }

    .field-group {
      margin-bottom: 1.1rem;
    }

    .field-label {
      display: block;
      margin-bottom: 0.4rem;
      font-size: 0.875rem;
      font-weight: 600;
      color: #1e293b;
    }

    .input-wrapper {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      min-height: 2.85rem;
      padding: 0 0.85rem;
      border: 1px solid #cbd5e1;
      border-radius: 0.625rem;
      background: #f8fafc;
      transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease;
    }

    .input-wrapper:focus-within {
      border-color: var(--ja-btn);
      background: #ffffff;
      box-shadow: 0 0 0 3px rgba(11, 74, 148, 0.14);
    }

    .input-wrapper--invalid {
      border-color: #b91c1c;
    }

    .input-icon {
      display: inline-flex;
      width: 1.15rem;
      height: 1.15rem;
      color: #64748b;
      flex-shrink: 0;
    }

    .input-icon svg {
      width: 100%;
      height: 100%;
    }

    .input-wrapper input {
      flex: 1;
      min-width: 0;
      border: 0;
      background: transparent;
      color: #0f172a;
      font-size: 0.925rem;
      font-family: inherit;
      outline: none;
    }

    .input-wrapper input::placeholder {
      color: #94a3b8;
    }

    .toggle-password-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2rem;
      height: 2rem;
      margin-right: -0.35rem;
      padding: 0;
      border: 0;
      border-radius: 0.4rem;
      background: transparent;
      color: #64748b;
      cursor: pointer;
    }

    .toggle-password-btn:hover,
    .toggle-password-btn:focus-visible {
      color: var(--ja-navy);
      background: #e2e8f0;
      outline: 2px solid var(--ja-btn);
      outline-offset: 1px;
    }

    .toggle-password-btn svg {
      width: 1.15rem;
      height: 1.15rem;
    }

    .field-error {
      margin: 0.35rem 0 0;
      font-size: 0.8125rem;
      color: #b91c1c;
    }

    .submit-btn {
      width: 100%;
      margin-top: 0.5rem;
      min-height: 2.95rem;
      padding: 0.7rem 1.25rem;
      border: 0;
      border-radius: 0.625rem;
      background: var(--ja-btn);
      color: #ffffff;
      font-size: 0.975rem;
      font-weight: 700;
      font-family: inherit;
      cursor: pointer;
      transition: background-color 0.15s ease, opacity 0.15s ease;
    }

    .submit-btn:hover:not(:disabled) {
      background: #083973;
    }

    .submit-btn:focus-visible {
      outline: 2px solid var(--ja-orange);
      outline-offset: 2px;
    }

    .submit-btn:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }

    .login-card__footer {
      margin-top: 1.5rem;
      text-align: center;
    }

    .login-card__divider {
      display: block;
      height: 1px;
      background: #e2e8f0;
      margin-bottom: 0.85rem;
    }

    .login-card__notice {
      margin: 0;
      font-size: 0.8125rem;
      color: #64748b;
    }

    @media (min-width: 900px) {
      .login-page {
        flex-direction: row;
      }

      .brand-panel {
        flex: 0 0 46%;
        padding: 3rem 2.5rem 2rem;
        text-align: left;
      }

      .brand-panel__inner {
        height: 100%;
        align-items: flex-start;
        justify-content: space-between;
        gap: 1.5rem;
      }

      .brand-header {
        justify-content: flex-start;
      }

      .brand-logo-svg {
        width: 5.5rem;
        height: 4rem;
      }

      .brand-wordmark {
        font-size: 2rem;
      }

      .brand-tagline {
        font-size: 1.15rem;
      }

      .brand-visual {
        display: block;
        width: 100%;
        margin: auto 0;
      }

      .brand-arrow-svg {
        width: 100%;
        max-width: 26rem;
        height: auto;
        display: block;
      }

      .brand-footer {
        display: flex;
        align-items: center;
        gap: 0.85rem;
        width: 100%;
        font-size: 0.75rem;
        font-weight: 600;
        letter-spacing: 0.14em;
        color: rgba(255, 255, 255, 0.75);
      }

      .brand-footer__line {
        flex: 1;
        height: 1px;
        background: rgba(255, 255, 255, 0.25);
      }

      .brand-wave-mobile {
        display: none;
      }

      .form-panel {
        flex: 1;
        align-items: center;
        padding: 2.5rem;
        background: var(--ja-bg);
      }

      .login-card {
        padding: 2.25rem 2rem;
        box-shadow: 0 18px 40px -12px rgba(10, 42, 102, 0.12), 0 4px 12px -4px rgba(15, 23, 42, 0.06);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .input-wrapper,
      .submit-btn {
        transition: none;
      }
    }
  `],
})
export class LoginComponent implements OnInit, OnDestroy {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);

  private readonly identifierInput = viewChild<ElementRef<HTMLInputElement>>('identifierInput');
  private readonly passwordInput = viewChild<ElementRef<HTMLInputElement>>('passwordInput');

  protected readonly showPassword = signal(false);
  protected readonly submitting = signal(false);
  protected readonly cooldownSeconds = signal(0);
  protected readonly serverFieldErrors = signal<Record<string, string>>({});

  private cooldownTimer: ReturnType<typeof setInterval> | null = null;

  protected readonly form = this.fb.group({
    identifier: ['', [Validators.required]],
    password: ['', [Validators.required]],
  });

  ngOnInit(): void {
    queueMicrotask(() => {
      this.identifierInput()?.nativeElement.focus();
    });
  }

  ngOnDestroy(): void {
    this.clearCooldownTimer();
  }

  protected togglePasswordVisibility(): void {
    this.showPassword.update((v) => !v);
  }

  protected showIdentifierError(): boolean {
    return Boolean(this.identifierErrorMessage());
  }

  protected showPasswordError(): boolean {
    return Boolean(this.passwordErrorMessage());
  }

  protected identifierErrorMessage(): string | null {
    const srv = this.serverFieldErrors()['identifier'];
    if (srv) {
      return srv;
    }
    const ctrl = this.form.controls.identifier;
    if (ctrl.touched && ctrl.hasError('required')) {
      return "L'identifiant est obligatoire.";
    }
    return null;
  }

  protected passwordErrorMessage(): string | null {
    const srv = this.serverFieldErrors()['password'];
    if (srv) {
      return srv;
    }
    const ctrl = this.form.controls.password;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'Le mot de passe est obligatoire.';
    }
    return null;
  }

  protected onSubmit(): void {
    if (this.submitting() || this.cooldownSeconds() > 0) {
      return;
    }

    this.serverFieldErrors.set({});

    const rawIdentifier = this.form.controls.identifier.value;
    const trimmedIdentifier = rawIdentifier.trim();
    if (rawIdentifier !== trimmedIdentifier) {
      this.form.controls.identifier.setValue(trimmedIdentifier);
    }

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);

    this.auth
      .login({
        identifier: trimmedIdentifier,
        password: this.form.controls.password.value,
      })
      .subscribe({
        next: (user) => {
          this.submitting.set(false);
          const displayName = formatUserDisplayName(user);
          this.toast.success(`Bienvenue, ${displayName} !`);

          const rawReturn = this.route.snapshot.queryParamMap.get('returnUrl');
          const safeReturn = sanitizeReturnUrl(rawReturn) ?? '/accueil';
          void this.router.navigateByUrl(safeReturn);
        },
        error: (err: ApiError) => {
          this.submitting.set(false);

          if (err.code === 'too_many_attempts' || err.status === 429) {
            const seconds = Math.max(1, Math.ceil(err.retryAfter ?? 60));
            const minutes = Math.max(1, Math.ceil(seconds / 60));
            this.toast.warning(
              `Trop de tentatives. Réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}.`,
            );
            this.startCooldown(seconds);
            return;
          }

          if (err.code === 'validation_error' || err.status === 400) {
            const fieldMap: Record<string, string> = {};
            if (err.errors) {
              for (const [key, messages] of Object.entries(err.errors)) {
                if (messages.length > 0) {
                  fieldMap[key] = messages[0];
                }
              }
            }
            this.serverFieldErrors.set(fieldMap);
            return;
          }

          if (err.code === 'invalid_credentials' || err.status === 401) {
            this.toast.error('Identifiant ou mot de passe incorrect.');
            this.form.controls.password.setValue('');
            this.form.controls.password.markAsUntouched();
            this.passwordInput()?.nativeElement.focus();
          }
        },
      });
  }

  private startCooldown(seconds: number): void {
    this.clearCooldownTimer();
    this.cooldownSeconds.set(seconds);

    this.cooldownTimer = setInterval(() => {
      const next = this.cooldownSeconds() - 1;
      if (next <= 0) {
        this.clearCooldownTimer();
        this.cooldownSeconds.set(0);
      } else {
        this.cooldownSeconds.set(next);
      }
    }, 1000);
  }

  private clearCooldownTimer(): void {
    if (this.cooldownTimer !== null) {
      clearInterval(this.cooldownTimer);
      this.cooldownTimer = null;
    }
  }
}