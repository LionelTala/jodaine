import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  EmptyDashboardContainer,
  EmptiesApiService,
  EmptyMovementItem,
  EmptyUserRef,
} from '../../core/stock/empties.api';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import {
  EmptiesShellHeaderComponent,
  formatEmptiesDateFr,
  formatSignedBottles,
  movementBadgeClass,
  movementKindLabelDefault,
} from './empties-parts';

function formatMovementUser(u: EmptyUserRef | null | undefined): string {
  if (!u) return '—';
  return (u.display_name || u.username || '').trim() || '—';
}

@Component({
  selector: 'app-empties-movements',
  imports: [EmptiesShellHeaderComponent, ModalComponent],
  template: `
    <section class="empties-page">
      <app-empties-shell-header />

      <div class="filters-card">
        <div class="filters-grid">
          <div class="field">
            <label class="label" for="mov-container">Marque</label>
            <select
              id="mov-container"
              class="input"
              [value]="containerFilter()"
              (change)="onContainerChange($event)"
            >
              <option value="">Toutes</option>
              @for (c of containers(); track c.container_id) {
                <option [value]="c.container_id">{{ c.brand_name }}</option>
              }
            </select>
          </div>

          <div class="field">
            <label class="label" for="mov-kind">Nature</label>
            <select
              id="mov-kind"
              class="input"
              [value]="kindFilter()"
              (change)="onKindChange($event)"
            >
              <option value="">Toutes</option>
              <option value="OPENING">Solde d'ouverture</option>
              <option value="RETURN_FROM_CLIENT">Retour client</option>
              <option value="RETURNED_TO_SUPPLIER">Rendu au fournisseur</option>
              <option value="BREAKAGE">Casse</option>
              <option value="ADJUSTMENT_IN">Ajustement (+)</option>
              <option value="ADJUSTMENT_OUT">Ajustement (−)</option>
              <option value="CORRECTION">Correction</option>
            </select>
          </div>

          <div class="field">
            <label class="label" for="mov-date-from">Du</label>
            <input
              id="mov-date-from"
              type="date"
              class="input"
              [value]="dateFrom()"
              (change)="onDateFromChange($event)"
            />
          </div>

          <div class="field">
            <label class="label" for="mov-date-to">Au</label>
            <input
              id="mov-date-to"
              type="date"
              class="input"
              [value]="dateTo()"
              (change)="onDateToChange($event)"
            />
          </div>
        </div>
      </div>

      @if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      }

      @if (loading()) {
        <div class="list-card">
          <p class="muted-text">Chargement des mouvements...</p>
        </div>
      } @else if (movements().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucun mouvement d’emballage vide trouvé.</p>
        </div>
      } @else {
        <div class="list-card desktop-only">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date et heure</th>
                  <th>Marque</th>
                  <th>Nature</th>
                  <th>Quantité</th>
                  <th>Solde après</th>
                  <th>Origine</th>
                  <th>Motif</th>
                  <th>Auteur</th>
                  @if (canManage()) {
                    <th>Action</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (mov of movements(); track mov.id) {
                  <tr>
                    <td>{{ formatDate(mov.created_at) }}</td>
                    <td class="container-name">{{ mov.container.name }}</td>
                    <td>
                      <span class="kind-badge" [class]="badgeClass(mov.kind)">
                        {{ mov.kind_label || kindLabel(mov.kind) }}
                      </span>
                      @if (mov.reversed_by) {
                        <span class="reversed-tag">Corrigé</span>
                      }
                      @if (mov.kind === 'CORRECTION' && mov.reverses) {
                        <div class="sub-meta">Correction du mouvement n° {{ mov.reverses }}</div>
                      }
                    </td>
                    <td
                      class="delta-cell"
                      [class.pos]="mov.bottles_delta > 0"
                      [class.neg]="mov.bottles_delta < 0"
                    >
                      {{ signedBottles(mov.bottles_delta) }}
                    </td>
                    <td>{{ mov.balance_after }} bouteilles vides</td>
                    <td>{{ originLabel(mov) }}</td>
                    <td>{{ mov.reason || '—' }}</td>
                    <td>{{ formatUser(mov.created_by) }}</td>
                    @if (canManage()) {
                      <td>
                        @if (canReverse(mov)) {
                          <button type="button" class="btn-sm" (click)="openReverseModal(mov)">
                            Corriger
                          </button>
                        } @else {
                          <span>—</span>
                        }
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="cards-list mobile-only">
          @for (mov of movements(); track mov.id) {
            <article class="mobile-card">
              <div class="mobile-card-top">
                <div>
                  <div class="container-name">{{ mov.container.name }}</div>
                  <div class="sub-meta">{{ formatDate(mov.created_at) }}</div>
                </div>
                <span class="kind-badge" [class]="badgeClass(mov.kind)">
                  {{ mov.kind_label || kindLabel(mov.kind) }}
                </span>
              </div>
              @if (mov.reversed_by) {
                <div class="mobile-card-row">
                  <span>Statut :</span>
                  <span class="reversed-tag">Corrigé</span>
                </div>
              }
              @if (mov.kind === 'CORRECTION' && mov.reverses) {
                <div class="mobile-card-row">
                  <span>Référence :</span>
                  <span>Correction du mouvement n° {{ mov.reverses }}</span>
                </div>
              }
              <div class="mobile-card-row">
                <span>Quantité :</span>
                <span class="delta-cell">{{ signedBottles(mov.bottles_delta) }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Solde après :</span>
                <span>{{ mov.balance_after }} bouteilles vides</span>
              </div>
              <div class="mobile-card-row">
                <span>Origine :</span>
                <span>{{ originLabel(mov) }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Motif :</span>
                <span>{{ mov.reason || '—' }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Auteur :</span>
                <span>{{ formatUser(mov.created_by) }}</span>
              </div>
              @if (canManage() && canReverse(mov)) {
                <div class="mobile-card-actions">
                  <button type="button" class="btn-sm" (click)="openReverseModal(mov)">
                    Corriger
                  </button>
                </div>
              }
            </article>
          }
        </div>

        <div class="pagination-bar">
          <span class="pagination-info">
            Page {{ page() }} sur {{ totalPages() }} ({{ totalCount() }} éléments)
          </span>
          <div class="pagination-btns">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="page() <= 1"
              (click)="goToPage(page() - 1)"
            >
              Précédent
            </button>
            <button
              type="button"
              class="btn-secondary"
              [disabled]="page() >= totalPages()"
              (click)="goToPage(page() + 1)"
            >
              Suivant
            </button>
          </div>
        </div>
      }

      @if (reversingMovement(); as revMov) {
        <app-modal
          [title]="'Corriger le mouvement n° ' + revMov.id"
          [open]="true"
          (close)="closeReverseModal()"
        >
          <form class="modal-form" (submit)="submitReverse($event)" novalidate>
            <div class="field">
              <label class="label" for="reverse-reason-input">Motif obligatoire*</label>
              <textarea
                id="reverse-reason-input"
                rows="3"
                class="textarea"
                [value]="reverseReason()"
                (input)="reverseReason.set($any($event.target).value)"
              ></textarea>
              @if (reverseError()) {
                <p class="field-error" role="alert">{{ reverseError() }}</p>
              }
            </div>
            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeReverseModal()">
                Annuler
              </button>
              <button type="submit" class="btn-primary" [disabled]="submittingReverse()">
                {{ submittingReverse() ? 'Enregistrement...' : 'Confirmer la correction' }}
              </button>
            </div>
          </form>
        </app-modal>
      }
    </section>
  `,
  styles: [`
    .empties-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .filters-card,
    .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.05rem 1.25rem;
    }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.85rem;
    }

    @media (max-width: 900px) {
      .filters-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 560px) {
      .filters-grid {
        grid-template-columns: 1fr;
      }
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .label {
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-text, #1f2a44);
    }

    .input,
    .textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.55rem 0.7rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-size: 0.88rem;
      font-family: inherit;
    }

    .table-wrap {
      overflow-x: auto;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
    }

    .data-table th,
    .data-table td {
      padding: 0.75rem 0.65rem;
      text-align: left;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.84rem;
      vertical-align: middle;
    }

    .data-table th {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .container-name {
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .sub-meta {
      font-size: 0.76rem;
      color: var(--jd-muted, #5b6b82);
      margin-top: 0.2rem;
    }

    .kind-badge {
      display: inline-block;
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .badge-green {
      background: #e6f6ec;
      color: #166534;
    }

    .badge-blue {
      background: #dbeafe;
      color: #1d4ed8;
    }

    .badge-slate-blue {
      background: #e2e8f0;
      color: #334155;
    }

    .badge-red {
      background: #fee2e2;
      color: #991b1b;
    }

    .badge-gray {
      background: #f1f5f9;
      color: #475569;
    }

    .reversed-tag {
      display: inline-block;
      margin-left: 0.35rem;
      padding: 0.15rem 0.45rem;
      border-radius: 6px;
      background: #fef3c7;
      color: #92400e;
      font-size: 0.72rem;
      font-weight: 700;
    }

    .delta-cell {
      font-weight: 700;
      white-space: nowrap;
    }

    .delta-cell.pos {
      color: #166534;
    }

    .delta-cell.neg {
      color: #991b1b;
    }

    .btn-sm {
      padding: 0.35rem 0.65rem;
      border-radius: 7px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-primary {
      padding: 0.5rem 1.05rem;
      border: none;
      border-radius: 8px;
      background: var(--jd-orange, #f7941d);
      color: #ffffff;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-secondary {
      padding: 0.5rem 0.95rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-weight: 600;
      cursor: pointer;
    }

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
    }

    .field-error {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 500;
      color: #b91c1c;
    }

    .muted-text,
    .empty-text {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-muted, #5b6b82);
    }

    .pagination-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .pagination-info {
      font-size: 0.85rem;
      color: var(--jd-muted, #5b6b82);
    }

    .pagination-btns {
      display: flex;
      gap: 0.5rem;
    }

    .modal-form {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.6rem;
    }

    .cards-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .mobile-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 10px;
      padding: 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }

    .mobile-card-top,
    .mobile-card-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.84rem;
    }

    .mobile-card-actions {
      display: flex;
      justify-content: flex-end;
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
  `],
})
export class EmptiesMovementsComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly api = inject(EmptiesApiService);
  private readonly toast = inject(ToastService);

  protected readonly formatDate = formatEmptiesDateFr;
  protected readonly signedBottles = formatSignedBottles;
  protected readonly badgeClass = movementBadgeClass;
  protected readonly kindLabel = movementKindLabelDefault;
  protected readonly formatUser = formatMovementUser;

  protected readonly canManage = computed(() =>
    this.auth.hasPermission('stock.empties_manage'),
  );

  protected readonly containers = signal<EmptyDashboardContainer[]>([]);
  protected readonly containerFilter = signal<string>('');
  protected readonly kindFilter = signal<string>('');
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);
  protected readonly totalCount = signal<number>(0);
  protected readonly movements = signal<EmptyMovementItem[]>([]);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

  protected readonly reversingMovement = signal<EmptyMovementItem | null>(null);
  protected readonly reverseReason = signal<string>('');
  protected readonly reverseError = signal<string | null>(null);
  protected readonly submittingReverse = signal<boolean>(false);

  private querySub?: Subscription;

  ngOnInit(): void {
    this.api.getDashboard().subscribe({
      next: (res) => this.containers.set(res?.containers ?? []),
    });

    this.querySub = this.route.queryParamMap.subscribe((params) => {
      this.containerFilter.set(params.get('container') ?? '');
      this.kindFilter.set(params.get('kind') ?? '');
      this.dateFrom.set(params.get('date_from') ?? '');
      this.dateTo.set(params.get('date_to') ?? '');
      const parsedPage = Number(params.get('page') ?? '1');
      this.page.set(Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1);
      this.loadMovements();
    });
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
  }

  protected loadMovements(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.api
      .listMovements({
        container: this.containerFilter() || undefined,
        kind: this.kindFilter() || undefined,
        date_from: this.dateFrom() || undefined,
        date_to: this.dateTo() || undefined,
        page: this.page(),
        page_size: this.pageSize(),
      })
      .subscribe({
        next: (res) => {
          this.movements.set(res?.results ?? []);
          this.totalCount.set(res?.count ?? 0);
          if (res?.page) this.page.set(res.page);
          this.loading.set(false);
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.loading.set(false);
          this.errorMsg.set(
            err?.message ?? err?.error?.message ?? 'Impossible de charger les mouvements.',
          );
        },
      });
  }

  private updateQuery(patch: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: patch,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected onContainerChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.containerFilter.set(val);
    this.page.set(1);
    this.updateQuery({ container: val || null, page: null });
  }

  protected onKindChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.kindFilter.set(val);
    this.page.set(1);
    this.updateQuery({ kind: val || null, page: null });
  }

  protected onDateFromChange(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.dateFrom.set(val);
    this.page.set(1);
    this.updateQuery({ date_from: val || null, page: null });
  }

  protected onDateToChange(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.dateTo.set(val);
    this.page.set(1);
    this.updateQuery({ date_to: val || null, page: null });
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    this.updateQuery({ page: targetPage > 1 ? String(targetPage) : null });
  }

  protected originLabel(mov: EmptyMovementItem): string {
    if (mov.product && mov.source_type === 'RETURN_FROM_CLIENT') {
      return `Retour client — ${mov.product.name}`;
    }
    if (mov.product && mov.source_type) {
      return `Retour client — ${mov.product.name}`;
    }
    if (mov.source_type === 'empty_count' && mov.source_id !== undefined && mov.source_id !== null) {
      return `Comptage n° ${mov.source_id}`;
    }
    if (mov.product) {
      return mov.product.name;
    }
    return '—';
  }

  protected canReverse(mov: EmptyMovementItem): boolean {
    return !mov.reversed_by && mov.kind !== 'CORRECTION';
  }

  protected openReverseModal(mov: EmptyMovementItem): void {
    this.reversingMovement.set(mov);
    this.reverseReason.set('');
    this.reverseError.set(null);
  }

  protected closeReverseModal(): void {
    if (this.submittingReverse()) return;
    this.reversingMovement.set(null);
  }

  protected submitReverse(event: Event): void {
    event.preventDefault();
    const mov = this.reversingMovement();
    if (!mov || this.submittingReverse()) return;

    const reason = this.reverseReason().trim();
    if (!reason) {
      this.reverseError.set('Le motif est obligatoire.');
      return;
    }

    this.reverseError.set(null);
    this.submittingReverse.set(true);

    this.api.reverseMovement(mov.id, { reason }).subscribe({
      next: () => {
        this.submittingReverse.set(false);
        this.reversingMovement.set(null);
        this.toast.success('Mouvement corrigé.');
        this.loadMovements();
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.submittingReverse.set(false);
        this.reverseError.set(
          err?.message ?? err?.error?.message ?? 'Impossible de corriger ce mouvement.',
        );
      },
    });
  }
}