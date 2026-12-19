import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  DashboardCustomerStatus,
  DashboardResponse,
  DashboardTopProduct,
  OrdersApiService,
  isDepotMissing,
} from '../../core/orders/orders.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { PageHeaderComponent } from '../../shared/page-header';

type PeriodPreset = 'today' | 'last7' | 'last30' | 'custom';

function getTodayStr(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  const localDate = new Date(now.getTime() - offset * 60 * 1000);
  return localDate.toISOString().split('T')[0];
}

function computePeriod(preset: PeriodPreset): { from: string; to: string } {
  const todayStr = getTodayStr();
  const today = new Date(todayStr);

  if (preset === 'today') return { from: todayStr, to: todayStr };

  if (preset === 'last7') {
    const d = new Date(today);
    d.setDate(today.getDate() - 6);
    return { from: d.toISOString().split('T')[0], to: todayStr };
  }

  if (preset === 'last30') {
    const d = new Date(today);
    d.setDate(today.getDate() - 29);
    return { from: d.toISOString().split('T')[0], to: todayStr };
  }

  return { from: todayStr, to: todayStr };
}

function formatAmount(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || String(raw).trim() === '') return '0';
  const normalized = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) return String(raw);
  const negative = normalized.startsWith('-');
  const unsigned = normalized.replace(/^[+-]/, '');
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.');
  const digits = intPartRaw.replace(/^0+(?=\d)/, '') || '0';
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fracClean = fracPartRaw.replace(/0+$/, '');
  const prefix = negative ? '-' : '';
  return fracClean ? `${prefix}${grouped},${fracClean}` : `${prefix}${grouped}`;
}

function statusLabel(s: string): string {
  return s === 'DEBTOR' ? 'Débiteur' : 'À jour';
}

function statusBadge(s: string): string {
  return s === 'DEBTOR' ? 'badge--debtor' : 'badge--clear';
}

