import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import {
  StockApiService,
  StockLevelItem,
  StockState,
  StockSummaryResponse,
} from '../../core/stock/stock.api';
import { PageHeaderComponent } from '../../shared/page-header';
import {
  StockQuantityDisplayComponent,
  StockStateBadgeComponent,
  formatThresholdDisplay,
} from './stock-parts';

interface SummaryCardConfig {
  state: StockState;
  label: string;
}

const SUMMARY_CARDS: SummaryCardConfig[] = [
  { state: 'NORMAL', label: 'Normal' },
  { state: 'LOW', label: 'Faible' },
  { state: 'CRITICAL', label: 'Critique' },
  { state: 'RUPTURE', label: 'Rupture' },
  { state: 'NOT_CONFIGURED', label: 'Non configuré' },
];

@Component({
  selector: 'app-stock-dashboard',
  imports: [
    RouterLink,
    PageHeaderComponent,
    StockStateBadgeComponent,
    StockQuantityDisplayComponent,
  ],
  template: `
    <section class="stock-dash">
      <app-page-header
        title="Stock"
        subtitle="Vue d'ensemble de l'état de vos stocks."
      />

      @if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      }

      <div class="summary-meta">
        <span>{{ totalProducts() }} produits actifs</span>
      </div>

      <div class="summary-grid">
        @for (card of cards; track card.state) {
          <a
            class="summary-card"
            [routerLink]="['/stock/produits']"
            [queryParams]="{ state: card.state }"
          >
            <span class="summary-count">{{ cardCount(card.state) }}</span>
            <app-stock-state-badge [state]="card.state" [label]="card.label" />
          </a>
        }
      </div>

      <div class="alerts-panel">
        <div class="panel-header">
          <h2 class="panel-title">Alertes à traiter</h2>
          <a class="link-action" routerLink="/stock/alertes">Voir toutes les alertes</a>
        </div>

        @if (loading()) {
          <p class="muted-text">Chargement des alertes...</p>
        } @else if (topAlerts().length === 0) {
          <p class="empty-text">
            Aucune alerte : tous les stocks configurés sont au-dessus de leur seuil.
          </p>
        } @else {
          <div class="table-wrap desktop-only">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Produit</th>
                  <th>Stock</th>
                  <th>Seuil</th>
                  <th>État</th>
                </tr>
              </thead>
              <tbody>
                @for (row of topAlerts(); track row.product.id) {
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
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="cards-list mobile-only">
            @for (row of topAlerts(); track row.product.id) {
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
              </article>
            }
          </div>
        }
        <div class="stock-quick-actions">
          @if (canReceiveStock()) {
            <a routerLink="/stock/entrees" class="btn-secondary">Nouvelle entrée</a>
          }
          @if (canIssueStock()) {
            <a routerLink="/stock/sorties" class="btn-secondary">Nouvelle sortie</a>
          }
          <a routerLink="/stock/alertes" class="link-alerts">Voir toutes les alertes</a>
        </div>
      </div>
    </section>
  `,
  styles: [`
    .stock-dash {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .summary-meta {
      font-size: 0.9rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
    }

    .summary-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 0.9rem;
    }

    @media (max-width: 1100px) {
      .summary-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }

    @media (max-width: 640px) {
      .summary-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    .summary-card {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.6rem;
      padding: 1.1rem 1.15rem;
      border-radius: 12px;
      border: 1px solid var(--jd-border, #e3e8f0);
      background: var(--jd-card, #ffffff);
      text-decoration: none;
      color: inherit;
    }

    .summary-card:hover {
      border-color: var(--jd-navy, #0a2a66);
    }

    .summary-count {
      font-size: 1.75rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
      line-height: 1.1;
    }

    .alerts-panel {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.25rem 1.4rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .panel-title {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .link-action {
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      text-decoration: none;
    }

    .link-action:hover {
      text-decoration: underline;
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
      vertical-align: middle;
    }

    .data-table th {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .prod-name {
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
    }

    .prod-meta {
      font-size: 0.8rem;
      color: var(--jd-muted, #5b6b82);
    }

    .muted-text,
    .empty-text {
      margin: 0;
      color: var(--jd-muted, #5b6b82);
      font-size: 0.9rem;
    }

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
    }

    .cards-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .mobile-card {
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

    .meta-label {
      color: var(--jd-muted, #5b6b82);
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
export class StockDashboardComponent implements OnInit {
  private readonly stockApi = inject(StockApiService);
  private readonly auth = inject(AuthService);

  protected readonly canReceiveStock = computed<boolean>(() =>
    this.auth.hasPermission('stock.receive'),
  );
  protected readonly canIssueStock = computed<boolean>(() =>
    this.auth.hasPermission('stock.issue'),
  );

  protected readonly cards = SUMMARY_CARDS;
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly summary = signal<StockSummaryResponse | null>(null);
  protected readonly alerts = signal<StockLevelItem[]>([]);

  protected readonly totalProducts = computed<number>(() => this.summary()?.total_products ?? 0);
  protected readonly topAlerts = computed<StockLevelItem[]>(() => this.alerts().slice(0, 10));

  ngOnInit(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.stockApi.getSummary().subscribe({
      next: (res) => {
        this.summary.set(res);
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.errorMsg.set(
          err?.message ?? err?.error?.message ?? 'Impossible de charger le résumé du stock.',
        );
      },
    });

    this.stockApi.listAlerts({ page: 1, page_size: 10 }).subscribe({
      next: (res) => {
        this.alerts.set((res?.results ?? []).slice(0, 10));
        this.loading.set(false);
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.loading.set(false);
        this.errorMsg.set(
          err?.message ?? err?.error?.message ?? 'Impossible de charger les alertes de stock.',
        );
      },
    });
  }

  protected cardCount(state: StockState): number {
    return this.summary()?.counts?.[state] ?? 0;
  }

  protected productMeta(row: StockLevelItem): string {
    const parts = [row.product.reference, row.product.brand_name, row.product.volume_label].filter(
      Boolean,
    );
    return parts.join(' · ');
  }

  protected formatThreshold(row: StockLevelItem): string {
    return formatThresholdDisplay(row.threshold_packs, row.product.pack_label);
  }
}
