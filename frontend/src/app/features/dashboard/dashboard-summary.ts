import { 
  ChangeDetectionStrategy, 
  Component, 
  OnInit, 
  computed, 
  inject, 
  signal 
} from '@angular/core';

import { ActivatedRoute, Router } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import {
  DashboardApiService,
  DashboardPeriodCode,
  DashboardSummaryResponse,
  DashboardTopProduct,
} from '../../core/dashboard/dashboard.api';
import { ApiError } from '../../core/models/api-error.model';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';

interface PeriodOption {
  code: DashboardPeriodCode;
  label: string;
}

const PERIOD_OPTIONS: PeriodOption[] = [
  { code: 'today', label: "Aujourd'hui" },
  { code: 'yesterday', label: 'Hier' },
  { code: 'this_week', label: 'Cette semaine' },
  { code: 'this_month', label: 'Ce mois' },
  { code: 'last_month', label: 'Mois précédent' },
  { code: 'this_year', label: 'Cette année' },
  { code: 'custom', label: 'Période personnalisée' },
];

@Component({
  selector: 'app-dashboard-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="dash-section" aria-label="Tableau de bord">
      <div class="filter-bar">
        @if (showDepotSelector()) {
          <div class="depot-selector">
            <label class="depot-selector__label" for="dash-depot">Dépôt</label>
            <select
              id="dash-depot"
              class="depot-selector__select"
              [value]="depotId() ?? ''"
              (change)="onDepotChange($event)"
            >
              <option value="">Tous les dépôts</option>
              @for (d of depots(); track d.id) {
                <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
              }
            </select>
          </div>
        } @else if (auth.user()?.depot; as empDepot) {
          <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
        }
        <div class="period-buttons" role="group" aria-label="Période du tableau de bord">
          @for (opt of periodOptions; track opt.code) {
            <button
              type="button"
              class="period-btn"
              [class.period-btn--active]="selectedPeriod() === opt.code"
              [attr.aria-pressed]="selectedPeriod() === opt.code"
              (click)="selectPeriod(opt.code)"
            >
              {{ opt.label }}
            </button>
          }
        </div>

        @if (selectedPeriod() === 'custom') {
          <form class="custom-range" (submit)="applyCustomRange($event)" novalidate>
            <label class="range-field">
              <span>Du</span>
              <input
                type="date"
                [value]="dateFrom()"
                (input)="onDateFromInput($event)"
              />
            </label>
            <label class="range-field">
              <span>Au</span>
              <input
                type="date"
                [value]="dateTo()"
                (input)="onDateToInput($event)"
              />
            </label>
            <button type="submit" class="btn-apply" [disabled]="loading()">
              Appliquer
            </button>
          </form>
        }
      </div>

      @if (activePeriodInfo(); as periodInfo) {
        <p class="period-meta">
          Période active : <strong>{{ periodInfo.label }}</strong>
          ({{ periodInfo.date_from }} — {{ periodInfo.date_to }})
        </p>
      }

      @if (loading()) {
        <div class="state-card" role="status">
          <div class="spinner"></div>
          <p>Chargement des indicateurs…</p>
        </div>
      } @else if (errorMessage()) {
        <div class="state-card state-card--error" role="alert">
          <p>{{ errorMessage() }}</p>
          <button type="button" class="btn-retry" (click)="reload()">Réessayer</button>
        </div>
      } @else if (!hasAnyVisibleModule()) {
        <div class="state-card">
          Aucun indicateur disponible pour vos permissions actuelles sur cette période.
        </div>
      } @else {
        <div class="kpi-grid">
          @if (salesData(); as sales) {
            <article class="dash-card">
              <div class="dash-card__header">
                <h3 class="dash-card__title">Ventes et chiffre d'affaires</h3>
                <span class="dash-card__tag">Commercial</span>
              </div>

              <div class="metric-main">{{ formatFcfa(sales.revenue) }}</div>
              <div class="metric-sub">Chiffre d'affaires encaissé</div>

              <dl class="metric-list">
                <div class="metric-row">
                  <dt>Commandes</dt>
                  <dd>{{ formatInt(sales.orders_count) }}</dd>
                </div>
                <div class="metric-row">
                  <dt>Panier moyen</dt>
                  <dd>{{ formatFcfa(sales.average_basket) }}</dd>
                </div>
              </dl>

              <div class="top-products">
                <h4 class="top-products__title">Produits les plus vendus (Top 5)</h4>
                @if (sales.top_products.length === 0) {
                  <p class="empty-inline">Aucune vente enregistrée sur cette période.</p>
                } @else {
                  <ul class="bar-list">
                    @for (item of sales.top_products; track item.product_id) {
                      <li class="bar-item">
                        <div class="bar-item__head">
                          <span class="bar-item__name" [title]="item.name">
                            {{ item.name }}
                            <span class="bar-item__ref">({{ item.reference }})</span>
                          </span>
                          <span class="bar-item__val">
                            {{ formatQty(item.quantity) }} · {{ formatFcfa(item.revenue) }}
                          </span>
                        </div>
                        <div class="bar-track" aria-hidden="true">
                          <div
                            class="bar-fill"
                            [style.width.%]="topProductBarWidth(item)"
                          ></div>
                        </div>
                      </li>
                    }
                  </ul>
                }
              </div>
            </article>
          }

          @if (customersData(); as customers) {
            <article class="dash-card">
              <div class="dash-card__header">
                <h3 class="dash-card__title">Clients</h3>
                <span class="dash-card__tag">Portefeuille</span>
              </div>

              <div class="metric-main">{{ formatInt(customers.total_active) }}</div>
              <div class="metric-sub">Clients actifs</div>

              <dl class="metric-list">
                <div class="metric-row">
                  <dt>Nouveaux sur la période</dt>
                  <dd>{{ formatInt(customers.created_in_period) }}</dd>
                </div>
              </dl>
            </article>
          }

          @if (stockData(); as stock) {
            <article class="dash-card">
              <div class="dash-card__header">
                <h3 class="dash-card__title">Stock</h3>
                <span class="dash-card__tag dash-card__tag--orange">Logistique</span>
              </div>

              <div class="metric-main">{{ formatInt(stock.total_bottles) }}</div>
              <div class="metric-sub">Bouteilles en stock</div>

              <dl class="metric-list">
                <div class="metric-row">
                  <dt>Produits en rupture</dt>
                  <dd class="val-danger">{{ formatInt(stock.products_in_rupture) }}</dd>
                </div>
                <div class="metric-row">
                  <dt>Produits en alerte</dt>
                  <dd class="val-warn">{{ formatInt(stock.products_in_alert) }}</dd>
                </div>
                <div class="metric-row">
                  <dt>Mouvements récents</dt>
                  <dd>{{ formatInt(stock.recent_movements_count) }}</dd>
                </div>
              </dl>
            </article>
          }

          @if (cashData(); as cash) {
            <article class="dash-card">
              <div class="dash-card__header">
                <h3 class="dash-card__title">Caisse</h3>
                <span class="dash-card__tag">Trésorerie</span>
              </div>

              <div class="metric-main">{{ formatFcfa(cash.balance) }}</div>
              <div class="metric-sub">Solde de la période</div>

              <dl class="metric-list">
                <div class="metric-row">
                  <dt>Entrées (période)</dt>
                  <dd class="val-pos">{{ formatFcfa(cash.total_in) }}</dd>
                </div>
                <div class="metric-row">
                  <dt>Sorties (période)</dt>
                  <dd class="val-neg">{{ formatFcfa(cash.total_out) }}</dd>
                </div>
                <div class="metric-row">
                  <dt>Solde global</dt>
                  <dd>{{ formatFcfa(cash.balance_all_time) }}</dd>
                </div>
              </dl>
            </article>
          }

          @if (canShowBanking() && bankingData(); as banking) {
            <article class="dash-card">
              <div class="dash-card__header">
                <h3 class="dash-card__title">Banque</h3>
                <span class="dash-card__tag dash-card__tag--navy">Direction</span>
              </div>

              <div class="metric-main">{{ formatFcfa(banking.balance_all_time) }}</div>
              <div class="metric-sub">Solde global</div>

              <dl class="metric-list">
                <div class="metric-row">
                  <dt>Dépôts (période)</dt>
                  <dd class="val-pos">{{ formatFcfa(banking.deposits_in_period) }}</dd>
                </div>
                <div class="metric-row">
                  <dt>Retraits (période)</dt>
                  <dd class="val-neg">{{ formatFcfa(banking.withdrawals_in_period) }}</dd>
                </div>
                <div class="metric-row">
                  <dt>Nombre de dépôts</dt>
                  <dd>{{ formatInt(banking.deposits_count) }}</dd>
                </div>
                <div class="metric-row">
                  <dt>Nombre de retraits</dt>
                  <dd>{{ formatInt(banking.withdrawals_count) }}</dd>
                </div>
              </dl>
            </article>
          }
        </div>
      }
    </section>
  `,
  styles: [`
    .dash-section {
      margin-bottom: 28px;
    }

    .filter-bar {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 0.9rem 1.1rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
      box-shadow: 0 6px 20px -12px rgba(10, 42, 102, 0.1);
    }

    .depot-selector {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
    }

    .depot-selector__label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--jd-navy);
    }

    .depot-selector__select {
      box-sizing: border-box;
      padding: 0.45rem 0.6rem;
      border: 1px solid var(--jd-border);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text);
      font-size: 0.85rem;
      font-family: inherit;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.5rem 0.7rem;
      border-radius: 8px;
      background: #f4f7fc;
      border: 1px solid #e3e8f0;
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy);
      white-space: nowrap;
    }

    .period-buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
    }

    .period-btn {
      border: 1px solid var(--jd-border);
      background: #f8fafd;
      color: var(--jd-text);
      border-radius: 999px;
      padding: 0.42rem 0.85rem;
      font-size: 0.84rem;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
    }

    .period-btn:hover {
      border-color: var(--jd-blue-light);
      color: var(--jd-blue);
    }

    .period-btn--active {
      background: var(--jd-blue);
      border-color: var(--jd-blue);
      color: #ffffff;
    }

    .period-btn:focus-visible,
    .btn-apply:focus-visible,
    .btn-retry:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 2px;
    }

    .custom-range {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.6rem;
    }

    .range-field {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-size: 0.83rem;
      font-weight: 600;
      color: var(--jd-muted);
    }

    .range-field input[type="date"] {
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      padding: 0.38rem 0.6rem;
      font-size: 0.84rem;
      font-family: inherit;
      color: var(--jd-text);
      background: var(--jd-card);
    }

    .btn-apply,
    .btn-retry {
      border: 0;
      border-radius: 0.5rem;
      background: var(--jd-orange);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.84rem;
      padding: 0.45rem 0.9rem;
      font-family: inherit;
      cursor: pointer;
    }

    .btn-apply:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .period-meta {
      margin: 0.65rem 0 1rem;
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .period-meta strong {
      color: var(--jd-navy);
    }

    .state-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.75rem 1.25rem;
      text-align: center;
      color: var(--jd-muted);
      font-size: 0.92rem;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
    }

    .state-card--error {
      border-color: rgba(185, 28, 28, 0.35);
      color: #991b1b;
    }

    .spinner {
      width: 26px;
      height: 26px;
      border: 3px solid #e2e8f0;
      border-top-color: var(--jd-orange);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 1rem;
    }

    .dash-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.2rem 1.25rem;
      box-shadow: 0 8px 24px -12px rgba(10, 42, 102, 0.1);
      display: flex;
      flex-direction: column;
    }

    .dash-card__header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.65rem;
    }

    .dash-card__title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy);
    }

    .dash-card__tag {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      background: rgba(11, 74, 148, 0.1);
      color: var(--jd-blue);
      white-space: nowrap;
    }

    .dash-card__tag--orange {
      background: rgba(247, 148, 29, 0.16);
      color: #b45309;
    }

    .dash-card__tag--navy {
      background: rgba(10, 42, 102, 0.12);
      color: var(--jd-navy);
    }

    .metric-main {
      font-size: 1.45rem;
      font-weight: 800;
      color: var(--jd-navy);
      line-height: 1.2;
      word-break: break-word;
    }

    .metric-sub {
      font-size: 0.8rem;
      color: var(--jd-muted);
      margin-top: 0.2rem;
      margin-bottom: 0.85rem;
    }

    .metric-list {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      border-top: 1px solid var(--jd-border);
      padding-top: 0.75rem;
    }

    .metric-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.75rem;
      font-size: 0.86rem;
    }

    .metric-row dt {
      color: var(--jd-muted);
    }

    .metric-row dd {
      margin: 0;
      font-weight: 700;
      color: var(--jd-text);
      text-align: right;
    }

    .val-pos {
      color: #15803d !important;
    }

    .val-neg,
    .val-danger {
      color: #b91c1c !important;
    }

    .val-warn {
      color: #b45309 !important;
    }

    .top-products {
      margin-top: 1rem;
      padding-top: 0.8rem;
      border-top: 1px solid var(--jd-border);
    }

    .top-products__title {
      margin: 0 0 0.6rem;
      font-size: 0.84rem;
      font-weight: 700;
      color: var(--jd-navy);
    }

    .empty-inline {
      margin: 0;
      font-size: 0.83rem;
      color: var(--jd-muted);
    }

    .bar-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
    }

    .bar-item__head {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.79rem;
      margin-bottom: 0.22rem;
    }

    .bar-item__name {
      font-weight: 600;
      color: var(--jd-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .bar-item__ref {
      color: var(--jd-muted);
      font-weight: 400;
    }

    .bar-item__val {
      color: var(--jd-navy);
      font-weight: 700;
      white-space: nowrap;
    }

    .bar-track {
      height: 6px;
      border-radius: 999px;
      background: #eef2f7;
      overflow: hidden;
    }

    .bar-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--jd-blue), var(--jd-orange));
    }

    @media (max-width: 1199px) and (min-width: 768px) {
      .kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 767px) {
      .kpi-grid {
        grid-template-columns: minmax(0, 1fr);
      }

      .dash-card {
        padding: 1rem;
      }
    }
  `],
})
export class DashboardSummaryComponent implements OnInit {
  private readonly dashboardApi = inject(DashboardApiService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly periodOptions = PERIOD_OPTIONS;
  
  protected readonly selectedPeriod = signal<DashboardPeriodCode>('today');
  
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);

  protected readonly summary = signal<DashboardSummaryResponse | null>(null);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly activePeriodInfo = computed(() => this.summary()?.period ?? null);
  protected readonly salesData = computed(() => this.summary()?.modules?.sales ?? null);
  protected readonly customersData = computed(() => this.summary()?.modules?.customers ?? null);
  protected readonly stockData = computed(() => this.summary()?.modules?.stock ?? null);
  protected readonly cashData = computed(() => this.summary()?.modules?.cash ?? null);
  protected readonly bankingData = computed(() => this.summary()?.modules?.banking ?? null);

  protected readonly canShowBanking = computed<boolean>(() => {
    const u = this.auth.user();
    if (!u || u.role === 'EMPLOYEE') {
      return false;
    }
    return u.role === 'ADMIN' || u.role === 'SUPER_ADMIN';
  });

  protected readonly hasAnyVisibleModule = computed<boolean>(() => {
    return Boolean(
      this.salesData() ||
        this.customersData() ||
        this.stockData() ||
        this.cashData() ||
        (this.canShowBanking() && this.bankingData()),
    );
  });

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.route.queryParamMap.subscribe((qp) => {
      const p = (qp.get('period') ?? 'today') as DashboardPeriodCode;
      this.selectedPeriod.set(p);

      this.dateFrom.set(qp.get('date_from') ?? '');
      this.dateTo.set(qp.get('date_to') ?? '');

      const rawDepot = qp.get('depot');
      const parsed = rawDepot ? Number.parseInt(rawDepot, 10) : NaN;
      this.depotId.set(Number.isFinite(parsed) && parsed > 0 ? parsed : null);

      this.fetchSummary();
    });
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { depot: valid },
      queryParamsHandling: 'merge',
    });
  }

  protected selectPeriod(code: DashboardPeriodCode): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        period: code === 'today' ? null : code,
        date_from: code === 'custom' ? (this.dateFrom() || null) : null,
        date_to: code === 'custom' ? (this.dateTo() || null) : null,
      },
      queryParamsHandling: 'merge',
    });
  }

  protected onDateFromInput(event: Event): void {
    this.dateFrom.set((event.target as HTMLInputElement).value);
  }

  protected onDateToInput(event: Event): void {
    this.dateTo.set((event.target as HTMLInputElement).value);
  }

  protected applyCustomRange(event: Event): void {
    event.preventDefault();
    if (!this.dateFrom() || !this.dateTo()) {
      this.errorMessage.set('Veuillez sélectionner une date de début et une date de fin.');
      return;
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        period: 'custom',
        date_from: this.dateFrom(),
        date_to: this.dateTo(),
      },
      queryParamsHandling: 'merge',
    });
  }

  protected reload(): void {
    this.fetchSummary();
  }

  protected topProductBarWidth(item: DashboardTopProduct): number {
    const list = this.salesData()?.top_products ?? [];
    const maxQty = Math.max(
      ...list.map((p) => {
        const n = Number(p.quantity);
        return Number.isFinite(n) && n > 0 ? n : 0;
      }),
      0,
    );
    const current = Number(item.quantity);
    if (maxQty <= 0 || !Number.isFinite(current) || current <= 0) {
      return 0;
    }
    return Math.min(100, Math.max(8, Math.round((current / maxQty) * 100)));
  }

  protected formatFcfa(value: string | number | null | undefined): string {
    const num = Number(value ?? 0);
    const safe = Number.isFinite(num) ? num : 0;
    const formatted = new Intl.NumberFormat('fr-FR', {
      maximumFractionDigits: 0,
    })
      .format(safe)
      .replace(/\u202f|\u00a0/g, ' ');
    return `${formatted} FCFA`;
  }

  protected formatInt(value: number | string | null | undefined): string {
    const num = Number(value ?? 0);
    const safe = Number.isFinite(num) ? num : 0;
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
      .format(safe)
      .replace(/\u202f|\u00a0/g, ' ');
  }

  protected formatQty(value: number | string | null | undefined): string {
    const num = Number(value ?? 0);
    const safe = Number.isFinite(num) ? num : 0;
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
      .format(safe)
      .replace(/\u202f|\u00a0/g, ' ');
  }

  private fetchSummary(): void {
    this.loading.set(true);
    this.errorMessage.set(null);

    const period = this.selectedPeriod();
    const depotForApi =
      this.showDepotSelector() && this.depotId() !== null ? this.depotId() : null;
    this.dashboardApi
      .getSummary({
        period,
        date_from: period === 'custom' ? this.dateFrom() : undefined,
        date_to: period === 'custom' ? this.dateTo() : undefined,
        depot: depotForApi,
      })
      .subscribe({
        next: (res) => {
          this.summary.set(res);
          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.summary.set(null);
          this.errorMessage.set(
            ((err as { detail?: string; message?: string } | null)?.detail ||
            (err as { detail?: string; message?: string } | null)?.message ||
            'Impossible de charger les indicateurs du tableau de bord.'),
          );
          this.loading.set(false);
        },
      });
  }
}


