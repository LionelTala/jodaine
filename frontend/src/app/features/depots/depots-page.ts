import { Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { AuthService } from '../../core/auth/auth.service';
import { Depot } from '../../core/depots/depot.model';
import { DepotService } from '../../core/depots/depot.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';

@Component({
  selector: 'app-depots-page',
  imports: [ReactiveFormsModule],
  template: `
    <div class="depots-page">
      <div class="depots-top">
        <div>
          <h1 class="depots-title">Gestion des dépôts</h1>
          <p class="depots-subtitle">Administrez les dépôts de boissons de Jodaine Africa.</p>
        </div>

        <button type="button" class="btn-create" (click)="openCreateModal()">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M10 4V16M4 10H16" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
          <span>Nouveau dépôt</span>
        </button>
      </div>

      @if (pendingDeleteDepot(); as target) {
        <div class="confirm-banner" role="region" aria-label="Confirmation de suppression">
          <p>
            Confirmer la suppression du dépôt
            <strong>{{ target.code }} — {{ target.name }}</strong> ?
          </p>
          <div class="confirm-banner__actions">
            <button
              type="button"
              class="btn-danger"
              [disabled]="deletingId() === target.id"
              (click)="confirmDelete(target)"
            >
              {{ deletingId() === target.id ? 'Suppression…' : 'Supprimer' }}
            </button>
            <button type="button" class="btn-secondary" (click)="pendingDeleteDepot.set(null)">
              Annuler
            </button>
          </div>
        </div>
      }

      @if (loading()) {
        <div class="state-card" role="status">Chargement des dépôts…</div>
      } @else if (errorMessage(); as msg) {
        <div class="state-card state-card--error" role="alert">{{ msg }}</div>
      } @else if (depots().length === 0) {
        <div class="state-card">Aucun dépôt enregistré pour le moment.</div>
      } @else {
        <div class="table-card">
          <table class="depots-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Nom</th>
                <th>Adresse</th>
                <th class="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (d of depots(); track d.id) {
                <tr>
                  <td><span class="code-pill">{{ d.code }}</span></td>
                  <td class="depot-name">{{ d.name }}</td>
                  <td>{{ d.address || '—' }}</td>
                  <td class="col-actions">
                    <div class="row-actions">
                      <button type="button" class="action-btn" (click)="openEditModal(d)">
                        Modifier
                      </button>
                      @if (canDeleteDepot()) {
                        <button
                          type="button"
                          class="action-btn action-btn--danger"
                          [disabled]="deletingId() === d.id"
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
          aria-labelledby="depot-modal-title"
          (click)="onBackdropClick($event)"
        >
          <div class="modal-card">
            <div class="modal-header">
              <h2 id="depot-modal-title">
                {{ editingDepot() ? 'Modifier le dépôt' : 'Nouveau dépôt' }}
              </h2>
              <button
                type="button"
                class="modal-close"
                aria-label="Fermer la fenêtre"
                (click)="closeFormModal()"
              >
                ×
              </button>
            </div>

            <form [formGroup]="depotForm" (ngSubmit)="submitDepot()" novalidate>
              <div class="field-group">
                <label for="depot_code">Code</label>
                <input id="depot_code" type="text" formControlName="code" placeholder="Ex: DEP-DLA-01" />
                @if (fieldError('code'); as err) {
                  <p class="field-error" role="alert">{{ err }}</p>
                }
              </div>

              <div class="field-group">
                <label for="depot_name">Nom</label>
                <input id="depot_name" type="text" formControlName="name" placeholder="Ex: Dépôt Akwa" />
                @if (fieldError('name'); as err) {
                  <p class="field-error" role="alert">{{ err }}</p>
                }
              </div>

              <div class="field-group">
                <label for="depot_address">Adresse (facultatif)</label>
                <input id="depot_address" type="text" formControlName="address" placeholder="Quartier, ville…" />
                @if (fieldError('address'); as err) {
                  <p class="field-error" role="alert">{{ err }}</p>
                }
              </div>

              <div class="modal-actions">
                <button type="submit" class="btn-primary" [disabled]="submitting()">
                  {{ submitting() ? 'Enregistrement…' : 'Enregistrer' }}
                </button>
                <button type="button" class="btn-secondary" (click)="closeFormModal()">
                  Annuler
                </button>
              </div>
            </form>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .depots-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin-bottom: 1.25rem;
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
    }

    .confirm-banner__actions {
      display: flex;
      gap: 0.6rem;
    }

    .state-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 2rem;
      text-align: center;
      color: var(--jd-muted);
    }

    .state-card--error {
      color: var(--jd-danger);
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
    }

    .action-btn {
      border: 1px solid var(--jd-border);
      border-radius: 0.45rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-size: 0.8rem;
      font-weight: 600;
      padding: 0.35rem 0.65rem;
      cursor: pointer;
    }

    .action-btn:hover {
      background: var(--jd-bg);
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

    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(10, 42, 102, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 300;
    }

    .modal-card {
      width: 100%;
      max-width: 28rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.4rem;
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1.1rem;
    }

    .modal-header h2 {
      margin: 0;
      font-size: 1.15rem;
      color: var(--jd-navy);
    }

    .modal-close {
      border: 1px solid var(--jd-border);
      border-radius: 0.45rem;
      background: var(--jd-card);
      width: 2rem;
      height: 2rem;
      cursor: pointer;
    }

    .field-group {
      margin-bottom: 1rem;
    }

    .field-group label {
      display: block;
      font-size: 0.85rem;
      font-weight: 600;
      margin-bottom: 0.3rem;
    }

    .field-group input {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--jd-border);
      border-radius: 0.55rem;
      padding: 0.6rem 0.75rem;
      font-size: 0.9rem;
      font-family: inherit;
    }

    .field-error {
      margin: 0.3rem 0 0;
      font-size: 0.8rem;
      color: var(--jd-danger);
    }

    .modal-actions {
      display: flex;
      gap: 0.6rem;
      margin-top: 1.15rem;
    }

    .btn-primary {
      border: 0;
      border-radius: 0.5rem;
      background: var(--jd-blue);
      color: #ffffff;
      font-weight: 700;
      padding: 0.55rem 0.95rem;
      cursor: pointer;
    }

    .btn-danger {
      border: 0;
      border-radius: 0.5rem;
      background: var(--jd-danger);
      color: #ffffff;
      font-weight: 700;
      padding: 0.55rem 0.95rem;
      cursor: pointer;
    }

    .btn-secondary {
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-weight: 600;
      padding: 0.55rem 0.9rem;
      cursor: pointer;
    }

    .btn-secondary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  `],
})
export class DepotsPageComponent implements OnInit {
  private readonly depotService = inject(DepotService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly depots = signal<Depot[]>([]);
  protected readonly loading = signal(true);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly totalCount = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);

