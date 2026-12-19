import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, takeUntil } from 'rxjs';

import {
  UserRole,
  formatUserDisplayName,
  formatUserRoleLabel,
  getUserInitials,
} from '../../core/auth/auth.service';
import { Depot } from '../../core/depots/depot.model';
import { DepotService } from '../../core/depots/depot.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import { UserDetailModalComponent } from './user-detail-modal';
import { UserListItem, UserListQuery, UsersService } from './users.service';

@Component({
  selector: 'app-users-list',
  imports: [RouterLink, UserDetailModalComponent],
  template: `
    <div class="users-page">
      <div class="users-top">
        <div>
          <h1 class="users-title">Gestion des utilisateurs</h1>
          <p class="users-subtitle">Administrez les comptes du personnel et leurs accès.</p>
        </div>

        <a routerLink="/utilisateurs/nouveau" class="btn-create">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M10 4V16M4 10H16" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
          <span>Nouvel utilisateur</span>
        </a>
      </div>

      <section class="filters-card" aria-label="Filtres de recherche">
        <div class="filter-search">
          <label for="user-search" class="sr-only">Rechercher un utilisateur</label>
          <input
            id="user-search"
            type="search"
            placeholder="Rechercher par nom, prénom ou identifiant…"
            [value]="search()"
            (input)="onSearchInput($event)"
          />
        </div>

        <div class="filter-selects">
          <div class="filter-item">
            <label for="filter-role">Type de compte</label>
            <select id="filter-role" [value]="roleFilter()" (change)="onRoleChange($event)">
              <option value="">Tous</option>
              <option value="SUPER_ADMIN">Super administrateur</option>
              <option value="ADMIN">Administrateur</option>
              <option value="EMPLOYEE">Employé</option>
            </select>
          </div>

          <div class="filter-item">
            <label for="filter-status">Statut</label>
            <select id="filter-status" [value]="statusFilter()" (change)="onStatusChange($event)">
              <option value="">Tous</option>
              <option value="true">Actif</option>
              <option value="false">Inactif</option>
            </select>
          </div>
        </div>
      </section>

      @if (assignTargetUser(); as target) {
        <div class="assign-banner" role="region" aria-label="Assignation de dépôt">
          <div class="assign-banner__info">
            <strong>Assigner un dépôt</strong> à <span>{{ formatName(target) }}</span> ({{ '@' + target.username }})
          </div>
          <div class="assign-banner__controls">
            <select
              aria-label="Choisir un dépôt"
              [value]="selectedAssignDepotId() ?? ''"
              (change)="onAssignDepotChange($event)"
            >
              <option value="">Aucun dépôt</option>
              @for (d of availableDepots(); track d.id) {
                <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
              }
            </select>
            <button
              type="button"
              class="btn-primary"
              [disabled]="assigningUserId() === target.id"
              (click)="confirmAssignDepot(target)"
            >
              {{ assigningUserId() === target.id ? 'Enregistrement…' : 'Valider' }}
            </button>
            <button type="button" class="btn-secondary" (click)="cancelAssignDepot()">
              Annuler
            </button>
          </div>
        </div>
      }

      @if (pendingToggleUser(); as target) {
        <div class="confirm-banner" role="region" aria-label="Confirmation d'action">
          <p>
            Confirmer la
            <strong>{{ target.is_active ? 'désactivation' : 'activation' }}</strong>
            du compte de <strong>{{ formatName(target) }}</strong> ({{ '@' + target.username }}) ?
          </p>
          <div class="confirm-banner__actions">
            <button
              type="button"
              [class]="target.is_active ? 'btn-danger' : 'btn-primary'"
              [disabled]="togglingId() === target.id"
              (click)="confirmToggleActive(target)"
            >
              {{ target.is_active ? 'Désactiver' : 'Activer' }}
            </button>
            <button type="button" class="btn-secondary" (click)="pendingToggleUser.set(null)">
              Annuler
            </button>
          </div>
        </div>
      }

      @if (loading()) {
        <div class="state-card" role="status">Chargement des utilisateurs…</div>
      } @else if (users().length === 0) {
        <div class="state-card">Aucun utilisateur trouvé.</div>
      } @else {
        <div class="table-card desktop-only">
          <table class="users-table">
            <thead>
              <tr>
                <th>Utilisateur</th>
                <th>E-mail</th>
                <th>Type de compte</th>
                <th>Dépôt</th>
                <th>Statut</th>
                <th>Dernière connexion</th>
                <th class="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (u of users(); track u.id) {
                <tr>
                  <td>
                    <div class="user-cell">
                      <span class="avatar-circle" aria-hidden="true">{{ getInitials(u) }}</span>
                      <div>
                        <div class="user-fullname">{{ formatName(u) }}</div>
                        <div class="user-handle">{{ '@' + u.username }}</div>
                      </div>
                    </div>
                  </td>
                  <td>{{ u.email || '—' }}</td>
                  <td>
                    <span class="role-badge" [class]="'role-badge role-badge--' + u.role">
                      {{ formatRole(u.role) }}
                    </span>
                  </td>
                  <td>{{ formatDepotLabel(u) }}</td>
                  <td>
                    <span
                      class="status-badge"
                      [class.status-badge--active]="u.is_active"
                      [class.status-badge--inactive]="!u.is_active"
                    >
                      {{ u.is_active ? 'Actif' : 'Inactif' }}
                    </span>
                  </td>
                  <td>{{ formatLastLogin(u.last_login) }}</td>
                  <td class="col-actions">
                    <div class="row-actions">
                      <button type="button" class="action-btn" (click)="openDetail(u.id)">
                        Voir
                      </button>
                      @if (u.role === 'EMPLOYEE') {
                        <button type="button" class="action-btn" (click)="openAssignDepot(u)">
                          Assigner un dépôt
                        </button>
                      }
                      @if (u.can.edit) {
                        <a [routerLink]="['/utilisateurs', u.id, 'modifier']" class="action-link">
                          Modifier
                        </a>
                      }
                      @if (u.can.toggle_active) {
                        <button
                          type="button"
                          class="action-btn"
                          [class.action-btn--warn]="u.is_active"
                          [disabled]="togglingId() === u.id"
                          (click)="requestToggleActive(u)"
                        >
                          {{ u.is_active ? 'Désactiver' : 'Activer' }}
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="mobile-cards mobile-only">
          @for (u of users(); track u.id) {
            <article class="mobile-user-card">
              <div class="mobile-user-card__top">
                <div class="user-cell">
                  <span class="avatar-circle" aria-hidden="true">{{ getInitials(u) }}</span>
                  <div>
                    <div class="user-fullname">{{ formatName(u) }}</div>
                    <div class="user-handle">{{ '@' + u.username }}</div>
                  </div>
                </div>
                <span
                  class="status-badge"
                  [class.status-badge--active]="u.is_active"
                  [class.status-badge--inactive]="!u.is_active"
                >
                  {{ u.is_active ? 'Actif' : 'Inactif' }}
                </span>
              </div>

              <div class="mobile-user-card__meta">
                <span>
                  Type :
                  <strong class="role-badge" [class]="'role-badge role-badge--' + u.role">
                    {{ formatRole(u.role) }}
                  </strong>
                </span>
                <span>Dépôt : {{ formatDepotLabel(u) }}</span>
                <span>E-mail : {{ u.email || '—' }}</span>
                <span>Dernière connexion : {{ formatLastLogin(u.last_login) }}</span>
              </div>

              <div class="row-actions">
                <button type="button" class="action-btn" (click)="openDetail(u.id)">
                  Voir
                </button>
                @if (u.role === 'EMPLOYEE') {
                  <button type="button" class="action-btn" (click)="openAssignDepot(u)">
                    Assigner un dépôt
                  </button>
                }
                @if (u.can.edit) {
                  <a [routerLink]="['/utilisateurs', u.id, 'modifier']" class="action-link">
                    Modifier
                  </a>
                }
                @if (u.can.toggle_active) {
                  <button
                    type="button"
                    class="action-btn"
                    [class.action-btn--warn]="u.is_active"
                    [disabled]="togglingId() === u.id"
                    (click)="requestToggleActive(u)"
                  >
                    {{ u.is_active ? 'Désactiver' : 'Activer' }}
                  </button>
                }
              </div>
            </article>
          }
        </div>

        <nav class="pagination-bar" aria-label="Pagination">
          <div class="pagination-summary">
            Page {{ page() }} sur {{ totalPages() }} · {{ totalCount() }} utilisateur(s)
          </div>
          <div class="pagination-btns">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="page() <= 1 || loading()"
              (click)="goToPage(page() - 1)"
            >
              Précédent
            </button>
            <button
              type="button"
              class="btn-secondary"
              [disabled]="page() >= totalPages() || loading()"
              (click)="goToPage(page() + 1)"
            >
              Suivant
            </button>
          </div>
        </nav>
      }

      <app-user-detail-modal
        [userId]="selectedUserId()"
        [open]="detailModalOpen()"
        (close)="detailModalOpen.set(false)"
      />
    </div>
  `,
  styles: [`
    .users-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1.25rem;
    }

    .users-title {
      margin: 0;
      font-size: 1.5rem;
      font-weight: 800;
      color: var(--jd-navy);
    }

    .users-subtitle {
      margin: 0.25rem 0 0;
      font-size: 0.9rem;
      color: var(--jd-muted);
    }

    .btn-create {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      background: var(--jd-blue);
      color: #ffffff;
      text-decoration: none;
      font-weight: 700;
      font-size: 0.9rem;
      padding: 0.65rem 1.05rem;
      border-radius: 0.65rem;
    }

    .btn-create svg {
      width: 1rem;
      height: 1rem;
    }

    .filters-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1rem 1.15rem;
      margin-bottom: 1.15rem;
      display: flex;
      flex-wrap: wrap;
      gap: 0.9rem 1.25rem;
      align-items: flex-end;
      box-shadow: 0 6px 20px -12px rgba(10, 42, 102, 0.1);
    }

    .filter-search {
      flex: 1 1 16rem;
    }

    .filter-search input {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--jd-border);
      border-radius: 0.6rem;
      background: var(--jd-bg);
      color: var(--jd-text);
      padding: 0.6rem 0.85rem;
      font-size: 0.9rem;
      font-family: inherit;
    }

    .filter-selects {
      display: flex;
      flex-wrap: wrap;
      gap: 0.9rem;
    }

    .filter-item label {
      display: block;
      font-size: 0.78rem;
      font-weight: 700;
      color: var(--jd-muted);
      margin-bottom: 0.25rem;
    }

    .filter-item select {
      border: 1px solid var(--jd-border);
      border-radius: 0.6rem;
      background: var(--jd-card);
      color: var(--jd-text);
      padding: 0.55rem 0.75rem;
      font-size: 0.875rem;
      font-family: inherit;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }

    .assign-banner {
      background: var(--jd-card);
      border: 1px solid var(--jd-blue-light);
      border-left: 4px solid var(--jd-blue);
      border-radius: 12px;
      padding: 0.9rem 1.15rem;
      margin-bottom: 1.15rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .assign-banner__controls {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }

    .assign-banner__controls select {
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      padding: 0.45rem 0.7rem;
      font-size: 0.85rem;
      font-family: inherit;
    }

    .confirm-banner {
      background: var(--jd-card);
      border: 1px solid var(--jd-orange);
      border-left: 4px solid var(--jd-orange);
      border-radius: 12px;
      padding: 0.9rem 1.15rem;
      margin-bottom: 1.15rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .confirm-banner p {
      margin: 0;
      font-size: 0.9rem;
    }

    .confirm-banner__actions {
      display: flex;
      gap: 0.6rem;
    }

    .btn-primary {
      border: 0;
      border-radius: 0.5rem;
      background: var(--jd-blue);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.85rem;
      padding: 0.5rem 0.9rem;
      cursor: pointer;
    }

    .btn-danger {
      border: 0;
      border-radius: 0.5rem;
      background: var(--jd-danger);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.85rem;
      padding: 0.5rem 0.9rem;
      cursor: pointer;
    }

    .btn-secondary {
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-weight: 600;
      font-size: 0.85rem;
      padding: 0.5rem 0.85rem;
      cursor: pointer;
    }

    .btn-secondary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .state-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 2.25rem 1.5rem;
      text-align: center;
      color: var(--jd-muted);
      font-size: 0.95rem;
    }

    .table-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      overflow-x: auto;
      box-shadow: 0 10px 26px -12px rgba(10, 42, 102, 0.1);
    }

    .users-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    .users-table th {
      background: #f8fafd;
      color: var(--jd-muted);
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 0.85rem 1rem;
      border-bottom: 1px solid var(--jd-border);
    }

    .users-table td {
      padding: 0.85rem 1rem;
      border-bottom: 1px solid var(--jd-border);
      font-size: 0.88rem;
      vertical-align: middle;
    }

    .user-cell {
      display: flex;
      align-items: center;
      gap: 0.7rem;
    }

    .avatar-circle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 2.25rem;
      height: 2.25rem;
      border-radius: 999px;
      background: var(--jd-navy);
      color: #ffffff;
      font-weight: 800;
      font-size: 0.8rem;
      flex-shrink: 0;
    }

    .user-fullname {
      font-weight: 700;
      color: var(--jd-text);
    }

    .user-handle {
      font-size: 0.78rem;
      color: var(--jd-muted);
    }

    .role-badge {
      display: inline-block;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.75rem;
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

    .status-badge {
      display: inline-block;
      padding: 0.2rem 0.65rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .status-badge--active {
      background: rgba(30, 142, 90, 0.14);
      color: var(--jd-success);
    }

    .status-badge--inactive {
      background: rgba(91, 107, 130, 0.16);
      color: var(--jd-muted);
    }

    .col-actions {
      text-align: right;
    }

    .row-actions {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      justify-content: flex-end;
    }

    .action-btn,
    .action-link {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--jd-border);
      border-radius: 0.45rem;
      background: var(--jd-card);
      color: var(--jd-text);
      text-decoration: none;
      font-size: 0.8rem;
      font-weight: 600;
      font-family: inherit;
      padding: 0.35rem 0.6rem;
      cursor: pointer;
    }

    .action-btn--warn {
      color: var(--jd-danger);
    }

    .mobile-cards {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .mobile-user-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1rem;
    }

    .mobile-user-card__top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }

    .mobile-user-card__meta {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      font-size: 0.85rem;
      color: var(--jd-muted);
      margin-bottom: 0.85rem;
    }

    .desktop-only {
      display: block;
    }

    .mobile-only {
      display: none;
    }

    @media (max-width: 767px) {
      .desktop-only {
        display: none;
      }

      .mobile-only {
        display: flex;
      }
    }

    .pagination-bar {
      margin-top: 1.15rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .pagination-summary {
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .pagination-btns {
      display: flex;
      gap: 0.5rem;
    }
  `],
})
export class UsersListComponent implements OnInit, OnDestroy {
  private readonly usersService = inject(UsersService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();
  private readonly searchInput$ = new Subject<string>();

  protected readonly users = signal<UserListItem[]>([]);
  protected readonly availableDepots = signal<Depot[]>([]);
  protected readonly loading = signal(true);
  protected readonly totalCount = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);

