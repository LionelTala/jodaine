import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import {
  formatUserDisplayName,
  formatUserRoleLabel,
  getUserInitials,
} from '../../core/auth/auth.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import {
  PermissionCatalogEntry,
  PermissionModuleGroup,
  PermissionsApiService,
} from '../../core/users/permissions.api';
import { UserDetail, UsersService } from './users.service';

@Component({
  selector: 'app-user-permissions',
  imports: [RouterLink],
  template: `
    <div class="perms-page">
      <div class="perms-top">
        <a routerLink="/utilisateurs" class="back-link">Retour à la fiche</a>
      </div>

      @if (loading()) {
        <div class="card" role="status">Chargement des permissions…</div>
      } @else if (loadError(); as msg) {
        <div class="card error-box" role="alert">{{ msg }}</div>
      } @else if (user(); as u) {
        <section class="card user-banner" aria-label="Utilisateur concerné">
          <span class="avatar" aria-hidden="true">{{ getInitials(u) }}</span>
          <div class="user-banner__info">
            <h1>{{ formatName(u) }}</h1>
            <span class="username">{{ '@' + u.username }}</span>
          </div>
          <span class="role-badge" [class]="'role-badge role-badge--' + u.role">
            {{ formatRole(u.role) }}
          </span>
        </section>

        @if (u.role !== 'EMPLOYEE') {
          <section class="card admin-notice" role="region" aria-label="Permissions administrateur">
            <p>Les administrateurs disposent de toutes les permissions.</p>
          </section>
        } @else {
          @if (!canEdit()) {
            <div class="card readonly-banner" role="status">
              Vous ne pouvez pas modifier les permissions de ce compte.
            </div>
          }

          <section class="card section-card" aria-labelledby="base-perms-title">
            <div class="section-head">
              <h2 id="base-perms-title">Permissions de base</h2>
              <span class="section-hint">Incluses pour tous les employés</span>
            </div>

            @if (basePermissions().length === 0) {
              <p class="empty-msg">Aucune permission de base n'est définie pour le moment.</p>
            } @else {
              <ul class="perm-list">
                @for (perm of basePermissions(); track perm.code) {
                  <li class="perm-item perm-item--base">
                    <label class="perm-label">
                      <input type="checkbox" checked disabled />
                      <svg class="lock-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <rect x="3.5" y="7.5" width="9" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.5" />
                        <path d="M5.5 7.5V5.5C5.5 4.11929 6.61929 3 8 3C9.38071 3 10.5 4.11929 10.5 5.5V7.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                      </svg>
                      <span class="perm-text">
                        <strong>{{ perm.label }}</strong>
                        @if (perm.description) {
                          <small>{{ perm.description }}</small>
                        }
                      </span>
                    </label>
                  </li>
                }
              </ul>
            }
          </section>

          <section class="card section-card" aria-labelledby="extra-perms-title">
            <div class="section-head">
              <h2 id="extra-perms-title">Permissions supplémentaires</h2>
            </div>

            @if (moduleGroups().length === 0) {
              <p class="empty-msg">
                Aucune permission supplémentaire n'est disponible pour le moment. Les futurs modules déclareront les leurs.
              </p>
            } @else {
              @for (group of moduleGroups(); track group.module) {
                <div class="module-block">
                  <h3 class="module-title">{{ group.module_label }}</h3>
                  <ul class="perm-list">
                    @for (perm of group.permissions; track perm.code) {
                      <li class="perm-item">
                        <label class="perm-label">
                          <input
                            type="checkbox"
                            [checked]="isExtraSelected(perm.code)"
                            [disabled]="!canEdit() || saving()"
                            (change)="toggleExtraPermission(perm.code)"
                          />
                          <span class="perm-text">
                            <strong>{{ perm.label }}</strong>
                            @if (perm.description) {
                              <small>{{ perm.description }}</small>
                            }
                          </span>
                        </label>
                      </li>
                    }
                  </ul>
                </div>
              }
            }
          </section>

          @if (canEdit()) {
            <div class="card actions-bar">
              <div class="actions-bar__status">
                @if (hasUnsavedChanges()) {
                  <span class="dirty-badge">Modifications non enregistrées</span>
                } @else {
                  <span class="clean-hint">Aucune modification en attente</span>
                }
              </div>

              <div class="actions-bar__btns">
                <button
                  type="button"
                  class="btn-secondary"
                  [disabled]="!hasUnsavedChanges() || saving()"
                  (click)="onCancelChanges()"
                >
                  Annuler les modifications
                </button>
                <button
                  type="button"
                  class="btn-primary"
                  [disabled]="!hasUnsavedChanges() || saving()"
                  (click)="onSave()"
                >
                  {{ saving() ? 'Enregistrement…' : 'Enregistrer' }}
                </button>
              </div>
            </div>
          }
        }
      }

      @if (leaveConfirmOpen()) {
        <div
          class="confirm-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-confirm-title"
        >
          <div class="confirm-card">
            <h2 id="leave-confirm-title">Quitter sans enregistrer ?</h2>
            <p>Vous avez des modifications de permissions non enregistrées.</p>
            <div class="confirm-card__actions">
              <button type="button" class="btn-secondary" (click)="leaveConfirmOpen.set(false)">
                Rester
              </button>
              <button type="button" class="btn-danger" (click)="confirmLeave()">
                Quitter sans enregistrer
              </button>
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .perms-page {
      max-width: 56rem;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .perms-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .back-link {
      color: var(--jd-blue-light);
      text-decoration: none;
      font-size: 0.9rem;
      font-weight: 600;
    }

    .back-link:hover {
      text-decoration: underline;
    }

    .card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.35rem 1.5rem;
      box-shadow: 0 8px 24px -12px rgba(10, 42, 102, 0.1);
    }

    .user-banner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.85rem;
    }

    .avatar {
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

    .user-banner__info h1 {
      margin: 0;
      font-size: 1.25rem;
      color: var(--jd-navy);
    }

    .username {
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .role-badge {
      margin-left: auto;
      display: inline-block;
      padding: 0.25rem 0.7rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
    }

    .role-badge--SUPER_ADMIN {
      background: rgba(247, 148, 29, 0.16);
      color: #b45309;
    }

    .role-badge--ADMIN {
      background: rgba(11, 74, 148, 0.14);
      color: var(--jd-blue);
    }

    .role-badge--EMPLOYEE {
      background: rgba(91, 107, 130, 0.16);
      color: var(--jd-muted);
    }

    .admin-notice p,
    .readonly-banner {
      margin: 0;
      font-size: 0.925rem;
      font-weight: 600;
      color: var(--jd-text);
    }

    .readonly-banner {
      border-left: 4px solid var(--jd-blue-light);
    }

    .section-head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 1rem;
    }

    .section-head h2 {
      margin: 0;
      font-size: 1.1rem;
      color: var(--jd-navy);
    }

    .section-hint {
      font-size: 0.8rem;
      color: var(--jd-muted);
      font-weight: 600;
    }

    .module-block {
      margin-bottom: 1.15rem;
    }

    .module-block:last-child {
      margin-bottom: 0;
    }

    .module-title {
      margin: 0 0 0.55rem;
      font-size: 0.92rem;
      font-weight: 700;
      color: var(--jd-blue);
    }

    .perm-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
    }

    .perm-item {
      border: 1px solid var(--jd-border);
      border-radius: 0.65rem;
      padding: 0.65rem 0.85rem;
      background: #fbfcfe;
    }

    .perm-item--base {
      background: #f4f7fc;
    }

    .perm-label {
      display: flex;
      align-items: flex-start;
      gap: 0.65rem;
      cursor: pointer;
    }

    .perm-item--base .perm-label {
      cursor: default;
    }

    .lock-icon {
      width: 1rem;
      height: 1rem;
      color: var(--jd-muted);
      flex-shrink: 0;
      margin-top: 0.15rem;
    }

    .perm-text {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }

    .perm-text strong {
      font-size: 0.9rem;
      color: var(--jd-text);
    }

    .perm-text small {
      font-size: 0.8rem;
      color: var(--jd-muted);
    }

    .empty-msg {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-muted);
    }

    .actions-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
    }

    .dirty-badge {
      display: inline-block;
      padding: 0.25rem 0.65rem;
      border-radius: 999px;
      background: rgba(247, 148, 29, 0.16);
      color: #b45309;
      font-size: 0.8rem;
      font-weight: 700;
    }

    .clean-hint {
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .actions-bar__btns {
      display: flex;
      flex-wrap: wrap;
      gap: 0.6rem;
    }

    .btn-primary {
      border: 0;
      border-radius: 0.55rem;
      background: var(--jd-blue);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.875rem;
      padding: 0.6rem 1.05rem;
      cursor: pointer;
    }

    .btn-primary:hover:not(:disabled) {
      background: var(--jd-navy);
    }

    .btn-primary:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .btn-secondary {
      border: 1px solid var(--jd-border);
      border-radius: 0.55rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-weight: 600;
      font-size: 0.875rem;
      padding: 0.6rem 0.95rem;
      cursor: pointer;
    }

    .btn-secondary:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .btn-danger {
      border: 0;
      border-radius: 0.55rem;
      background: var(--jd-danger);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.875rem;
      padding: 0.6rem 1rem;
      cursor: pointer;
    }

    .error-box {
      color: var(--jd-danger);
    }

    .confirm-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(10, 42, 102, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 250;
    }

    .confirm-card {
      width: 100%;
      max-width: 26rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.4rem;
      box-shadow: 0 20px 45px -10px rgba(10, 42, 102, 0.25);
    }

    .confirm-card h2 {
      margin: 0 0 0.45rem;
      font-size: 1.15rem;
      color: var(--jd-navy);
    }

    .confirm-card p {
      margin: 0 0 1.15rem;
      font-size: 0.9rem;
      color: var(--jd-muted);
    }

    .confirm-card__actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.6rem;
    }
  `],
})
export class UserPermissionsComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly usersService = inject(UsersService);
  private readonly permissionsApi = inject(PermissionsApiService);
  private readonly toast = inject(ToastService);

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly user = signal<UserDetail | null>(null);
  protected readonly catalog = signal<PermissionModuleGroup[]>([]);

  protected readonly savedExtraCodes = signal<string[]>([]);
  protected readonly selectedExtraCodes = signal<string[]>([]);
  protected readonly saving = signal(false);
  protected readonly leaveConfirmOpen = signal(false);

  private userId = '';

  protected readonly canEdit = computed(() => {
    const u = this.user();
    return Boolean(u && u.role === 'EMPLOYEE' && u.can?.manage_permissions);
  });

  protected readonly basePermissions = computed<PermissionCatalogEntry[]>(() => {
    const items: PermissionCatalogEntry[] = [];
    for (const grp of this.catalog()) {
      for (const p of grp.permissions) {
        if (p.base) {
          items.push(p);
        }
      }
    }
    return items;
  });

  protected readonly baseCodeSet = computed(() => {
    return new Set(this.basePermissions().map((p) => p.code));
  });

  protected readonly moduleGroups = computed<PermissionModuleGroup[]>(() => {
    const groups: PermissionModuleGroup[] = [];
    for (const grp of this.catalog()) {
      const nonBase = grp.permissions.filter((p) => !p.base);
      if (nonBase.length > 0) {
        groups.push({
          module: grp.module,
          module_label: grp.module_label,
          permissions: nonBase,
        });
      }
    }
    return groups;
  });

  protected readonly hasUnsavedChanges = computed(() => {
    const a = [...this.savedExtraCodes()].sort();
    const b = [...this.selectedExtraCodes()].sort();
    if (a.length !== b.length) {
      return true;
    }
    return a.some((val, idx) => val !== b[idx]);
  });

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('id') ?? '';
    this.userId = idParam;
    if (!idParam) {
      this.loading.set(false);
      this.loadError.set('Identifiant utilisateur manquant.');
      return;
    }

    this.loading.set(true);
    this.loadError.set(null);

    forkJoin({
      user: this.usersService.getById(idParam),
      catalog: this.permissionsApi.getCatalog(),
    }).subscribe({
      next: ({ user, catalog }) => {
        this.user.set(user);
        this.catalog.set(catalog);
        const initialExtra = (user.extra_permissions ?? []).filter(
          (code) => !catalog.some((g) => g.permissions.some((p) => p.code === code && p.base)),
        );
        this.savedExtraCodes.set([...initialExtra]);
        this.selectedExtraCodes.set([...initialExtra]);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        this.loadError.set(err.message || 'Impossible de charger les permissions.');
      },
    });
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

  protected isExtraSelected(code: string): boolean {
    return this.selectedExtraCodes().includes(code);
  }

  protected toggleExtraPermission(code: string): void {
    if (!this.canEdit() || this.saving() || this.baseCodeSet().has(code)) {
      return;
    }
    this.selectedExtraCodes.update((current) =>
      current.includes(code) ? current.filter((c) => c !== code) : [...current, code],
    );
  }

  protected onCancelChanges(): void {
    this.selectedExtraCodes.set([...this.savedExtraCodes()]);
  }

  protected onSave(): void {
    if (!this.canEdit() || !this.hasUnsavedChanges() || this.saving()) {
      return;
    }

    const cleanExtra = this.selectedExtraCodes().filter((code) => !this.baseCodeSet().has(code));
    this.saving.set(true);

    this.permissionsApi.updateUserPermissions(this.userId, cleanExtra).subscribe({
      next: (updatedUser) => {
        this.saving.set(false);
        this.user.set(updatedUser);
        const nextExtra = (updatedUser.extra_permissions ?? []).filter(
          (code) => !this.baseCodeSet().has(code),
        );
        this.savedExtraCodes.set([...nextExtra]);
        this.selectedExtraCodes.set([...nextExtra]);
        this.toast.success('Permissions mises à jour.');
      },
      error: (err: ApiError) => {
        this.saving.set(false);
        if (err.status === 400 || err.status === 403) {
          this.toast.error(err.message);
        }
      },
    });
  }

  protected requestLeave(): void {
    if (this.hasUnsavedChanges()) {
      this.leaveConfirmOpen.set(true);
      return;
    }
    void this.router.navigateByUrl('/utilisateurs');
  }

  protected confirmLeave(): void {
    this.leaveConfirmOpen.set(false);
    void this.router.navigateByUrl('/utilisateurs');
  }
}