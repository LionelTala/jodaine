import { Component, inject, signal } from '@angular/core';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';

function passwordsMatchValidator(group: AbstractControl): ValidationErrors | null {
  const next = group.get('new_password')?.value;
  const confirm = group.get('new_password_confirm')?.value;
  if (!next || !confirm) {
    return null;
  }
  return next === confirm ? null : { passwordMismatch: true };
}

@Component({
  selector: 'app-change-password',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="cp-card">
      <div class="cp-card__header">
        <h1>Changer mon mot de passe</h1>
        <p>Choisissez un mot de passe d'au moins 6 caractères pour sécuriser votre compte.</p>
      </div>

      <form [formGroup]="form" (ngSubmit)="onSubmit()" novalidate>
        <div class="cp-field">
          <label for="old_password">Ancien mot de passe</label>
          <div class="cp-input-box">
            <input
              id="old_password"
              [type]="showOld() ? 'text' : 'password'"
              formControlName="old_password"
              autocomplete="current-password"
            />
            <button
              type="button"
              class="cp-eye"
              [attr.aria-label]="showOld() ? 'Masquer l’ancien mot de passe' : 'Afficher l’ancien mot de passe'"
              (click)="showOld.update((v) => !v)"
            >
              {{ showOld() ? 'Masquer' : 'Afficher' }}
            </button>
          </div>
          @if (oldPasswordError(); as err) {
            <p class="cp-error" role="alert">{{ err }}</p>
          }
        </div>

        <div class="cp-field">
          <label for="new_password">Nouveau mot de passe</label>
          <div class="cp-input-box">
            <input
              id="new_password"
              [type]="showNew() ? 'text' : 'password'"
              formControlName="new_password"
              autocomplete="new-password"
            />
            <button
              type="button"
              class="cp-eye"
              [attr.aria-label]="showNew() ? 'Masquer le nouveau mot de passe' : 'Afficher le nouveau mot de passe'"
              (click)="showNew.update((v) => !v)"
            >
              {{ showNew() ? 'Masquer' : 'Afficher' }}
            </button>
          </div>
          @if (newPasswordError(); as err) {
            <p class="cp-error" role="alert">{{ err }}</p>
          }
        </div>

        <div class="cp-field">
          <label for="new_password_confirm">Confirmer le nouveau mot de passe</label>
          <div class="cp-input-box">
            <input
              id="new_password_confirm"
              [type]="showConfirm() ? 'text' : 'password'"
              formControlName="new_password_confirm"
              autocomplete="new-password"
            />
            <button
              type="button"
              class="cp-eye"
              [attr.aria-label]="showConfirm() ? 'Masquer la confirmation du mot de passe' : 'Afficher la confirmation du mot de passe'"
              (click)="showConfirm.update((v) => !v)"
            >
              {{ showConfirm() ? 'Masquer' : 'Afficher' }}
            </button>
          </div>
          @if (confirmPasswordError(); as err) {
            <p class="cp-error" role="alert">{{ err }}</p>
          }
        </div>

        <div class="cp-actions">
          <button type="submit" class="cp-submit" [disabled]="submitting()">
            {{ submitting() ? 'Enregistrement…' : 'Enregistrer le mot de passe' }}
          </button>
          <a routerLink="/" class="cp-cancel">Retour à l'accueil</a>
        </div>
      </form>
    </section>
  `,
  styles: [`
    .cp-card {
      max-width: 30rem;
      margin: 0 auto;
      background: #ffffff;
      border-radius: 1rem;
      padding: 1.75rem;
      box-shadow: 0 10px 25px -10px rgba(10, 42, 102, 0.14);
    }

    .cp-card__header h1 {
      margin: 0 0 0.35rem;
      font-size: 1.35rem;
      color: #0a2a66;
    }

    .cp-card__header p {
      margin: 0 0 1.5rem;
      font-size: 0.9rem;
      color: #475569;
    }

    .cp-field {
      margin-bottom: 1.1rem;
    }

    .cp-field label {
      display: block;
      margin-bottom: 0.35rem;
      font-size: 0.875rem;
      font-weight: 600;
      color: #1e293b;
    }

    .cp-input-box {
      display: flex;
      align-items: center;
      border: 1px solid #cbd5e1;
      border-radius: 0.5rem;
      background: #f8fafc;
      padding-right: 0.35rem;
    }

    .cp-input-box:focus-within {
      border-color: #0b4a94;
      background: #ffffff;
      box-shadow: 0 0 0 3px rgba(11, 74, 148, 0.14);
    }

    .cp-input-box input {
      flex: 1;
      min-width: 0;
      border: 0;
      background: transparent;
      padding: 0.65rem 0.75rem;
      font-size: 0.925rem;
      font-family: inherit;
      color: #0f172a;
      outline: none;
    }

    .cp-eye {
      border: 0;
      background: transparent;
      color: #0b4a94;
      font-size: 0.78rem;
      font-weight: 600;
      padding: 0.35rem 0.5rem;
      border-radius: 0.375rem;
      cursor: pointer;
    }

    .cp-eye:hover,
    .cp-eye:focus-visible {
      background: #e2e8f0;
      outline: 2px solid #0b4a94;
    }

    .cp-error {
      margin: 0.35rem 0 0;
      font-size: 0.8125rem;
      color: #b91c1c;
    }

    .cp-actions {
      display: flex;
      align-items: center;
      gap: 1rem;
      margin-top: 1.25rem;
      flex-wrap: wrap;
    }

    .cp-submit {
      border: 0;
      border-radius: 0.5rem;
      background: #0b4a94;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.925rem;
      padding: 0.7rem 1.2rem;
      cursor: pointer;
    }

    .cp-submit:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }

    .cp-cancel {
      color: #475569;
      font-size: 0.875rem;
      text-decoration: none;
    }

    .cp-cancel:hover {
      text-decoration: underline;
    }
  `],
})
export class ChangePasswordComponent {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly showOld = signal(false);
  protected readonly showNew = signal(false);
  protected readonly showConfirm = signal(false);
  protected readonly submitting = signal(false);
  protected readonly serverErrors = signal<Record<string, string>>({});

  protected readonly form = this.fb.group(
    {
      old_password: ['', [Validators.required]],
      new_password: ['', [Validators.required, Validators.minLength(6)]],
      new_password_confirm: ['', [Validators.required]],
    },
    { validators: passwordsMatchValidator },
  );

  protected oldPasswordError(): string | null {
    const srv = this.serverErrors()['old_password'];
    if (srv) {
      return srv;
    }
    const ctrl = this.form.controls.old_password;
    if (ctrl.touched && ctrl.hasError('required')) {
      return "L'ancien mot de passe est obligatoire.";
    }
    return null;
  }

  protected newPasswordError(): string | null {
    const srv = this.serverErrors()['new_password'];
    if (srv) {
      return srv;
    }
    const ctrl = this.form.controls.new_password;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'Le nouveau mot de passe est obligatoire.';
    }
    if (ctrl.touched && ctrl.hasError('minlength')) {
      return 'Le nouveau mot de passe doit contenir au moins 6 caractères.';
    }
    return null;
  }

  protected confirmPasswordError(): string | null {
    const srv = this.serverErrors()['new_password_confirm'];
    if (srv) {
      return srv;
    }
    const ctrl = this.form.controls.new_password_confirm;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'La confirmation du mot de passe est obligatoire.';
    }
    if (ctrl.touched && this.form.hasError('passwordMismatch')) {
      return 'Les mots de passe ne correspondent pas.';
    }
    return null;
  }

  protected onSubmit(): void {
    if (this.submitting()) {
      return;
    }

    this.serverErrors.set({});

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    const values = this.form.getRawValue();

    this.auth.changePassword(values).subscribe({
      next: (detail) => {
        this.submitting.set(false);
        this.toast.success(detail || 'Votre mot de passe a été modifié.');
        this.form.reset();
      },
      error: (err: ApiError) => {
        this.submitting.set(false);

        if (err.code === 'too_many_attempts' || err.status === 429) {
          this.toast.warning('Trop de tentatives. Réessayez plus tard.');
          return;
        }

        if (err.errors) {
          const map: Record<string, string> = {};
          for (const [key, messages] of Object.entries(err.errors)) {
            if (messages.length > 0) {
              map[key] = messages[0];
            }
          }
          this.serverErrors.set(map);
        }
      },
    });
  }
}
