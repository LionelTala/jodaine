import { Component, OnInit, inject, signal } from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { UserRole, formatUserRoleLabel } from '../../core/auth/auth.service';
import { Depot } from '../../core/depots/depot.model';
import { DepotService } from '../../core/depots/depot.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import { EditableUserRole, UserDetail, UsersService } from './users.service';

function createPasswordMatchValidator(group: AbstractControl): ValidationErrors | null {
  const p1 = group.get('password')?.value;
  const p2 = group.get('password_confirm')?.value;
  if (!p1 || !p2) {
    return null;
  }
  return p1 === p2 ? null : { passwordMismatch: true };
}

@Component({
  selector: 'app-user-form',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="form-page">
      <div class="form-header">
        <h1>{{ isEditMode() ? 'Modifier un utilisateur' : 'Nouvel utilisateur' }}</h1>
        <a routerLink="/utilisateurs" class="back-link">Retour à la liste</a>
      </div>

      @if (loadingUser()) {
        <div class="form-card" role="status">Chargement de l'utilisateur…</div>
      } @else if (loadError(); as errMsg) {
        <div class="form-card" role="alert">{{ errMsg }}</div>
      } @else {
        <form class="form-card" [formGroup]="form" (ngSubmit)="onSubmit()" novalidate>
          @if (!isEditMode()) {
            <div class="field-group">
              <label for="username">Nom d'utilisateur</label>
              <input id="username" type="text" formControlName="username" autocomplete="username" />
              @if (fieldError('username'); as err) {
                <p class="field-error" role="alert">{{ err }}</p>
              }
            </div>
          } @else if (loadedUser(); as u) {
            <div class="readonly-info">
              <span>Identifiant : <strong>{{ '@' + u.username }}</strong></span>
            </div>
          }

          <div class="grid-two">
            <div class="field-group">
              <label for="first_name">Prénom</label>
              <input id="first_name" type="text" formControlName="first_name" />
              @if (fieldError('first_name'); as err) {
                <p class="field-error" role="alert">{{ err }}</p>
              }
            </div>

            <div class="field-group">
              <label for="last_name">Nom</label>
              <input id="last_name" type="text" formControlName="last_name" />
              @if (fieldError('last_name'); as err) {
                <p class="field-error" role="alert">{{ err }}</p>
              }
            </div>
          </div>

          <div class="grid-two">
            <div class="field-group">
              <label for="email">Adresse e-mail {{ isEditMode() ? '' : '(facultatif)' }}</label>
              <input id="email" type="email" formControlName="email" autocomplete="email" />
              @if (fieldError('email'); as err) {
                <p class="field-error" role="alert">{{ err }}</p>
              }
            </div>

            <div class="field-group">
              <label for="role">Type de compte</label>
              <select id="role" formControlName="role">
                @if (isEditMode() && loadedUser()?.role === 'SUPER_ADMIN') {
                  <option value="SUPER_ADMIN">Super administrateur</option>
                }
                <option value="ADMIN">Administrateur</option>
                <option value="EMPLOYEE">Employé</option>
              </select>
              @if (isEditMode() && !canChangeRole()) {
                <p class="field-hint">La modification du type de compte n'est pas autorisée.</p>
              }
              @if (fieldError('role'); as err) {
                <p class="field-error" role="alert">{{ err }}</p>
              }
            </div>
          </div>

          @if (form.controls.role.value === 'EMPLOYEE') {
            <div class="field-group">
              <label for="depot_id">Dépôt rattaché</label>
              <select id="depot_id" formControlName="depot_id">
                <option value="">Aucun dépôt</option>
                @for (d of depots(); track d.id) {
                  <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
                }
              </select>
              @if (fieldError('depot'); as err) {
                <p class="field-error" role="alert">{{ err }}</p>
              }
            </div>
          }

          @if (!isEditMode()) {
            <div class="grid-two">
              <div class="field-group">
                <label for="password">Mot de passe</label>
                <input
                  id="password"
                  type="password"
                  formControlName="password"
                  autocomplete="new-password"
                />
                @if (fieldError('password'); as err) {
                  <p class="field-error" role="alert">{{ err }}</p>
                }
              </div>

              <div class="field-group">
                <label for="password_confirm">Confirmer le mot de passe</label>
                <input
                  id="password_confirm"
                  type="password"
                  formControlName="password_confirm"
                  autocomplete="new-password"
                />
                @if (passwordConfirmError(); as err) {
                  <p class="field-error" role="alert">{{ err }}</p>
                }
              </div>
            </div>
          }

          <div class="form-actions">
            <button type="submit" class="btn-submit" [disabled]="submitting()">
              @if (submitting()) {
                Enregistrement…
              } @else {
                {{ isEditMode() ? 'Enregistrer les modifications' : "Créer l'utilisateur" }}
              }
            </button>
            <a routerLink="/utilisateurs" class="btn-cancel">Annuler</a>
          </div>
        </form>
      }
    </div>
  `,
  styles: [`
    .form-page {
      max-width: 44rem;
      margin: 0 auto;
    }

    .form-header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 1.25rem;
    }

    .form-header h1 {
      margin: 0;
      font-size: 1.45rem;
      font-weight: 800;
      color: var(--jd-navy);
    }

    .back-link {
      color: var(--jd-blue-light);
      text-decoration: none;
      font-size: 0.875rem;
      font-weight: 600;
    }

    .back-link:hover {
      text-decoration: underline;
    }

    .form-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.75rem;
      box-shadow: 0 10px 26px -12px rgba(10, 42, 102, 0.12);
    }

    .readonly-info {
      background: var(--jd-bg);
      border: 1px solid var(--jd-border);
      border-radius: 0.6rem;
      padding: 0.65rem 0.85rem;
      margin-bottom: 1.1rem;
      font-size: 0.875rem;
      color: var(--jd-muted);
    }

    .grid-two {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
      gap: 0 1rem;
    }

    .field-group {
      margin-bottom: 1.1rem;
    }

    .field-group label {
      display: block;
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--jd-text);
      margin-bottom: 0.35rem;
    }

    .field-group input,
    .field-group select {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--jd-border);
      border-radius: 0.6rem;
      background: #f8fafd;
      color: var(--jd-text);
      padding: 0.65rem 0.8rem;
      font-size: 0.9rem;
      font-family: inherit;
    }

    .field-group input:focus,
    .field-group select:focus {
      outline: none;
      background: var(--jd-card);
      border-color: var(--jd-blue-light);
      box-shadow: 0 0 0 3px rgba(47, 128, 237, 0.15);
    }

    .field-hint {
      margin: 0.3rem 0 0;
      font-size: 0.78rem;
      color: var(--jd-muted);
    }

    .field-error {
      margin: 0.35rem 0 0;
      font-size: 0.8rem;
      color: var(--jd-danger);
    }

    .form-actions {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      margin-top: 1.25rem;
      flex-wrap: wrap;
    }

    .btn-submit {
      border: 0;
      border-radius: 0.6rem;
      background: var(--jd-blue);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.9rem;
      padding: 0.7rem 1.25rem;
      cursor: pointer;
    }

    .btn-submit:hover:not(:disabled) {
      background: var(--jd-navy);
    }

    .btn-submit:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }

    .btn-cancel {
      color: var(--jd-muted);
      text-decoration: none;
      font-size: 0.875rem;
      font-weight: 600;
    }

    .btn-cancel:hover {
      text-decoration: underline;
    }
  `],
})
export class UserFormComponent implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly usersService = inject(UsersService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);

  protected readonly depots = signal<Depot[]>([]);
  protected readonly isEditMode = signal(false);
  protected readonly loadingUser = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly submitting = signal(false);
  protected readonly loadedUser = signal<UserDetail | null>(null);
  protected readonly canChangeRole = signal(true);
  protected readonly serverErrors = signal<Record<string, string>>({});

  private editUserId: string | null = null;

  protected readonly form = this.fb.group(
    {
      username: ['', [Validators.required]],
      first_name: ['', [Validators.required]],
      last_name: ['', [Validators.required]],
      email: [''],
      role: ['EMPLOYEE' as UserRole, [Validators.required]],
      depot_id: [''],
      password: ['', [Validators.required, Validators.minLength(6)]],
      password_confirm: ['', [Validators.required]],
    },
    { validators: createPasswordMatchValidator },
  );


  ngOnInit(): void {
    this.depotService.list({ page: 1, page_size: 100 }).subscribe({
      next: (res) => this.depots.set(res.results ?? []),
      error: () => {},
    });

    const idParam = this.route.snapshot.paramMap.get('id');
    if (idParam) {
      this.isEditMode.set(true);
      this.editUserId = idParam;
      this.form.controls.username.clearValidators();
      this.form.controls.username.updateValueAndValidity();
      this.form.controls.password.clearValidators();
      this.form.controls.password.updateValueAndValidity();
      this.form.controls.password_confirm.clearValidators();
      this.form.controls.password_confirm.updateValueAndValidity();
      this.loadForEdit(idParam);
    }
  }

  protected formatRole(role: UserRole): string {
    return formatUserRoleLabel(role);
  }

  protected fieldError(
    field: 'username' | 'first_name' | 'last_name' | 'email' | 'role' | 'depot' | 'password',
  ): string | null {
    const srv = this.serverErrors()[field];
    if (srv) {
      return srv;
    }
    const ctrl = field === 'depot' ? null : this.form.controls[field];
    if (ctrl && ctrl.touched && ctrl.hasError('required')) {
      switch (field) {
        case 'username':
          return "Le nom d'utilisateur est obligatoire.";
        case 'first_name':
          return 'Le prénom est obligatoire.';
        case 'last_name':
          return 'Le nom est obligatoire.';
        case 'password':
          return 'Le mot de passe est obligatoire.';
        case 'role':
          return 'Le type de compte est obligatoire.';
        default:
          return 'Ce champ est obligatoire.';
      }
    }
    if (field === 'password' && ctrl?.touched && ctrl.hasError('minlength')) {
      return 'Le mot de passe doit contenir au moins 6 caractères.';
    }
    return null;
  }

  protected passwordConfirmError(): string | null {
    const srv = this.serverErrors()['password_confirm'];
    if (srv) {
      return srv;
    }
    const ctrl = this.form.controls.password_confirm;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'La confirmation du mot de passe est obligatoire.';
    }
    if (ctrl.touched && this.form.hasError('passwordMismatch')) {
      return 'Les mots de passe ne correspondent pas.';
    }
    return null;
  }

  private parseDepotId(rawVal: string, role: UserRole): number | null {
    if (role !== 'EMPLOYEE' || !rawVal.trim()) {
      return null;
    }
    const parsed = Number.parseInt(rawVal.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  protected onSubmit(): void {
    if (this.submitting()) {
      return;
    }

    this.serverErrors.set({});
    const raw = this.form.getRawValue();
    const effectiveRole: UserRole =
      this.isEditMode() && !this.canChangeRole() && this.loadedUser()
        ? this.loadedUser()!.role
        : raw.role;
    const depotId = this.parseDepotId(raw.depot_id, effectiveRole);

    if (!this.isEditMode()) {
      if (this.form.invalid || raw.password !== raw.password_confirm) {
        this.form.markAllAsTouched();
        return;
      }

      this.submitting.set(true);
      this.usersService
        .create({
          username: raw.username,
          first_name: raw.first_name,
          last_name: raw.last_name,
          email: raw.email,
          role: effectiveRole as EditableUserRole,
          password: raw.password,
          password_confirm: raw.password_confirm,
        })
        .subscribe({
          next: (created) => {
            if (effectiveRole === 'EMPLOYEE' && depotId !== null) {
              this.usersService.assignDepot(created.id, depotId).subscribe({
                next: () => {
                  this.submitting.set(false);
                  this.toast.success('Utilisateur créé et dépôt assigné.');
                  void this.router.navigateByUrl('/utilisateurs');
                },
                error: (err: ApiError) => {
                  this.submitting.set(false);
                  this.applyServerErrors(err);
                  this.toast.warning("Utilisateur créé, mais l'assignation du dépôt a échoué.");
                },
              });
              return;
            }
            this.submitting.set(false);
            this.toast.success('Utilisateur créé avec succès.');
            void this.router.navigateByUrl('/utilisateurs');
          },
          error: (err: ApiError) => {
            this.submitting.set(false);
            this.applyServerErrors(err);
          },
        });
      return;
    }

    if (
      this.form.controls.first_name.invalid ||
      this.form.controls.last_name.invalid ||
      !this.editUserId
    ) {
      this.form.controls.first_name.markAsTouched();
      this.form.controls.last_name.markAsTouched();
      return;
    }

    this.submitting.set(true);
    this.usersService
      .update(this.editUserId, {
        first_name: raw.first_name,
        last_name: raw.last_name,
        email: raw.email.trim().length > 0 ? raw.email.trim() : null,
        role: effectiveRole,
      })
      .subscribe({
        next: (updated) => {
          const nextDepotId = effectiveRole === 'EMPLOYEE' ? depotId : null;
          this.usersService.assignDepot(updated.id, nextDepotId).subscribe({
            next: () => {
              this.submitting.set(false);
              this.toast.success('Utilisateur mis à jour.');
              void this.router.navigateByUrl('/utilisateurs');
            },
            error: (err: ApiError) => {
              this.submitting.set(false);
              this.applyServerErrors(err);
            },
          });
        },
        error: (err: ApiError) => {
          this.submitting.set(false);
          this.applyServerErrors(err);
        },
      });
  }

  private loadForEdit(id: string): void {
    this.loadingUser.set(true);
    this.loadError.set(null);

    this.usersService.getById(id).subscribe({
      next: (u) => {
        this.loadedUser.set(u);
        this.canChangeRole.set(Boolean(u.can?.change_role));
        const currentDepotId = u.depot?.id ?? u.depot_id ?? null;
        this.form.patchValue({
          username: u.username,
          first_name: u.first_name,
          last_name: u.last_name,
          email: u.email ?? '',
          role: u.role,
          depot_id: currentDepotId !== null ? String(currentDepotId) : '',
        });
        this.loadingUser.set(false);
      },
      error: (err: ApiError) => {
        this.loadingUser.set(false);
        this.loadError.set(err.message || "Impossible de charger l'utilisateur.");
      },
    });
  }

  private applyServerErrors(err: ApiError): void {
    if (err.errors) {
      const map: Record<string, string> = {};
      for (const [key, list] of Object.entries(err.errors)) {
        if (list.length > 0) {
          map[key] = list[0];
        }
      }
      this.serverErrors.set(map);
    }
    if (err.message) {
      this.toast.error(err.message);
    }
  }
}