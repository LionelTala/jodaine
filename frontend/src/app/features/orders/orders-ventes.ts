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
import { Subject, Subscription, takeUntil } from 'rxjs';
import { debounceTime } from 'rxjs/operators';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  OrderItem,
  OrdersApiService,
  isDepotMissing,
} from '../../core/orders/orders.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { PageHeaderComponent } from '../../shared/page-header';

type Period = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'all' | 'custom';

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

function formatDecimalAmount(raw: string | number | null | undefined): string {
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

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function todayIso(): string {
  return formatIsoDate(new Date());
}

function subtractDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() - n);
  return d;
}

@Component({
  selector: 'app-orders-ventes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="orders-ventes-page">
      <app-page-header
        title="Ventes"
        subtitle="Commandes intégralement payées."
      >
        <div actions class="header-actions">
          @if (showDepotSelector()) {
            <div class="depot-slot">
              <label for="ventes-depot" class="depot-label">Dépôt</label>
              <select
                id="ventes-depot"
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
        <section class="filters-card">
          <div class="filters-grid">
            <div class="field field--grow">
              <label class="label" for="ventes-search">Recherche</label>
              <input
                id="ventes-search"
                type="search"
                class="input"
                placeholder="Référence (CMD-...), nom du client..."
                [value]="search()"
                (input)="onSearchInput($event)"
              />
            </div>
            <div class="field">
              <label class="label" for="ventes-period">Période</label>
              <select
                id="ventes-period"
                class="input"
                (change)="onPeriodChange($event)"
              >
                <option value="today" [selected]="period() === 'today'">Aujourd'hui</option>
                <option value="yesterday" [selected]="period() === 'yesterday'">Hier</option>
                <option value="7d" [selected]="period() === '7d'">7 derniers jours</option>
                <option value="30d" [selected]="period() === '30d'">30 derniers jours</option>
                <option value="month" [selected]="period() === 'month'">Ce mois</option>
                <option value="all" [selected]="period() === 'all'">Tout (sans filtre)</option>
                <option value="custom" [selected]="period() === 'custom'">Personnalisé</option>
              </select>
            </div>
            <div class="field">
              <label class="label" for="ventes-from">Date début</label>
              <input
                id="ventes-from"
                type="date"
                class="input"
                [value]="dateFrom()"
                (change)="onDateChange('from', $event)"
              />
            </div>
            <div class="field">
              <label class="label" for="ventes-to">Date fin</label>
              <input
                id="ventes-to"
                type="date"
                class="input"
                [value]="dateTo()"
                (change)="onDateChange('to', $event)"
              />
            </div>
            <div class="field field--actions">
              <button
                type="button"
                class="btn-secondary"
                [disabled]="loading()"
                (click)="resetFilters()"
              >
                Réinitialiser
              </button>
            </div>
          </div>
        </section>

        @if (loading()) {
          <div class="state-card" role="status" aria-live="polite">
            <div class="spinner" aria-hidden="true"></div>
            <p class="state-title">Chargement des ventes…</p>
          </div>
        } @else if (errorMsg(); as err) {
          <div class="state-card state-card--error" role="alert">
            <p class="state-title">Impossible de charger les ventes</p>
            <p class="state-desc">{{ err }}</p>
            <button type="button" class="btn-secondary" (click)="reload()">Réessayer</button>
          </div>
        } @else if (orders().length === 0) {
          <div class="state-card">
            <p class="state-title">Aucune vente trouvée</p>
            <p class="state-desc">
              Aucune commande intégralement payée ne correspond aux critères.
            </p>
          </div>
        } @else {
          <div class="table-card">
            <div class="table-wrap">
              <table class="orders-table">
                <thead>
                  <tr>
                    <th>Référence</th>
                    <th>Date</th>
                    <th>Client</th>
                    <th>Employé</th>
                    <th>Statut paiement</th>
                    <th class="col-num">Total</th>
                    <th class="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (ord of orders(); track ord.id) {
                    <tr>
                      <td class="cell-ref">{{ ord.reference }}</td>
                      <td class="cell-nowrap">{{ formatDate(ord.created_at) }}</td>
                      <td>
                        <a
                          [routerLink]="['/clients', ord.customer.id]"
                          [queryParams]="{ depot: depotId() ?? null }"
                          class="customer-link"
                        >
                          {{ ord.customer.name }}
                        </a>
                      </td>
                      <td>{{ ord.created_by?.username || '—' }}</td>
                      <td class="cell-nowrap">
                        <span class="badge badge--paid">PAYÉ</span>
                      </td>
                      <td class="col-num cell-nowrap cell-bold">
                        {{ formatAmount(ord.total_paid) }} FCFA
                      </td>
                      <td class="col-actions cell-nowrap">
                        <a
                          [routerLink]="['/commandes', ord.id]"
                          [queryParams]="{ depot: depotId() ?? null }"
                          class="btn-link"
                        >
                          Voir
                        </a>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <div class="pagination-bar">
              <span class="pagination-info">
                {{ totalCount() }} vente(s) · Page {{ page() }} sur {{ totalPages() }}
              </span>
              <div class="pagination-btns">
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  [disabled]="page() <= 1 || loading()"
                  (click)="goToPage(page() - 1)"
                >
                  Précédent
                </button>
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  [disabled]="page() >= totalPages() || loading()"
                  (click)="goToPage(page() + 1)"
                >
                  Suivant
                </button>
              </div>
            </div>
          </div>
        }
      }
    </section>
  `,
  styles: [`
    .orders-ventes-page { display: flex; flex-direction: column; gap: 1.2rem; }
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
    .btn-secondary:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-sm { padding: 0.4rem 0.75rem; font-size: 0.8rem; }

    .btn-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.82rem;
      text-decoration: none;
    }
    .btn-link:hover { text-decoration: underline; }

    .filters-card, .table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }
    .filters-card { padding: 1rem 1.2rem; }
    .table-card { overflow: hidden; }

    .filters-grid {
      display: grid;
      grid-template-columns: minmax(200px, 2fr) minmax(140px, 1fr) repeat(2, minmax(140px, 1fr)) auto;
      gap: 0.75rem 0.9rem;
      align-items: end;
    }
    @media (max-width: 1100px) { .filters-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 560px) { .filters-grid { grid-template-columns: 1fr; } }

    .field { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
    .label { font-size: 0.78rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }
    .input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.48rem 0.65rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.85rem;
    }

    .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }

    .orders-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.86rem;
    }
    .orders-table th {
      padding: 0.72rem 0.8rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }
    .orders-table td {
      padding: 0.72rem 0.8rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: middle;
    }

    .cell-ref { font-weight: 700; color: var(--jd-navy, #0a2a66); white-space: nowrap; }
    .cell-nowrap { white-space: nowrap; }
    .cell-bold { font-weight: 700; }
    .col-num { text-align: right; }
    .col-actions { text-align: right; }

    .customer-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      text-decoration: none;
    }
    .customer-link:hover { text-decoration: underline; }

    .badge {
      display: inline-block;
      padding: 0.16rem 0.48rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
    }
    .badge--paid { background: #dcfce7; color: #166534; }

    .pagination-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.75rem 1rem;
      background: #f8fafc;
      flex-wrap: wrap;
      font-size: 0.84rem;
      color: #475569;
    }
    .pagination-btns { display: flex; gap: 0.5rem; }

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
export class OrdersVentesComponent implements OnInit, OnDestroy {
  private readonly ordersApi = inject(OrdersApiService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();
  private readonly searchInput$ = new Subject<string>();
  private readonly subscriptions = new Subscription();

  protected readonly formatDate = formatDateTime;
  protected readonly formatAmount = formatDecimalAmount;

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

  protected readonly orders = signal<OrderItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly page = signal<number>(1);
  protected readonly pageSize = 20;
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly search = signal<string>('');
  // Par défaut : aujourd'hui → aujourd'hui (format YYYY-MM-DD)
  protected readonly dateFrom = signal<string>(todayIso());
  protected readonly dateTo = signal<string>(todayIso());
  protected readonly period = signal<Period>('today');

  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize)),
  );

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.subscriptions.add(
      this.searchInput$.pipe(debounceTime(300)).subscribe((v) => {
        this.search.set(v);
        this.fetch(1);
      }),
    );

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);

      if (this.needsDepot()) {
        this.orders.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.fetch(1);
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.subscriptions.unsubscribe();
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

  protected onSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.searchInput$.next(target.value);
  }

  protected onDateChange(bound: 'from' | 'to', event: Event): void {
    const target = event.target as HTMLInputElement;
    if (bound === 'from') this.dateFrom.set(target.value);
    else this.dateTo.set(target.value);
    // L'utilisateur saisit manuellement → période "Personnalisé"
    this.period.set('custom');
    this.fetch(1);
  }

  protected onPeriodChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as Period;
    this.period.set(val);

    const today = new Date();

    switch (val) {
      case 'today': {
        const t = formatIsoDate(today);
        this.dateFrom.set(t);
        this.dateTo.set(t);
        break;
      }
      case 'yesterday': {
        const y = formatIsoDate(subtractDays(today, 1));
        this.dateFrom.set(y);
        this.dateTo.set(y);
        break;
      }
      case '7d': {
        this.dateFrom.set(formatIsoDate(subtractDays(today, 6)));
        this.dateTo.set(formatIsoDate(today));
        break;
      }
      case '30d': {
        this.dateFrom.set(formatIsoDate(subtractDays(today, 29)));
        this.dateTo.set(formatIsoDate(today));
        break;
      }
      case 'month': {
        const first = new Date(today.getFullYear(), today.getMonth(), 1);
        this.dateFrom.set(formatIsoDate(first));
        this.dateTo.set(formatIsoDate(today));
        break;
      }
      case 'all': {
        this.dateFrom.set('');
        this.dateTo.set('');
        break;
      }
      case 'custom': {
        // On garde les dates actuelles ; l'utilisateur les modifiera
        // via les champs Date début / Date fin.
        return;
      }
    }
    this.fetch(1);
  }

  protected resetFilters(): void {
    this.search.set('');
    this.period.set('all');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.fetch(1);
  }

  protected reload(): void {
    this.fetch(this.page());
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.fetch(nextPage);
  }

  private fetch(targetPage: number): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);
    this.page.set(targetPage);

    this.ordersApi
      .listPaid(
        {
          search: this.search().trim(),
          date_from: this.dateFrom(),
          date_to: this.dateTo(),
          page: targetPage,
          page_size: this.pageSize,
        },
        this.depotId(),
      )
      .subscribe({
        next: (res) => {
          this.orders.set(res.results ?? []);
          this.totalCount.set(res.count ?? (res.results?.length ?? 0));
          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.loading.set(false);
          this.errorMsg.set(
            isDepotMissing(err)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err?.message || 'Erreur lors du chargement des ventes.',
          );
        },
      });
  }
}