  protected readonly formModalOpen = signal(false);
  protected readonly editingDepot = signal<Depot | null>(null);
  protected readonly submitting = signal(false);
  protected readonly serverErrors = signal<Record<string, string>>({});

  protected readonly pendingDeleteDepot = signal<Depot | null>(null);
  protected readonly deletingId = signal<number | null>(null);

  protected readonly depotForm = this.fb.group({
    code: ['', [Validators.required]],
    name: ['', [Validators.required]],
    address: [''],
  });

  ngOnInit(): void {
    this.loadDepots(1);
  }

  protected canDeleteDepot(): boolean {
    return this.auth.hasRole('SUPER_ADMIN');
  }

  protected totalPages(): number {
    return Math.max(1, Math.ceil(this.totalCount() / this.pageSize()));
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) {
      return;
    }
    this.loadDepots(nextPage);
  }

  protected openCreateModal(): void {
    this.editingDepot.set(null);
    this.serverErrors.set({});
    this.depotForm.reset({ code: '', name: '', address: '' });
    this.formModalOpen.set(true);
  }

  protected openEditModal(depot: Depot): void {
    this.editingDepot.set(depot);
    this.serverErrors.set({});
    this.depotForm.reset({
      code: depot.code,
      name: depot.name,
      address: depot.address ?? '',
    });
    this.formModalOpen.set(true);
  }

  protected closeFormModal(): void {
    this.formModalOpen.set(false);
    this.editingDepot.set(null);
    this.serverErrors.set({});
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeFormModal();
    }
  }

  protected fieldError(field: 'code' | 'name' | 'address'): string | null {
    const srv = this.serverErrors()[field];
    if (srv) {
      return srv;
    }
    const ctrl = this.depotForm.controls[field];
    if (ctrl.touched && ctrl.hasError('required')) {
      return field === 'code' ? 'Le code est obligatoire.' : 'Le nom est obligatoire.';
    }
    return null;
  }

  protected submitDepot(): void {
    if (this.submitting()) {
      return;
    }
    if (this.depotForm.invalid) {
      this.depotForm.markAllAsTouched();
      return;
    }

    this.serverErrors.set({});
    this.submitting.set(true);
    const raw = this.depotForm.getRawValue();
    const editing = this.editingDepot();

    const req$ = editing
      ? this.depotService.update(editing.id, raw)
      : this.depotService.create(raw);

    req$.subscribe({
      next: () => {
        this.submitting.set(false);
        this.closeFormModal();
        this.toast.success(editing ? 'Dépôt mis à jour.' : 'Dépôt créé.');
        this.loadDepots(this.page());
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        this.applyErrors(err);
      },
    });
  }

  protected requestDelete(depot: Depot): void {
    this.pendingDeleteDepot.set(depot);
  }

  protected confirmDelete(depot: Depot): void {
    if (this.deletingId() !== null) {
      return;
    }
    this.deletingId.set(depot.id);
    this.depotService.delete(depot.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        this.pendingDeleteDepot.set(null);
        this.toast.success('Dépôt supprimé.');
        this.loadDepots(this.page());
      },
      error: (err: ApiError) => {
        this.deletingId.set(null);
        this.pendingDeleteDepot.set(null);
        this.toast.error(err.message || 'Impossible de supprimer ce dépôt.');
      },
    });
  }

  private applyErrors(err: ApiError): void {
    if (err.errors) {
      const map: Record<string, string> = {};
      for (const [k, list] of Object.entries(err.errors)) {
        if (list.length > 0) {
          map[k] = list[0];
        }
      }
      this.serverErrors.set(map);
    }
    if (err.message) {
      this.toast.error(err.message);
    }
  }

  private loadDepots(targetPage: number): void {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.depotService.list({ page: targetPage, page_size: this.pageSize() }).subscribe({
      next: (res) => {
        this.depots.set(res.results ?? []);
        this.totalCount.set(res.count ?? 0);
        this.page.set(res.page || targetPage);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        this.errorMessage.set(err.message || 'Impossible de charger les dépôts.');
      },
    });
  }
}