  protected readonly search = signal('');
  protected readonly roleFilter = signal<UserRole | ''>('');
  protected readonly statusFilter = signal<'' | 'true' | 'false'>('');

  protected readonly selectedUserId = signal<number | string | null>(null);
  protected readonly detailModalOpen = signal(false);

  protected readonly assignTargetUser = signal<UserListItem | null>(null);
  protected readonly selectedAssignDepotId = signal<number | null>(null);
  protected readonly assigningUserId = signal<number | string | null>(null);

  protected readonly pendingToggleUser = signal<UserListItem | null>(null);
  protected readonly togglingId = signal<number | string | null>(null);

  ngOnInit(): void {
    this.depotService.list({ page: 1, page_size: 100 }).subscribe({
      next: (res) => this.availableDepots.set(res.results ?? []),
      error: () => {},
    });

    this.searchInput$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((term) => {
        this.search.set(term);
        this.page.set(1);
        this.syncQueryAndLoad();
      });

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qSearch = params.get('search') ?? '';
      const rawRole = params.get('role') ?? '';
      const qRole: UserRole | '' =
        rawRole === 'SUPER_ADMIN' || rawRole === 'ADMIN' || rawRole === 'EMPLOYEE' ? rawRole : '';
      const rawActive = params.get('is_active') ?? '';
      const qActive: '' | 'true' | 'false' =
        rawActive === 'true' || rawActive === 'false' ? rawActive : '';
      const parsedPage = Number.parseInt(params.get('page') ?? '1', 10);
      const qPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

      this.search.set(qSearch);
      this.roleFilter.set(qRole);
      this.statusFilter.set(qActive);
      this.page.set(qPage);

      this.loadUsers({
        search: qSearch,
        role: qRole,
        is_active: qActive,
        page: qPage,
        page_size: this.pageSize(),
      });
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected formatDepotLabel(user: UserListItem): string {
    if (user.role !== 'EMPLOYEE') {
      return '(aucun)';
    }
    if (user.depot) {
      return `${user.depot.code} — ${user.depot.name}`;
    }
    return '(aucun)';
  }

  protected openAssignDepot(user: UserListItem): void {
    this.assignTargetUser.set(user);
    this.selectedAssignDepotId.set(user.depot?.id ?? user.depot_id ?? null);
  }

  protected cancelAssignDepot(): void {
    this.assignTargetUser.set(null);
    this.selectedAssignDepotId.set(null);
  }

  protected onAssignDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    if (!select.value) {
      this.selectedAssignDepotId.set(null);
      return;
    }
    const parsed = Number.parseInt(select.value, 10);
    this.selectedAssignDepotId.set(Number.isFinite(parsed) ? parsed : null);
  }

