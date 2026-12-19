import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { Depot } from '../../core/models/depot.model';
import { DepotOperationError, DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { DepotConfirmDeleteComponent } from './depot-confirm-delete';
import { DepotFormComponent } from './depot-form';

@Component({
  selector: 'app-depots-list',
  imports: [RouterLink, DepotFormComponent, DepotConfirmDeleteComponent],
  template: `
    <div class="depots-page">
      <div class="depots-top">
        <div>
          <h1 class="depots-title">Gestion des dépôts</h1>
          <p class="depots-subtitle">Administrez les dépôts de boissons de Jodaine Africa.</p>
        </div>

        @if (canManageDepots()) {
          <div class="top-actions">
            <a routerLink="/depots/new" class="btn-secondary-link">Page création</a>
            <button type="button" class="btn-create" (click)="openCreateModal()">
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M10 4V16M4 10H16" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
              <span>Nouveau dépôt</span>
            </button>
          </div>
        }
      </div>

      <section class="search-card" aria-label="Recherche de dépôts">
        <label for="depot-search" class="sr-only">Rechercher un dépôt</label>
        <input
          id="depot-search"
          type="search"
          placeholder="Rechercher par code, nom ou adresse…"
          [value]="search()"
          (input)="onSearchInput($event)"
        />
      </section>

      @if (errorBanner(); as berr) {
        <div class="alert-banner" role="alert">{{ berr }}</div>
      }

      @if (loading()) {
        <div class="state-card" role="status">Chargement des dépôts…</div>
      } @else if (depots().length === 0) {
        <div class="state-card">Aucun dépôt trouvé.</div>
      } @else {
        <div class="table-card">
          <table class="depots-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Nom</th>
                <th>Adresse</th>
                <th>Créé le</th>
                <th class="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (d of depots(); track d.id) {
                <tr>
                  <td><span class="code-pill">{{ d.code }}</span></td>
                  <td class="depot-name">{{ d.name }}</td>
                  <td>{{ d.address || '—' }}</td>
                  <td>{{ formatDate(d.created_at) }}</td>
                  <td class="col-actions">
                    <div class="row-actions">
                      <button type="button" class="action-btn" (click)="openDetailModal(d)">
                        Voir
                      </button>
                      @if (canManageDepots()) {
                        <a [routerLink]="['/depots', d.id, 'edit']" class="action-link">
                          Éditer
                        </a>
                        <button type="button" class="action-btn" (click)="openEditModal(d)">
                          Édition rapide
                        </button>
                      }
                      @if (canDeleteDepot()) {
                        <button
                          type="button"
                          class="action-btn action-btn--danger"
                          (click)="requestDelete(d)"
                        >
                          Supprimer
                        </button>
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <nav class="pagination-bar" aria-label="Pagination des dépôts">
          <div class="pagination-summary">
            Page {{ page() }} sur {{ totalPages() }} · {{ totalCount() }} dépôt(s)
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

      @if (formModalOpen()) {
        <div
          class="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="depot-form-modal-title"
          (click)="onFormBackdropClick($event)"
        >
          <div class="modal-card">
            <div class="modal-header">
              <h2 id="depot-form-modal-title">
                {{ editingDepot() ? 'Modifier le dépôt' : 'Nouveau dépôt' }}
              </h2>
              <button type="button" class="close-btn" aria-label="Fermer" (click)="closeFormModal()">
                ×
              </button>
            </div>
            <app-depot-form
              [depot]="editingDepot()"
              [modalMode]="true"
              (saved)="onFormSaved()"
              (cancel)="closeFormModal()"
            />
          </div>
        </div>
      }

      @if (viewingDepot(); as vd) {
        <div
          class="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="depot-detail-title"
          (click)="onDetailBackdropClick($event)"
        >
          <div class="modal-card">
            <div class="modal-header">
              <h2 id="depot-detail-title">Détail du dépôt</h2>
              <button type="button" class="close-btn" aria-label="Fermer" (click)="viewingDepot.set(null)">
                ×
              </button>
            </div>
            <dl class="detail-list">
              <div>
                <dt>Code</dt>
                <dd>{{ vd.code }}</dd>
              </div>
              <div>
                <dt>Nom</dt>
                <dd>{{ vd.name }}</dd>
              </div>
              <div>
                <dt>Adresse</dt>
                <dd>{{ vd.address || '—' }}</dd>
              </div>
              <div>
                <dt>Créé le</dt>
                <dd>{{ formatDate(vd.created_at) }}</dd>
              </div>
              <div>
                <dt>Mis à jour le</dt>
                <dd>{{ formatDate(vd.updated_at) }}</dd>
              </div>
            </dl>
            <div class="modal-footer">
              <button type="button" class="btn-secondary" (click)="viewingDepot.set(null)">Fermer</button>
            </div>
          </div>
        </div>
      }

      <app-depot-confirm-delete
        [depot]="pendingDeleteDepot()"
        [open]="deleteModalOpen()"
        [deleting]="deleting()"
        [conflictError]="deleteConflict()"
        [errorMessage]="deleteErrorMsg()"
        (confirm)="confirmDelete($event)"
        (cancel)="closeDeleteModal()"
      />
    </div>
  `,
  styles: [`
    .depots-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1.15rem;
    }

    .depots-title {
      margin: 0;
      font-size: 1.5rem;
      font-weight: 800;
      color: var(--jd-navy);
    }

    .depots-subtitle {
      margin: 0.25rem 0 0;
      font-size: 0.9rem;
      color: var(--jd-muted);
    }

    .top-actions {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .btn-secondary-link {
      border: 1px solid var(--jd-border);
      background: var(--jd-card);
      color: var(--jd-text);
      text-decoration: none;
      font-weight: 600;
      font-size: 0.85rem;
      padding: 0.6rem 0.9rem;
      border-radius: 0.65rem;
    }

    .btn-create {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      border: 0;
      background: var(--jd-blue);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.9rem;
      padding: 0.65rem 1.05rem;
      border-radius: 0.65rem;
      cursor: pointer;
    }

    .btn-create svg {
      width: 1rem;
      height: 1rem;
    }

    .search-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 12px;
      padding: 0.85rem 1rem;
      margin-bottom: 1.15rem;
    }

    .search-card input {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--jd-border);
      border-radius: 0.55rem;
      background: var(--jd-bg);
      color: var(--jd-text);
      padding: 0.55rem 0.8rem;
      font-size: 0.9rem;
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

    .alert-banner {
      background: #fff5f5;
      border: 1px solid var(--jd-danger);
      color: var(--jd-danger);
      border-radius: 10px;
      padding: 0.8rem 1rem;
      margin-bottom: 1rem;
      font-weight: 600;
    }

    .state-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 2rem;
      text-align: center;
      color: var(--jd-muted);
    }

    .table-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      overflow-x: auto;
    }

    .depots-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    .depots-table th {
      background: #f8fafd;
      color: var(--jd-muted);
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 0.85rem 1rem;
      border-bottom: 1px solid var(--jd-border);
    }

    .depots-table td {
      padding: 0.85rem 1rem;
      border-bottom: 1px solid var(--jd-border);
      font-size: 0.9rem;
    }

    .code-pill {
      display: inline-block;
      padding: 0.2rem 0.55rem;
      border-radius: 0.4rem;
      background: var(--jd-bg);
      border: 1px solid var(--jd-border);
      font-weight: 700;
      font-size: 0.8rem;
      color: var(--jd-navy);
    }

    .depot-name {
      font-weight: 700;
      color: var(--jd-text);
    }

    .col-actions {
      text-align: right;
    }

    .row-actions {
      display: inline-flex;
      gap: 0.4rem;
      flex-wrap: wrap;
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
      padding: 0.35rem 0.65rem;
      cursor: pointer;
    }

    .action-btn--danger {
      color: var(--jd-danger);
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

    .btn-secondary {
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-weight: 600;
      padding: 0.5rem 0.85rem;
      cursor: pointer;
    }

    .btn-secondary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(10, 42, 102, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 400;
    }

    .modal-card {
      width: 100%;
      max-width: 30rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.35rem;
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1rem;
    }

    .modal-header h2 {
      margin: 0;
      font-size: 1.15rem;
      color: var(--jd-navy);
    }

    .close-btn {
      border: 1px solid var(--jd-border);
      border-radius: 0.45rem;
      background: var(--jd-card);
      width: 2rem;
      height: 2rem;
      cursor: pointer;
    }

    .detail-list {
      margin: 0;
    }

    .detail-list > div {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.55rem 0;
      border-bottom: 1px solid var(--jd-border);
      font-size: 0.88rem;
    }

    .detail-list dt {
      color: var(--jd-muted);
      font-weight: 600;
    }

    .detail-list dd {
      margin: 0;
      font-weight: 600;
      text-align: right;
    }

    .modal-footer {
      display: flex;
      justify-content: flex-end;
      margin-top: 1rem;
    }
  `],
})
export class DepotsListComponent implements OnInit, OnDestroy {
  private readonly depotService = inject(DepotService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  private readonly destroy$ = new Subject<void>();
  private readonly search$ = new Subject<string>();

  protected readonly depots = signal<Depot[]>([]);
  protected readonly loading = signal(true);
  protected readonly errorBanner = signal<string | null>(null);
  protected readonly totalCount = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);
  protected readonly search = signal('');

  protected readonly formModalOpen = signal(false);
  protected readonly editingDepot = signal<Depot | null>(null);
  protected readonly viewingDepot = signal<Depot | null>(null);

  protected readonly pendingDeleteDepot = signal<Depot | null>(null);
  protected readonly deleteModalOpen = signal(false);
  protected readonly deleting = signal(false);
  protected readonly deleteConflict = signal(false);
  protected readonly deleteErrorMsg = signal<string | null>(null);

  ngOnInit(): void {
    this.search$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((term) => {
        this.search.set(term);
        this.page.set(1);
        this.loadDepots(1);
      });

    this.loadDepots(1);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected canManageDepots(): boolean {
    return this.auth.hasRole('ADMIN', 'SUPER_ADMIN');
  }

  protected canDeleteDepot(): boolean {
    return this.auth.hasRole('SUPER_ADMIN');
  }

  protected totalPages(): number {
    return Math.max(1, Math.ceil(this.totalCount() / this.pageSize()));
  }

  protected onSearchInput(event: Event): void {
    this.search$.next((event.target as HTMLInputElement).value);
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) {
      return;
    }
    this.loadDepots(nextPage);
  }

  protected openCreateModal(): void {
    this.editingDepot.set(null);
    this.formModalOpen.set(true);
  }

  protected openEditModal(depot: Depot): void {
    this.editingDepot.set(depot);
    this.formModalOpen.set(true);
  }

  protected closeFormModal(): void {
    this.formModalOpen.set(false);
    this.editingDepot.set(null);
  }

  protected onFormBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeFormModal();
    }
  }

  protected onFormSaved(): void {
    this.closeFormModal();
    this.loadDepots(this.page());
  }

  protected openDetailModal(depot: Depot): void {
    this.viewingDepot.set(depot);
  }

  protected onDetailBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.viewingDepot.set(null);
    }
  }

  protected requestDelete(depot: Depot): void {
    this.pendingDeleteDepot.set(depot);
    this.deleteConflict.set(false);
    this.deleteErrorMsg.set(null);
    this.deleteModalOpen.set(true);
  }

  protected closeDeleteModal(): void {
    this.deleteModalOpen.set(false);
    this.pendingDeleteDepot.set(null);
    this.deleteConflict.set(false);
    this.deleteErrorMsg.set(null);
  }

  protected confirmDelete(depot: Depot): void {
    if (this.deleting()) {
      return;
    }
    this.deleting.set(true);
    this.deleteConflict.set(false);
    this.deleteErrorMsg.set(null);

    this.depotService.delete(depot.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.closeDeleteModal();
        this.toast.success('Dépôt supprimé.');
        this.loadDepots(this.page());
      },
      error: (err: DepotOperationError) => {
        this.deleting.set(false);
        if (err.isConflict) {
          this.deleteConflict.set(true);
        } else {
          this.deleteErrorMsg.set(err.message);
        }
        this.toast.error(err.message);
      },
    });
  }

  protected formatDate(iso: string | undefined): string {
    if (!iso) {
      return '—';
    }
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return iso;
    }
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
    }).format(d);
  }

  private loadDepots(targetPage: number): void {
    this.loading.set(true);
    this.errorBanner.set(null);

    this.depotService
      .list({
        search: this.search(),
        page: targetPage,
        page_size: this.pageSize(),
      })
      .subscribe({
        next: (res) => {
          this.depots.set(res.results ?? []);
          this.totalCount.set(res.count ?? 0);
          this.page.set(res.page || targetPage);
          this.loading.set(false);
        },
        error: (err: DepotOperationError) => {
          this.loading.set(false);
          this.errorBanner.set(err.message);
          this.toast.error(err.message);
        },
      });
  }
}