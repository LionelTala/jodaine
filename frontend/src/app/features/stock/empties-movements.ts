import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  EmptyDashboardBrand,
  EmptiesApiService,
  EmptyMovementItem,
  EmptyUserRef,
  isDepotMissing,
} from '../../core/stock/empties.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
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
  imports: [EmptiesShellHeaderComponent],
  template: `
    <section class="empties-page">
      <app-empties-shell-header />

      <div class="depot-bar">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="mov-depot" class="field-label">Dépôt</label>
            <select
              id="mov-depot"
              class="field-select"
              [value]="depotId() ?? ''"
              (change)="onDepotChange($event)"
            >
              <option value="">— Sélectionner —</option>
              @for (d of depots(); track d.id) {
                <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
              }
            </select>
          </div>
        } @else if (auth.user()?.depot; as empDepot) {
          <div class="filter-field">
            <label class="field-label">Dépôt</label>
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          </div>
        }
      </div>

      @if (needsDepot()) {
        <div class="list-card" role="status">
          <p class="state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="muted-text">Utilisez le sélecteur « Dépôt » ci-dessus.</p>
        </div>
      } @else {
        <div class="filters-card">
          <div class="filters-grid">
            <div class="field">
              <label class="label" for="mov-brand">Marque</label>
              <select
                id="mov-brand"
                class="input"
                [value]="brandFilter()"
                (change)="onBrandChange($event)"
              >
                <option value="">Toutes</option>
                @for (b of brands(); track b.brand.id) {
                  <option [value]="b.brand.id">{{ b.brand.name }}</option>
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
        } @else if (loading()) {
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
                    <th>Motif</th>
                    <th>Auteur</th>
                    <th>Origine / État</th>
                  </tr>
                </thead>
                <tbody>
                  @for (mov of movements(); track mov.id) {
                    <tr>
                      <td>{{ formatDate(mov.created_at) }}</td>
                      <td class="brand-name">{{ mov.brand.name }}</td>
                      <td>
                        <span class="kind-badge" [class]="badgeClass(mov)">
                          {{ mov.kind_label || movementKindLabelDefault(mov.kind) }}
                        </span>
                      </td>
                      <td>
                        <span
                          class="delta-text"
                          [class.delta-pos]="mov.bottles_delta > 0"
                          [class.delta-neg]="mov.bottles_delta < 0"
                        >
                          {{ formatSignedBottles(mov.bottles_delta) }}
                        </span>
                      </td>
                      <td>{{ mov.balance_after }} bouteille(s)</td>
                      <td>{{ mov.reason || '—' }}</td>
                      <td>{{ userLabel(mov.created_by) }}</td>
                      <td>
                        <div class="status-stack">
                          @if (sourceLabel(mov); as src) {
                            <span class="source-text">{{ src }}</span>
                          }
                          @if (mov.reversed_by !== null && mov.reversed_by !== undefined) {
                            <span class="tag-reversed">Corrigé</span>
                          }
                          @if (mov.reverses !== null && mov.reverses !== undefined) {
                            <span class="tag-correction">
                              Correction du mouvement n° {{ mov.reverses }}
                            </span>
                          }
                        </div>
                      </td>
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
                    <div class="brand-name">{{ mov.brand.name }}</div>
                    <div class="meta-line">{{ formatDate(mov.created_at) }}</div>
                  </div>
                  <span class="kind-badge" [class]="badgeClass(mov)">
                    {{ mov.kind_label || movementKindLabelDefault(mov.kind) }}
                  </span>
                </div>
                <div class="mobile-card-row">
                  <span>Quantité :</span>
                  <strong>{{ formatSignedBottles(mov.bottles_delta) }}</strong>
                </div>
                <div class="mobile-card-row">
                  <span>Solde après :</span>
                  <span>{{ mov.balance_after }} bouteille(s)</span>
                </div>
                @if (mov.reason) {
                  <div class="mobile-card-row">
                    <span>Motif :</span>
                    <span>{{ mov.reason }}</span>
                  </div>
                }
                <div class="mobile-card-row">
                  <span>Auteur :</span>
                  <span>{{ userLabel(mov.created_by) }}</span>
                </div>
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
      }
    </section>
  `,
  styles: [`
    .empties-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .depot-bar {
      display: flex;
      gap: 1rem;
      flex-wrap: wrap;
    }

    .filter-field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 14rem;
    }

    .field-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
    }

    .field-select {
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      padding: 0.5rem 0.7rem;
      font-size: 0.88rem;
      font-family: inherit;
      cursor: pointer;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.42rem 0.65rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }

    .state-title {
      margin: 0 0 0.35rem;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .filters-card, .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.15rem 1.35rem;
    }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.85rem;
    }

    @media (max-width: 1100px) {
      .filters-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 640px) {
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

    .input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.55rem 0.7rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-size: 0.88rem;
    }

    .table-wrap {
      overflow-x: auto;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
    }

    .data-table th, .data-table td {
      padding: 0.7rem 0.6rem;
      text-align: left;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.85rem;
    }

    .data-table th {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .brand-name {
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
    }

    .meta-line {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }

    .kind-badge {
      display: inline-block;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .tone-green { background: #e6f6ec; color: #166534; }
    .tone-red { background: #fee2e2; color: #991b1b; }
    .tone-blue { background: #dbeafe; color: #1d4ed8; }
    .tone-gray { background: #f1f5f9; color: #475569; }

    .delta-text { font-weight: 700; }
    .delta-pos { color: #166534; }
    .delta-neg { color: #991b1b; }

    .status-stack {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .source-text {
      font-size: 0.8rem;
      color: var(--jd-navy, #0a2a66);
    }

    .tag-reversed {
      display: inline-block;
      font-size: 0.76rem;
      font-weight: 700;
      color: #991b1b;
    }

    .tag-correction {
      display: inline-block;
      font-size: 0.76rem;
      font-weight: 600;
      color: #475569;
    }

    .muted-text, .empty-text {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-muted, #5b6b82);
    }

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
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

    .mobile-card-top, .mobile-card-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.84rem;
    }

    .mobile-only { display: none; }

    @media (max-width: 767px) {
      .desktop-only { display: none; }
      .mobile-only { display: flex; }
    }
  `],
})
export class EmptiesMovementsComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(EmptiesApiService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();

  protected readonly formatDate = formatEmptiesDateFr;
  protected readonly formatSignedBottles = formatSignedBottles;
  protected readonly movementKindLabelDefault = movementKindLabelDefault;
  protected readonly userLabel = formatMovementUser;

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly brands = signal<EmptyDashboardBrand[]>([]);
  protected readonly brandFilter = signal<string>('');
  protected readonly kindFilter = signal<string>('');
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);
  protected readonly movements = signal<EmptyMovementItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);

      const qBrand = params.get('brand') ?? '';
      const qKind = params.get('kind') ?? '';
      const qFrom = params.get('date_from') ?? '';
      const qTo = params.get('date_to') ?? '';
      const parsedPage = Number(params.get('page') ?? '1');
      const pageNum = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

      this.brandFilter.set(qBrand);
      this.kindFilter.set(qKind);
      this.dateFrom.set(qFrom);
      this.dateTo.set(qTo);
      this.page.set(pageNum);

      if (this.needsDepot()) {
        this.movements.set([]);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.loadBrands();
      this.fetchMovements();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { depot: valid, page: null },
      queryParamsHandling: 'merge',
    });
  }

  protected onBrandChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.brandFilter.set(val);
    this.page.set(1);
    this.syncUrl({ brand: val, page: 1 });
  }

  protected onKindChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.kindFilter.set(val);
    this.page.set(1);
    this.syncUrl({ kind: val, page: 1 });
  }

  protected onDateFromChange(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.dateFrom.set(val);
    this.page.set(1);
    this.syncUrl({ date_from: val, page: 1 });
  }

  protected onDateToChange(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.dateTo.set(val);
    this.page.set(1);
    this.syncUrl({ date_to: val, page: 1 });
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    this.syncUrl({ page: targetPage });
  }

  protected badgeClass(mov: EmptyMovementItem): string {
    return movementBadgeClass(mov.kind);
  }

  protected sourceLabel(mov: EmptyMovementItem): string | null {
    if (!mov.source_type) return null;
    if (mov.source_id !== null && mov.source_id !== undefined) {
      return `${mov.source_type} ${mov.source_id}`;
    }
    return String(mov.source_type);
  }

  private loadBrands(): void {
    if (this.needsDepot()) return;
    this.api.getDashboard(this.depotId()).subscribe({
      next: (res) => this.brands.set(res.brands ?? []),
      error: () => this.brands.set([]),
    });
  }

  private fetchMovements(): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);

    this.api
      .listMovements(
        {
          brand: this.brandFilter() || undefined,
          kind: this.kindFilter() || undefined,
          date_from: this.dateFrom() || undefined,
          date_to: this.dateTo() || undefined,
          page: this.page(),
          page_size: this.pageSize(),
        },
        this.depotId(),
      )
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
            isDepotMissing(err as never)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err?.message ?? err?.error?.message ?? 'Impossible de charger les mouvements.',
          );
        },
      });
  }

  private syncUrl(overrides: {
    brand?: string;
    kind?: string;
    date_from?: string;
    date_to?: string;
    page?: number;
  }): void {
    const brand = overrides.brand !== undefined ? overrides.brand : this.brandFilter();
    const kind = overrides.kind !== undefined ? overrides.kind : this.kindFilter();
    const dateFrom = overrides.date_from !== undefined ? overrides.date_from : this.dateFrom();
    const dateTo = overrides.date_to !== undefined ? overrides.date_to : this.dateTo();
    const pageNum = overrides.page !== undefined ? overrides.page : this.page();

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        brand: brand || null,
        kind: kind || null,
        date_from: dateFrom || null,
        date_to: dateTo || null,
        page: pageNum > 1 ? String(pageNum) : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}