  protected confirmAssignDepot(user: UserListItem): void {
    if (this.assigningUserId() !== null) {
      return;
    }
    this.assigningUserId.set(user.id);
    const depotId = this.selectedAssignDepotId();

    this.usersService.assignDepot(user.id, depotId).subscribe({
      next: (updated) => {
        this.assigningUserId.set(null);
        this.users.update((list) =>
          list.map((item) =>
            item.id === user.id
              ? {
                  ...item,
                  depot_id: updated.depot_id ?? depotId,
                  depot: updated.depot ?? null,
                }
              : item,
          ),
        );
        this.cancelAssignDepot();
        this.toast.success('Dépôt mis à jour pour cet employé.');
      },
      error: (err: ApiError) => {
        this.assigningUserId.set(null);
        this.toast.error(err.message || "Impossible d'assigner ce dépôt.");
      },
    });
  }

  protected totalPages(): number {
    const pages = Math.ceil(this.totalCount() / this.pageSize());
    return Math.max(1, pages);
  }

  protected onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchInput$.next(input.value);
  }

  protected onRoleChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const val = select.value as UserRole | '';
    this.roleFilter.set(val);
    this.page.set(1);
    this.syncQueryAndLoad();
  }

  protected onStatusChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const val = select.value as '' | 'true' | 'false';
    this.statusFilter.set(val);
    this.page.set(1);
    this.syncQueryAndLoad();
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) {
      return;
    }
    this.page.set(nextPage);
    this.syncQueryAndLoad();
  }

  protected openDetail(userId: number | string): void {
    this.selectedUserId.set(userId);
    this.detailModalOpen.set(true);
  }

  protected requestToggleActive(user: UserListItem): void {
    this.pendingToggleUser.set(user);
  }

  protected confirmToggleActive(user: UserListItem): void {
    if (this.togglingId() !== null) {
      return;
    }
    this.togglingId.set(user.id);
    const req$ = user.is_active
      ? this.usersService.deactivate(user.id)
      : this.usersService.activate(user.id);

    req$.subscribe({
      next: (updated) => {
        this.togglingId.set(null);
        this.pendingToggleUser.set(null);
        this.users.update((list) =>
          list.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
        );
        this.toast.success(
          updated.is_active ? 'Le compte a été activé.' : 'Le compte a été désactivé.',
        );
      },
      error: (_err: ApiError) => {
        this.togglingId.set(null);
        this.pendingToggleUser.set(null);
      },
    });
  }

  protected getInitials(u: UserListItem): string {
    return getUserInitials(u);
  }

  protected formatName(u: UserListItem): string {
    return formatUserDisplayName(u);
  }

  protected formatRole(role: UserRole): string {
    return formatUserRoleLabel(role);
  }

  protected formatLastLogin(iso: string | null): string {
    if (!iso) {
      return 'Jamais';
    }
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) {
      return iso;
    }
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  }

  private syncQueryAndLoad(): void {
    const queryParams: Record<string, string | number | null> = {
      search: this.search() || null,
      role: this.roleFilter() || null,
      is_active: this.statusFilter() || null,
      page: this.page() > 1 ? this.page() : null,
    };

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
    });

    this.loadUsers({
      search: this.search(),
      role: this.roleFilter(),
      is_active: this.statusFilter(),
      page: this.page(),
      page_size: this.pageSize(),
    });
  }

  private loadUsers(query: UserListQuery): void {
    this.loading.set(true);
    this.usersService.list(query).subscribe({
      next: (res) => {
        this.users.set(res.results);
        this.totalCount.set(res.count);
        this.page.set(res.page || query.page || 1);
        this.loading.set(false);
      },
      error: () => {
        this.users.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
      },
    });
  }
}