@Component({
  selector: 'app-orders-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="orders-dash-page">
      <app-page-header
        title="Commandes — Tableau de bord"
        subtitle="Vue d'ensemble des commandes, paiements et dettes clients."
      >
        <div actions class="header-actions">
          @if (showDepotSelector()) {
            <div class="depot-slot">
              <label for="orders-dash-depot" class="depot-label">Dépôt</label>
              <select
                id="orders-dash-depot"
                class="depot-select"
                [value]="depotId() ?? ''"
                (change)="onDepotChange($event)"
              >
                <option value="">— Sélectionner —</option>
                @for (d of depots(); track d.id) {
                  <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
                }
              </select>
            </div>
          } @else if (!showDepotSelector() && auth.user()?.depot; as empDepot) {
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          }

          @if (canCreate() && !needsDepot()) {
            <a
              [routerLink]="['/commandes/nouvelle']"
              [queryParams]="{ depot: depotId() ?? null }"
              class="btn-primary-orange"
            >
              + Nouvelle commande
            </a>
          }
        </div>
      </app-page-header>

      @if (needsDepot()) {
        <div class="state-card" role="status">
          <p class="state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="state-desc">Utilisez le sélecteur « Dépôt » ci-dessus.</p>
        </div>
      } @else {
        <section class="filters-card" aria-label="Filtre de période">
          <div class="filters-grid">
            <div class="field">
              <label class="label" for="dash-period">Période</label>
              <select
                id="dash-period"
                class="select"
                [value]="periodPreset()"
                (change)="onPeriodChange($event)"
              >
                <option value="today">Aujourd'hui</option>
                <option value="last7">7 derniers jours</option>
                <option value="last30">30 derniers jours</option>
                <option value="custom">Personnalisé</option>
              </select>
            </div>

            @if (periodPreset() === 'custom') {
              <div class="field">
                <label class="label" for="dash-from">Date début</label>
                <input
                  id="dash-from"
                  type="date"
                  class="input"
                  [value]="customDateFrom()"
                  (change)="onCustomDateChange('from', $event)"
                />
              </div>

              <div class="field">
                <label class="label" for="dash-to">Date fin</label>
                <input
                  id="dash-to"
                  type="date"
                  class="input"
                  [value]="customDateTo()"
                  (change)="onCustomDateChange('to', $event)"
                />
              </div>
            }
          </div>
        </section>

        @if (loading()) {
          <div class="state-card" role="status" aria-live="polite">
            <div class="spinner" aria-hidden="true"></div>
            <p class="state-title">Chargement du tableau de bord…</p>
          </div>
        } @else if (errorMsg(); as err) {
          <div class="state-card state-card--error" role="alert">
            <p class="state-title">Impossible de charger le tableau de bord</p>
            <p class="state-desc">{{ err }}</p>
            <button type="button" class="btn-secondary" (click)="reload()">Réessayer</button>
          </div>
        } @else if (dashboard(); as dash) {
          @if (dash.period.date_from || dash.period.date_to) {
            <p class="period-meta">
              Période : <strong>{{ dash.period.date_from || '—' }}</strong> → <strong>{{ dash.period.date_to || '—' }}</strong>
            </p>
          }

          <div class="kpi-grid">
            <article class="kpi-card">
              <span class="kpi-label">Nombre de commandes</span>
              <strong class="kpi-value">{{ dash.orders_count }}</strong>
            </article>

            <article class="kpi-card kpi-card--green">
              <span class="kpi-label">Commandes complétées</span>
              <strong class="kpi-value">{{ dash.orders_paid_count }}</strong>
              <span class="kpi-sub">{{ formatAmount(dash.orders_paid_total) }} FCFA</span>
            </article>

            <article class="kpi-card kpi-card--orange">
              <span class="kpi-label">Dettes</span>
              <strong class="kpi-value">{{ dash.orders_debt_count }}</strong>
              <span class="kpi-sub">{{ formatAmount(dash.orders_debt_total) }} FCFA</span>
            </article>

            <article class="kpi-card kpi-card--red">
              <span class="kpi-label">Reste à recouvrer</span>
              <strong class="kpi-value">{{ formatAmount(dash.orders_debt_remaining) }} FCFA</strong>
            </article>

            <article class="kpi-card">
              <span class="kpi-label">Nombre de clients</span>
              <strong class="kpi-value">{{ dash.customers_count }}</strong>
            </article>

            <article class="kpi-card kpi-card--orange">
              <span class="kpi-label">Clients endettés</span>
              <strong class="kpi-value">{{ dash.customers_with_debt_count }}</strong>
            </article>
          </div>

          <section class="panel-card" aria-labelledby="top-products-title">
            <h2 id="top-products-title" class="panel-title">Top produits</h2>
            @if (!dash.top_products || dash.top_products.length === 0) {
              <p class="muted-text">Aucun produit vendu sur cette période.</p>
            } @else {
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Produit</th>
                      <th>Référence</th>
                      <th class="col-num">Quantité</th>
                      <th class="col-num">Montant total</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (p of dash.top_products; track productTrackKey(p)) {
                      <tr>
                        <td class="cell-name">{{ productName(p) }}</td>
                        <td class="cell-mono">{{ productReference(p) }}</td>
                        <td class="col-num">{{ productQuantity(p) }}</td>
                        <td class="col-num cell-strong">{{ formatAmount(productAmount(p)) }} FCFA</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </section>

          <section class="panel-card" aria-labelledby="customers-status-title">
            <h2 id="customers-status-title" class="panel-title">État des clients</h2>
            @if (!dash.customers_status || dash.customers_status.length === 0) {
              <p class="muted-text">Aucun client sur cette période.</p>
            } @else {
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th class="col-num">Total dû</th>
                      <th class="col-num">Total payé</th>
                      <th class="col-num">Solde</th>
                      <th>Statut</th>
                      <th class="col-actions"></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (c of dash.customers_status; track c.id) {
                      <tr>
                        <td class="cell-name">{{ c.name }}</td>
                        <td class="col-num">{{ formatAmount(c.total_due) }} FCFA</td>
                        <td class="col-num">{{ formatAmount(c.total_paid) }} FCFA</td>
                        <td class="col-num" [class.cell-due]="isPositive(c.balance)">
                          {{ formatAmount(c.balance) }} FCFA
                        </td>
                        <td>
                          <span class="badge" [class]="customerBadge(c.status)">
                            {{ customerLabel(c.status) }}
                          </span>
                        </td>
                        <td class="col-actions">
                          <a
                            [routerLink]="['/clients', c.id]"
                            [queryParams]="{ depot: depotId() ?? null }"
                            class="btn-link"
                          >
                            Fiche
                          </a>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </section>
        }
      }
    </section>
  `,
  styles: [`
    .orders-dash-page { display: flex; flex-direction: column; gap: 1.25rem; }
    .header-actions { display: flex; align-items: flex-end; gap: 0.6rem; flex-wrap: wrap; }

    .depot-slot { display: flex; flex-direction: column; gap: 0.25rem; min-width: 14rem; }
    .depot-label { font-size: 0.75rem; font-weight: 600; color: var(--jd-muted, #5b6b82); }
    .depot-select {
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      padding: 0.45rem 0.7rem;
      font-size: 0.86rem;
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

    .btn-primary-orange {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.56rem 1rem;
      border-radius: 8px;
      border: 1px solid var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
      font-weight: 600;
      font-size: 0.88rem;
      text-decoration: none;
      cursor: pointer;
    }
    .btn-primary-orange:hover { filter: brightness(0.95); }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.54rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.86rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.82rem;
      text-decoration: none;
    }
    .btn-link:hover { text-decoration: underline; }

    .filters-card, .panel-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1rem 1.15rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .filters-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.85rem; }
    @media (max-width: 720px) { .filters-grid { grid-template-columns: 1fr; } }

    .field { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
    .label { font-size: 0.8rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }

    .input, .select {
      width: 100%;
      box-sizing: border-box;
      padding: 0.5rem 0.7rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.86rem;
      font-family: inherit;
    }

    .period-meta {
      margin: 0;
      font-size: 0.85rem;
      color: #64748b;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.9rem;
    }
    @media (max-width: 1100px) { .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 600px) { .kpi-grid { grid-template-columns: 1fr; } }

    .kpi-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-top: 3px solid var(--jd-navy, #0a2a66);
      border-radius: 10px;
      padding: 1rem 1.15rem;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .kpi-card--green { border-top-color: #16a34a; }
    .kpi-card--orange { border-top-color: #ea580c; }
    .kpi-card--red { border-top-color: #b91c1c; }

    .kpi-label {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #475569;
    }
    .kpi-value {
      font-size: 1.65rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
      line-height: 1.15;
      word-break: break-word;
    }
    .kpi-sub {
      font-size: 0.8rem;
      color: #64748b;
    }

    .panel-card { display: flex; flex-direction: column; gap: 0.85rem; }
    .panel-title { margin: 0; font-size: 1rem; font-weight: 700; color: var(--jd-navy, #0a2a66); }

    .table-wrap { overflow-x: auto; }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.86rem;
    }
    .data-table th {
      padding: 0.7rem 0.75rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.76rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }
    .data-table td {
      padding: 0.72rem 0.75rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: middle;
    }

    .cell-name { font-weight: 700; color: #0f172a; }
    .cell-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.8rem; }
    .cell-strong { font-weight: 700; color: var(--jd-navy, #0a2a66); }
    .cell-due { color: #b91c1c; font-weight: 700; }
    .col-num { text-align: right; }
    .col-actions { text-align: right; }

    .badge {
      display: inline-block;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
      white-space: nowrap;
    }
    .badge--debtor { background: #fee2e2; color: #991b1b; }
    .badge--clear { background: #dcfce7; color: #166534; }

    .muted-text { margin: 0; font-size: 0.86rem; color: #64748b; }

    .state-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 2rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
    }
    .state-card--error { border-color: #fecaca; background: #fffafa; }
    .state-title { margin: 0; font-weight: 700; font-size: 1rem; color: var(--jd-navy, #0a2a66); }
    .state-desc { margin: 0; max-width: 480px; font-size: 0.88rem; color: #64748b; }

    .spinner {
      width: 24px;
      height: 24px;
      border: 3px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  `],
})
export class OrdersDashboardComponent implements OnInit, OnDestroy {
  private readonly ordersApi = inject(OrdersApiService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();

  protected readonly formatAmount = formatAmount;
  protected readonly customerLabel = statusLabel;
  protected readonly customerBadge = statusBadge;

  protected readonly canCreate = computed(() => this.auth.hasPermission('orders.create'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly periodPreset = signal<PeriodPreset>('today');
  protected readonly customDateFrom = signal<string>('');
  protected readonly customDateTo = signal<string>('');

  protected readonly dashboard = signal<DashboardResponse | null>(null);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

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

      const rawPreset = (params.get('preset') ?? 'today') as PeriodPreset;
      this.periodPreset.set(rawPreset === 'last7' || rawPreset === 'last30' || rawPreset === 'custom' ? rawPreset : 'today');

      if (rawPreset === 'custom') {
        this.customDateFrom.set(params.get('date_from') ?? '');
        this.customDateTo.set(params.get('date_to') ?? '');
      }

      if (this.needsDepot()) {
        this.dashboard.set(null);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.loadDashboard();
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
      queryParams: { depot: valid },
      queryParamsHandling: 'merge',
    });
  }

  protected onPeriodChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as PeriodPreset;
    this.periodPreset.set(val);
    if (val === 'custom') {
      // on garde les dates en cours
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: {
          preset: 'custom',
          date_from: this.customDateFrom() || null,
          date_to: this.customDateTo() || null,
        },
        queryParamsHandling: 'merge',
      });
    } else {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { preset: val === 'today' ? null : val, date_from: null, date_to: null },
        queryParamsHandling: 'merge',
      });
    }
  }

  protected onCustomDateChange(bound: 'from' | 'to', event: Event): void {
    const val = (event.target as HTMLInputElement).value || '';
    if (bound === 'from') this.customDateFrom.set(val);
    else this.customDateTo.set(val);

    if (this.periodPreset() !== 'custom') return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        preset: 'custom',
        date_from: this.customDateFrom() || null,
        date_to: this.customDateTo() || null,
      },
      queryParamsHandling: 'merge',
    });
  }

  protected reload(): void {
    this.loadDashboard();
  }

  protected productTrackKey(p: DashboardTopProduct): string {
    return String(p.id ?? p.product_id ?? p.reference ?? p.name ?? Math.random());
  }

  protected productName(p: DashboardTopProduct): string {
    return String(p['name'] ?? p['product_name'] ?? '—');
  }

  protected productReference(p: DashboardTopProduct): string {
    return String(p['reference'] ?? '—');
  }

  protected productQuantity(p: DashboardTopProduct): number | string {
    return (p['total_quantity'] ?? p['total_sold'] ?? p['quantity'] ?? '—') as number | string;
  }

  protected productAmount(p: DashboardTopProduct): number | string {
    return (p['total_amount'] ?? p['total_revenue'] ?? p['total'] ?? '0') as number | string;
  }

  protected isPositive(v: string | number | null | undefined): boolean {
    const n = Number(v);
    return Number.isFinite(n) && n > 0;
  }

  private loadDashboard(): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);

    let from = '';
    let to = '';
    if (this.periodPreset() === 'custom') {
      from = this.customDateFrom();
      to = this.customDateTo();
    } else {
      const { from: f, to: t } = computePeriod(this.periodPreset());
      from = f;
      to = t;
    }

    this.ordersApi
      .getDashboard(
        { date_from: from || undefined, date_to: to || undefined },
        this.depotId(),
      )
      .subscribe({
        next: (res) => {
          this.dashboard.set(res);
          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.dashboard.set(null);
          this.loading.set(false);
          this.errorMsg.set(
            isDepotMissing(err)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err?.message || 'Erreur lors du chargement du tableau de bord.',
          );
        },
      });
  }
}