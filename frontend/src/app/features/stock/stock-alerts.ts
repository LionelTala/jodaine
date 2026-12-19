import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { StockApiService, StockLevelItem, isDepotMissing } from '../../core/stock/stock.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';
import {
  StockQuantityDisplayComponent,
  StockStateBadgeComponent,
  formatBottlesCount,
  formatThresholdDisplay,
  pluralizePackLabel,
} from './stock-parts';

@Component({
  selector: 'app-stock-alerts',
  imports: [
    PageHeaderComponent,
    ModalComponent,
    StockStateBadgeComponent,
    StockQuantityDisplayComponent,
  ],
  template: `
    <section class="stock-alerts">
      <app-page-header
        title="Alertes"
        subtitle="Produits en rupture ou sous leur seuil d'alerte."
      />

      <div class="depot-bar">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="alert-depot" class="field-label">Dépôt</label>
            <select
              id="alert-depot"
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
      } @else if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      } @else if (loading()) {
        <div class="list-card">
          <p class="muted-text">Chargement des alertes...</p>
        </div>
      } @else if (items().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucune alerte en cours.</p>
        </div>
      } @else {
        <div class="list-card desktop-only">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Produit</th>
                  <th>Stock</th>
                  <th>Seuil</th>
                  <th>État</th>
                  @if (canSetThreshold()) {
                    <th>Actions</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of items(); track row.product.id) {
                  <tr>
                    <td>
                      <div class="prod-name">{{ row.product.name }}</div>
                      <div class="prod-meta">{{ productMeta(row) }}</div>
                    </td>
                    <td>
                      <app-stock-quantity-display [item]="row" />
                    </td>
                    <td>{{ formatThreshold(row) }}</td>
                    <td>
                      <app-stock-state-badge [state]="row.state" [label]="row.state_label" />
                    </td>
                    @if (canSetThreshold()) {
                      <td>
                        <button
                          type="button"
                          class="btn-sm"
                          (click)="openThresholdModal(row)"
                        >
                          Seuil
                        </button>
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="cards-list mobile-only">
          @for (row of items(); track row.product.id) {
            <article class="mobile-card">
              <div class="mobile-card-top">
                <div>
                  <div class="prod-name">{{ row.product.name }}</div>
                  <div class="prod-meta">{{ productMeta(row) }}</div>
                </div>
                <app-stock-state-badge [state]="row.state" [label]="row.state_label" />
              </div>
              <div class="mobile-card-row">
                <span class="meta-label">Stock :</span>
                <app-stock-quantity-display [item]="row" />
              </div>
              <div class="mobile-card-row">
                <span class="meta-label">Seuil :</span>
                <span>{{ formatThreshold(row) }}</span>
              </div>
              @if (canSetThreshold()) {
                <div class="mobile-card-actions">
                  <button
                    type="button"
                    class="btn-sm"
                    (click)="openThresholdModal(row)"
                  >
                    Seuil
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

      @if (editingRow(); as target) {
        <app-modal
          title="Seuil d'alerte"
          [open]="true"
          (close)="closeThresholdModal()"
        >
          <form class="modal-form" (submit)="saveThreshold($event)" novalidate>
            <p class="modal-subtitle">
              <strong>{{ target.product.name }}</strong> · {{ target.product.reference }}
            </p>

            <div class="field">
              <label class="label" for="alert-threshold-input">
                Seuil, en {{ thresholdUnitPlural(target) }}
              </label>
              <input
                id="alert-threshold-input"
                type="text"
                inputmode="numeric"
                class="input"
                placeholder="Vide pour retirer le seuil"
                [value]="thresholdInput()"
                (input)="onThresholdInput($event)"
              />
              <p class="hint-text">
                L'alerte se déclenche lorsque le stock, bouteilles restantes comprises, atteint ou passe sous ce seuil.
              </p>
              @if (convertedBottlesText(target); as conv) {
                <p class="hint-text">= {{ conv }}</p>
              }
              @if (thresholdError()) {
                <p class="field-error" role="alert">{{ thresholdError() }}</p>
              }
            </div>

            <div class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                [disabled]="savingThreshold()"
                (click)="closeThresholdModal()"
              >
                Annuler
              </button>
              <button
                type="submit"
                class="btn-primary"
                [disabled]="savingThreshold()"
              >
                {{ savingThreshold() ? 'Enregistrement...' : 'Enregistrer' }}
              </button>
            </div>
          </form>
        </app-modal>
      }
    </section>
  `,
  styles: [`
    .stock-alerts { display: flex; flex-direction: column; gap: 1.15rem; }

    .depot-bar { display: flex; gap: 1rem; flex-wrap: wrap; }

    .filter-field { display: flex; flex-direction: column; gap: 0.25rem; min-width: 14rem; }

    .field-label { font-size: 0.78rem; font-weight: 600; color: var(--jd-muted, #5b6b82); }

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

    .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.15rem 1.35rem;
    }

    .table-wrap { overflow-x: auto; }

    .data-table { width: 100%; border-collapse: collapse; }

    .data-table th, .data-table td {
      padding: 0.75rem 0.65rem;
      text-align: left;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      vertical-align: middle;
    }

    .data-table th {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .prod-name { font-weight: 700; color: var(--jd-text, #1f2a44); }
    .prod-meta { font-size: 0.8rem; color: var(--jd-muted, #5b6b82); }

    .field { display: flex; flex-direction: column; gap: 0.35rem; }
    .label { font-size: 0.82rem; font-weight: 600; color: var(--jd-text, #1f2a44); }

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

    .hint-text, .muted-text, .empty-text {
      margin: 0;
      font-size: 0.85rem;
      color: var(--jd-muted, #5b6b82);
    }

    .field-error {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 500;
      color: #b91c1c;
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

    .pagination-info { font-size: 0.85rem; color: var(--jd-muted, #5b6b82); }
    .pagination-btns { display: flex; gap: 0.5rem; }

    .btn-sm {
      padding: 0.35rem 0.7rem;
      border-radius: 7px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-primary {
      padding: 0.55rem 1.1rem;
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

    .modal-form { display: flex; flex-direction: column; gap: 0.9rem; }
    .modal-subtitle { margin: 0; font-size: 0.88rem; color: var(--jd-muted, #5b6b82); }
    .modal-actions { display: flex; justify-content: flex-end; gap: 0.65rem; }

    .cards-list { display: flex; flex-direction: column; gap: 0.75rem; }

    .mobile-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 10px;
      padding: 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .mobile-card-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.5rem;
    }

    .mobile-card-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.85rem;
    }

    .mobile-card-actions { display: flex; justify-content: flex-end; }
    .meta-label { color: var(--jd-muted, #5b6b82); }
    .mobile-only { display: none; }

    @media (max-width: 767px) {
      .desktop-only { display: none; }
      .mobile-only { display: flex; }
    }

    button:disabled { opacity: 0.55; cursor: not-allowed; }
  `],
})
export class StockAlertsComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly stockApi = inject(StockApiService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();

  protected readonly canSetThreshold = computed(() => this.auth.hasPermission('stock.thresholds'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);
  protected readonly items = signal<StockLevelItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly editingRow = signal<StockLevelItem | null>(null);
  protected readonly thresholdInput = signal<string>('');
  protected readonly thresholdError = signal<string | null>(null);
  protected readonly savingThreshold = signal<boolean>(false);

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

      const parsedPage = Number(params.get('page') ?? '1');
      const pageNum = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
      this.page.set(pageNum);

      if (this.needsDepot()) {
        this.items.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.fetchAlerts();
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

  protected fetchAlerts(): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);

    this.stockApi.listAlerts({ page: this.page(), page_size: this.pageSize() }, this.depotId()).subscribe({
      next: (res) => {
        this.items.set(res?.results ?? []);
        this.totalCount.set(res?.count ?? 0);
        if (res?.page) this.page.set(res.page);
        this.loading.set(false);
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.loading.set(false);
        this.errorMsg.set(
          isDepotMissing(err as never)
            ? 'Veuillez sélectionner un dépôt pour afficher les données.'
            : err?.message ?? err?.error?.message ?? 'Impossible de charger les alertes.',
        );
      },
    });
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: targetPage > 1 ? targetPage : null },
      queryParamsHandling: 'merge',
    });
  }

  protected productMeta(row: StockLevelItem): string {
    const parts = [row.product.reference, row.product.brand_name, row.product.volume_label].filter(Boolean);
    return parts.join(' · ');
  }

  protected formatThreshold(row: StockLevelItem): string {
    return formatThresholdDisplay(row.threshold_packs, row.product.pack_label);
  }

  protected thresholdUnitPlural(row: StockLevelItem): string {
    const base = (row.product.pack_label ?? '').trim() || 'casier';
    const lower = base.toLowerCase();
    if (lower === 'casier') return 'casiers';
    if (lower === 'carton') return 'cartons';
    return pluralizePackLabel(base, 2).toLowerCase();
  }

  protected convertedBottlesText(row: StockLevelItem): string | null {
    const raw = this.thresholdInput().trim();
    if (!raw || !/^\d+$/.test(raw)) return null;
    const packs = Number(raw);
    if (!Number.isSafeInteger(packs) || packs < 1) return null;
    const units = Number(row.product.units_per_pack ?? 0);
    if (!units || units <= 0) return null;
    return formatBottlesCount(packs * units);
  }

  protected openThresholdModal(row: StockLevelItem): void {
    this.editingRow.set(row);
    this.thresholdInput.set(
      row.threshold_packs !== null && row.threshold_packs !== undefined
        ? String(row.threshold_packs)
        : '',
    );
    this.thresholdError.set(null);
  }

  protected closeThresholdModal(): void {
    if (this.savingThreshold()) return;
    this.editingRow.set(null);
    this.thresholdError.set(null);
  }

  protected onThresholdInput(event: Event): void {
    this.thresholdInput.set((event.target as HTMLInputElement).value);
    this.thresholdError.set(null);
  }

  protected saveThreshold(event: Event): void {
    event.preventDefault();
    const target = this.editingRow();
    if (!target || this.savingThreshold()) return;

    const raw = this.thresholdInput().trim();
    let payloadValue: number | null = null;

    if (raw !== '') {
      if (!/^\d+$/.test(raw)) {
        this.thresholdError.set('Le seuil doit être un entier supérieur ou égal à 1.');
        return;
      }
      const num = Number(raw);
      if (!Number.isSafeInteger(num) || num < 1) {
        this.thresholdError.set('Le seuil doit être un entier supérieur ou égal à 1.');
        return;
      }
      payloadValue = num;
    }

    this.savingThreshold.set(true);
    this.thresholdError.set(null);

    this.stockApi.setThreshold(target.product.id, payloadValue, this.depotId()).subscribe({
      next: () => {
        this.savingThreshold.set(false);
        this.editingRow.set(null);
        this.toast.success('Seuil mis à jour.');
        this.fetchAlerts();
      },
      error: (err: {
        message?: string;
        errors?: Record<string, string[] | string> | null;
        error?: { message?: string; errors?: Record<string, string[] | string> | null; threshold_packs?: string[] | string };
      }) => {
        this.savingThreshold.set(false);
        const fieldErr = err?.errors?.['threshold_packs'] ?? err?.error?.errors?.['threshold_packs'] ?? err?.error?.['threshold_packs'];
        if (fieldErr) {
          this.thresholdError.set(Array.isArray(fieldErr) ? String(fieldErr[0]) : String(fieldErr));
          return;
        }
        this.thresholdError.set(
          err?.message ?? err?.error?.message ?? 'Impossible de mettre à jour le seuil.',
        );
      },
    });
  }
}