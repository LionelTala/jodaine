import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';

import {
  formatUserDisplayName,
  formatUserRoleLabel,
  getUserInitials,
} from '../../core/auth/auth.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import { UserDetail, UsersService } from './users.service';

@Component({
  selector: 'app-user-detail-modal',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    @if (open) {
      <div
        class="modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-detail-title"
        (click)="onBackdropClick($event)"
      >
        <div class="modal-card">
          <div class="modal-header">
            <h2 id="user-detail-title">Détails de l'utilisateur</h2>
            <button
              type="button"
              class="modal-close"
              aria-label="Fermer la fenêtre"
              (click)="close.emit()"
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              </svg>
            </button>
          </div>

          @if (loading()) {
            <p class="modal-status" role="status">Chargement des informations…</p>
          } @else if (errorMessage(); as msg) {
            <p class="modal-error" role="alert">{{ msg }}</p>
          } @else if (detail(); as u) {
            <div class="detail-identity">
              <span class="detail-avatar" aria-hidden="true">{{ getInitials(u) }}</span>
              <div>
                <div class="detail-name">{{ formatName(u) }}</div>
                <div class="detail-username">{{ '@' + u.username }}</div>
              </div>
              <span
                class="status-pill"
                [class.status-pill--active]="u.is_active"
                [class.status-pill--inactive]="!u.is_active"
              >
                {{ u.is_active ? 'Actif' : 'Inactif' }}
              </span>
            </div>

            <dl class="detail-meta">
              <div>
                <dt>Adresse e-mail</dt>
                <dd>{{ u.email || 'Non renseignée' }}</dd>
              </div>
              <div>
                <dt>Dépôt rattaché</dt>
                <dd>
                  @if (u.role === 'EMPLOYEE') {
                    {{ u.depot ? (u.depot.code + ' — ' + u.depot.name) : 'Non assigné' }}
                  } @else {
                    — (Global)
                  }
                </dd>
              </div>
              <div>
                <dt>Type de compte</dt>
                <dd>
                  <span class="role-pill" [class]="'role-pill role-pill--' + u.role">
                    {{ formatRole(u.role) }}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Inscrit le</dt>
                <dd>{{ formatDate(u.date_joined) }}</dd>
              </div>
              <div>
                <dt>Dernière connexion</dt>
                <dd>{{ u.last_login ? formatDate(u.last_login) : 'Jamais' }}</dd>
              </div>
            </dl>

            

            <div class="detail-nav-actions">
              <a
                [routerLink]="['/utilisateurs', u.id, 'permissions']"
                class="btn-secondary"
                (click)="close.emit()"
              >
                {{ u.can.manage_permissions ? 'Gérer les permissions' : 'Voir les permissions' }}
              </a>
              <a
                [routerLink]="['/utilisateurs', u.id, 'historique']"
                class="btn-secondary"
                (click)="close.emit()"
              >
                Historique
              </a>
            </div>

            <div class="detail-perms">
              <h3>Permissions effectives</h3>
              @if (u.effective_permissions.length > 0) {
                <ul class="perm-list">
                  @for (perm of u.effective_permissions; track perm) {
                    <li class="perm-chip">{{ perm }}</li>
                  }
                </ul>
              } @else {
                <p class="detail-muted">Aucune permission effective attribuée.</p>
              }
            </div>

            @if (u.can.reset_password) {
              <div class="reset-box">
                <button
                  type="button"
                  class="btn-secondary"
                  (click)="showResetForm.update((v) => !v)"
                >
                  Réinitialiser le mot de passe
                </button>

                @if (showResetForm()) {
                  <form [formGroup]="resetForm" (ngSubmit)="submitReset(u)" novalidate class="reset-form">
                    <div class="reset-field">
                      <label for="reset_new_password">Nouveau mot de passe</label>
                      <input
                        id="reset_new_password"
                        type="password"
                        formControlName="new_password"
                        autocomplete="new-password"
                      />
                      @if (resetFieldError('new_password'); as err) {
                        <p class="field-err" role="alert">{{ err }}</p>
                      }
                    </div>

                    <div class="reset-field">
                      <label for="reset_new_password_confirm">Confirmer le mot de passe</label>
                      <input
                        id="reset_new_password_confirm"
                        type="password"
                        formControlName="new_password_confirm"
                        autocomplete="new-password"
                      />
                      @if (resetFieldError('new_password_confirm'); as err) {
                        <p class="field-err" role="alert">{{ err }}</p>
                      }
                    </div>

                    @if (resetMismatch()) {
                      <p class="field-err" role="alert">Les mots de passe ne correspondent pas.</p>
                    }

                    <div class="reset-actions">
                      <button type="submit" class="btn-primary" [disabled]="resetSubmitting()">
                        {{ resetSubmitting() ? 'Enregistrement…' : 'Valider la réinitialisation' }}
                      </button>
                      <button
                        type="button"
                        class="btn-secondary"
                        (click)="showResetForm.set(false)"
                      >
                        Annuler
                      </button>
                    </div>
                  </form>
                }
              </div>
            }
          }
        </div>
      </div>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(10, 42, 102, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 200;
    }

    .modal-card {
      width: 100%;
      max-width: 34rem;
      max-height: 90dvh;
      overflow-y: auto;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.5rem;
      box-shadow: 0 20px 45px -10px rgba(10, 42, 102, 0.25);
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1.25rem;
    }

    .modal-header h2 {
      margin: 0;
      font-size: 1.2rem;
      color: var(--jd-navy);
    }

    .modal-close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2rem;
      height: 2rem;
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      background: var(--jd-card);
      color: var(--jd-muted);
      cursor: pointer;
    }

    .modal-close:hover,
    .modal-close:focus-visible {
      color: var(--jd-text);
      background: var(--jd-bg);
      outline: 2px solid var(--jd-blue-light);
    }

    .modal-close svg {
      width: 1rem;
      height: 1rem;
    }

    .detail-identity {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      padding-bottom: 1rem;
      border-bottom: 1px solid var(--jd-border);
      margin-bottom: 1rem;
      flex-wrap: wrap;
    }

    .detail-avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2.75rem;
      height: 2.75rem;
      border-radius: 999px;
      background: var(--jd-navy);
      color: #ffffff;
      font-weight: 800;
      font-size: 0.95rem;
    }

    .detail-name {
      font-weight: 700;
      color: var(--jd-text);
      font-size: 1.05rem;
    }

    .detail-username {
      color: var(--jd-muted);
      font-size: 0.85rem;
    }

    .detail-meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 0.9rem;
      margin: 0 0 1rem;
    }

    .detail-meta dt {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--jd-muted);
      margin-bottom: 0.2rem;
    }

    .detail-meta dd {
      margin: 0;
      font-size: 0.9rem;
      color: var(--jd-text);
      font-weight: 500;
    }

    .detail-nav-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 1.15rem;
      padding-bottom: 1rem;
      border-bottom: 1px solid var(--jd-border);
    }

    .role-pill {
      display: inline-block;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .role-pill--SUPER_ADMIN {
      background: rgba(247, 148, 29, 0.16);
      color: #b45309;
    }

    .role-pill--ADMIN {
      background: rgba(11, 74, 148, 0.14);
      color: var(--jd-blue);
    }

    .role-pill--EMPLOYEE {
      background: rgba(91, 107, 130, 0.16);
      color: var(--jd-muted);
    }

    .status-pill {
      margin-left: auto;
      display: inline-block;
      padding: 0.2rem 0.65rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .status-pill--active {
      background: rgba(30, 142, 90, 0.14);
      color: var(--jd-success);
    }

    .status-pill--inactive {
      background: rgba(91, 107, 130, 0.16);
      color: var(--jd-muted);
    }

    .detail-perms h3 {
      margin: 0 0 0.5rem;
      font-size: 0.9rem;
      color: var(--jd-navy);
    }

    .perm-list {
      list-style: none;
      margin: 0 0 1.25rem;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }

    .perm-chip {
      background: var(--jd-bg);
      border: 1px solid var(--jd-border);
      border-radius: 0.4rem;
      padding: 0.25rem 0.55rem;
      font-size: 0.78rem;
      color: var(--jd-text);
    }

    .detail-muted {
      margin: 0 0 1.25rem;
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .reset-box {
      border-top: 1px solid var(--jd-border);
      padding-top: 1rem;
    }

    .reset-form {
      margin-top: 0.9rem;
      background: var(--jd-bg);
      border: 1px solid var(--jd-border);
      border-radius: 0.75rem;
      padding: 1rem;
    }

    .reset-field {
      margin-bottom: 0.85rem;
    }

    .reset-field label {
      display: block;
      font-size: 0.825rem;
      font-weight: 600;
      margin-bottom: 0.3rem;
      color: var(--jd-text);
    }

    .reset-field input {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      background: var(--jd-card);
      padding: 0.55rem 0.7rem;
      font-size: 0.875rem;
      font-family: inherit;
      color: var(--jd-text);
    }

    .reset-field input:focus {
      outline: none;
      border-color: var(--jd-blue-light);
      box-shadow: 0 0 0 3px rgba(47, 128, 237, 0.16);
    }

    .field-err {
      margin: 0.3rem 0 0;
      font-size: 0.78rem;
      color: var(--jd-danger);
    }

    .reset-actions {
      display: flex;
      gap: 0.65rem;
      flex-wrap: wrap;
    }

    .btn-primary {
      border: 0;
      border-radius: 0.5rem;
      background: var(--jd-blue);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.85rem;
      padding: 0.55rem 0.95rem;
      cursor: pointer;
    }

    .btn-primary:hover:not(:disabled) {
      background: var(--jd-navy);
    }

    .btn-primary:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      text-decoration: none;
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-weight: 600;
      font-size: 0.85rem;
      padding: 0.55rem 0.9rem;
      cursor: pointer;
    }

    .btn-secondary:hover,
    .btn-secondary:focus-visible {
      background: var(--jd-bg);
      outline: 2px solid var(--jd-blue-light);
    }

    .modal-status {
      color: var(--jd-muted);
      font-size: 0.9rem;
    }

    .modal-error {
      color: var(--jd-danger);
      font-size: 0.9rem;
    }
  `],
})
export class UserDetailModalComponent implements OnChanges {
  private readonly usersService = inject(UsersService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);

  @Input() userId: number | string | null = null;
  @Input() open = false;
  @Output() close = new EventEmitter<void>();

  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly detail = signal<UserDetail | null>(null);
  protected readonly showResetForm = signal(false);
  protected readonly resetSubmitting = signal(false);
  protected readonly resetServerErrors = signal<Record<string, string>>({});

  protected readonly resetForm = this.fb.group({
    new_password: ['', [Validators.required, Validators.minLength(6)]],
    new_password_confirm: ['', [Validators.required]],
  });

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['open'] || changes['userId']) && this.open && this.userId !== null) {
      this.showResetForm.set(false);
      this.resetServerErrors.set({});
      this.resetForm.reset();
      this.fetchDetail(this.userId);
    }
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.close.emit();
    }
  }

  protected getInitials(u: UserDetail): string {
    return getUserInitials(u);
  }

  protected formatName(u: UserDetail): string {
    return formatUserDisplayName(u);
  }

  protected formatRole(role: UserDetail['role']): string {
    return formatUserRoleLabel(role);
  }

  protected formatDate(iso: string): string {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) {
      return iso;
    }
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  }

  protected resetMismatch(): boolean {
    const p1 = this.resetForm.controls.new_password.value;
    const p2 = this.resetForm.controls.new_password_confirm.value;
    if (!p1 || !p2) {
      return false;
    }
    return this.resetForm.controls.new_password_confirm.touched && p1 !== p2;
  }

  protected resetFieldError(field: 'new_password' | 'new_password_confirm'): string | null {
    const srv = this.resetServerErrors()[field];
    if (srv) {
      return srv;
    }
    const ctrl = this.resetForm.controls[field];
    if (ctrl.touched && ctrl.hasError('required')) {
      return field === 'new_password'
        ? 'Le nouveau mot de passe est obligatoire.'
        : 'La confirmation est obligatoire.';
    }
    if (field === 'new_password' && ctrl.touched && ctrl.hasError('minlength')) {
      return 'Le mot de passe doit contenir au moins 6 caractères.';
    }
    return null;
  }

  protected submitReset(user: UserDetail): void {
    if (this.resetSubmitting()) {
      return;
    }
    this.resetServerErrors.set({});
    const raw = this.resetForm.getRawValue();

    if (this.resetForm.invalid || raw.new_password !== raw.new_password_confirm) {
      this.resetForm.markAllAsTouched();
      return;
    }

    this.resetSubmitting.set(true);
    this.usersService.resetPassword(user.id, raw).subscribe({
      next: (msg) => {
        this.resetSubmitting.set(false);
        this.toast.success(msg);
        this.showResetForm.set(false);
        this.resetForm.reset();
      },
      error: (err: ApiError) => {
        this.resetSubmitting.set(false);
        if (err.code === 'too_many_attempts' || err.status === 429) {
          this.toast.warning('Trop de tentatives. Réessayez plus tard.');
          return;
        }
        if (err.errors) {
          const map: Record<string, string> = {};
          for (const [k, list] of Object.entries(err.errors)) {
            if (list.length > 0) {
              map[k] = list[0];
            }
          }
          this.resetServerErrors.set(map);
        }
      },
    });
  }

  private fetchDetail(id: number | string): void {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.detail.set(null);

    this.usersService.getById(id).subscribe({
      next: (res) => {
        this.detail.set(res);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        this.errorMessage.set(err.message || 'Impossible de charger les détails.');
      },
    });
  }
}