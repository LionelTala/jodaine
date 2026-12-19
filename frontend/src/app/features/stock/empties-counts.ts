import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  EmptyDashboardBrand,
  EmptiesApiService,
  EmptyCountItem,
  EmptyUserRef,
  isDepotMissing,
} from '../../core/stock/empties.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { EmptiesShellHeaderComponent, formatEmptiesDateFr } from './empties-parts';

function formatCounterUser(u: EmptyUserRef | string | null | undefined): string {
  if (!u) return '—';
  if (typeof u === 'string') return u.trim() || '—';
  return (u.display_name || u.username || '').trim() || '—';
}

@Component({
  selector: 'app-empties-counts',
  imports: [EmptiesShellHeaderComponent],
  template: `
    <section class="empties-page">
      <app-empties-shell-header />

      <div class="depot-bar">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="cnt-depot" class="field-label">Dépôt</label>
            <select
              id="cnt-depot"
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
          <div class="filters-row">
            <div class="field">
              <label class="label" for="cnt-brand">Marque</label>
              <select
                id="cnt-brand"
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

            <label class="toggle-field" for="cnt-variance-toggle">
              <input
                id="cnt-variance-toggle"
                type="checkbox"
                [checked]="withVariance()"
                (change)="onVarianceToggle($event)"
              />
              <span>Seulement les écarts</span>
            </label>
          </div>
        </div>

        @if (errorMsg()) {
          <div class="alert-error" role="alert">{{ errorMsg() }}</div>
        } @else if (loading()) {
          <div class="list-card">
            <p class="muted-text">Chargement des comptages...</p>
          </div>
        } @else if (counts().length === 0) {
          <div class="list-card">
            <p class="empty-text">Aucun comptage d’emballages vides trouvé.</p>
          </div>
        } @else {
          <div class="list-card desktop-only">
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Marque</th>
                    <th>Théorique</th>
                    <th>Compté</th>
                    <th>Écart</th>
                    <th>Justification</th>
                    <th>Auteur</th>
                    <th>Ajustement lié</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of counts(); track row.id) {
                    <tr>
                      <td>{{ formatDate(row.counted_at) }}</td>
                      <td class="brand-name">{{ row.brand.name }}</td>
                      <td>{{ row.theoretical_bottles }}</td>
                      <td>{{ row.counted_bottles }}</td>
                      <td>
                        <span class="var-badge" [class]="varianceClass(row.variance_bottles)">
                          {{ row.variance_label }}
                        </span>
                      </td>
                      <td>{{ row.justification || '—' }}</td>
                      <td>{{ formatUser(row.counted_by) }}</td>
                      <td>{{ adjustmentLinkLabel(row.movement) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>

          <div class="cards-list mobile-only">
            @for (row of counts(); track row.id) {
              <article class="mobile-card">
                <div class="mobile-card-top">
                  <div>
                    <div class="brand-name">{{ row.brand.name }}</div>
                    <div class="sub-meta">{{ formatDate(row.counted_at) }}</div>
                  </div>
                  <span class="var-badge" [class]="varianceClass(row.variance_bottles)">
                    {{ row.variance_label }}
                  </span>
                </div>
                <div class="mobile-card-row">
                  <span>Théorique :</span>
                  <span>{{ row.theoretical_bottles }}</span>
                </div>
                <div class="mobile-card-row">
                  <span>Compté :</span>
                  <span>{{ row.counted_bottles }}</span>
                </div>
                <div class="mobile-card-row">
                  <span>Justification :</span>
                  <span>{{ row.justification || '—' }}</span>
                </div>
                <div class="mobile-card-row">
                  <span>Auteur :</span>
                  <span>{{ formatUser(row.counted_by) }}</span>
                </div>
                <div class="mobile-card-row">
                  <span>Ajustement lié :</span>
                  <span>{{ adjustmentLinkLabel(row.movement) }}</span>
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
      padding: 1.05rem 1.25rem;
    }

    .filters-row {
      display: flex;
      align-items: flex-end;
      gap: 1.25rem;
      flex-wrap: wrap;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 220px;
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
      font-family: inherit;
    }

    .toggle-field {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding-bottom: 0.5rem;
      font-size: 0.86rem;
      font-weight: 600;
      color: var(--jd-text, #1f2a44);
      cursor: pointer;
    }

    .table-wrap {
      overflow-x: auto;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
    }

    .data-table th, .data-table td {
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

    .brand-name {
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .sub-meta {
      font-size: 0.76rem;
      color: var(--jd-muted, #5b6b82);
    }

    .var-badge {
      display: inline-block;
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .var-pos { background: #e6f6ec; color: #166534; }
    .var-neg { background: #fee2e2; color: #991b1b; }
    .var-none { background: #f1f5f9; color: #475569; }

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

    .muted-text, .empty-text {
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
export class EmptiesCountsComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(EmptiesApiService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();

  protected readonly formatDate = formatEmptiesDateFr;
  protected readonly formatUser = formatCounterUser;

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
  protected readonly withVariance = signal<boolean>(false);
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);
  protected readonly totalCount = signal<number>(0);
  protected readonly counts = signal<EmptyCountItem[]>([]);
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

      if (this.needsDepot()) {
        this.brands.set([]);
        this.counts.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.loadBrands();
      this.loadCounts();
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

  private loadBrands(): void {
    if (this.needsDepot()) return;
    this.api.getDashboard(this.depotId()).subscribe({
      next: (res) => this.brands.set(res?.brands ?? []),
      error: () => this.brands.set([]),
    });
  }

  protected loadCounts(): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);

    this.api
      .listCounts(
        {
          brand: this.brandFilter() || undefined,
          with_variance: this.withVariance(),
          page: this.page(),
          page_size: this.pageSize(),
        },
        this.depotId(),
      )
      .subscribe({
        next: (res) => {
          this.counts.set(res?.results ?? []);
          this.totalCount.set(res?.count ?? 0);
          if (res?.page) this.page.set(res.page);
          this.loading.set(false);
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.loading.set(false);
          this.errorMsg.set(
            isDepotMissing(err as never)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err?.message ?? err?.error?.message ?? 'Impossible de charger les comptages.',
          );
        },
      });
  }

  protected onBrandChange(event: Event): void {
    this.brandFilter.set((event.target as HTMLSelectElement).value);
    this.page.set(1);
    this.loadCounts();
  }

  protected onVarianceToggle(event: Event): void {
    this.withVariance.set((event.target as HTMLInputElement).checked);
    this.page.set(1);
    this.loadCounts();
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    this.loadCounts();
  }

  protected varianceClass(varianceBottles: number): string {
    const v = Number(varianceBottles ?? 0);
    if (v > 0) return 'var-pos';
    if (v < 0) return 'var-neg';
    return 'var-none';
  }

  protected adjustmentLinkLabel(movementId: number | string | null | undefined): string {
    if (movementId === null || movementId === undefined || movementId === '') return '—';
    return `Ajustement n° ${movementId}`;
  }
}