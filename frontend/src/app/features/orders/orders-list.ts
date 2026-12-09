import { 
  ChangeDetectionStrategy, 
  Component, 
  OnDestroy, 
  OnInit, 
  computed, 
  inject, 
  signal 
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';

import { AuthService } from '../../core/auth/auth.service';
import { CustomerItem, CustomersApiService } from '../../core/customers/customers.api';
import {
  ApiError,
  OrderItem,
  OrderListParams,
  OrderOrdering,
  OrdersApiService,
} from '../../core/orders/orders.api';
import { PageHeaderComponent } from '../../shared/page-header';

// --- NOUVEAU : GESTION DES DATES ---
export type DatePreset = 
  | 'today' 
  | 'yesterday' 
  | 'this_week' 
  | 'this_month' 
  | 'last_month' 
  | 'this_year' 
  | 'all' 
  | 'custom';

function getTodayStr(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  const localDate = new Date(now.getTime() - offset * 60 * 1000);
  return localDate.toISOString().split('T')[0];
}

function computeDateRange(preset: DatePreset): { from: string; to: string } {
  const todayStr = getTodayStr();
  const today = new Date(todayStr);

  if (preset === 'all') return { from: '', to: '' };
  if (preset === 'today') return { from: todayStr, to: todayStr };

  if (preset === 'yesterday') {
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const str = yesterday.toISOString().split('T')[0];
    return { from: str, to: str };
  }

  if (preset === 'this_week') {
    const day = today.getDay();
    const diff = today.getDate() - day + (day === 0 ? -6 : 1); 
    const monday = new Date(today.setDate(diff));
    return { from: monday.toISOString().split('T')[0], to: todayStr };
  }

  if (preset === 'this_month') {
    const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
    return { from: firstDay.toISOString().split('T')[0], to: todayStr };
  }

  if (preset === 'last_month') {
    const firstDay = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const lastDay = new Date(today.getFullYear(), today.getMonth(), 0);
    return { 
      from: firstDay.toISOString().split('T')[0], 
      to: lastDay.toISOString().split('T')[0] 
    };
  }

  if (preset === 'this_year') {
    const firstDay = new Date(today.getFullYear(), 0, 1);
    return { from: firstDay.toISOString().split('T')[0], to: todayStr };
  }

  return { from: todayStr, to: todayStr };
}
// --- FIN NOUVEAU ---

const ALLOWED_ORDERINGS = new Set<OrderOrdering>([
  '-created_at',
  'created_at',
  '-total_paid',
  'total_paid',
  '-reference',
  'reference',
]);

function formatOrderDate(iso: string | null | undefined): string {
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
  const str = String(raw).trim();
  const [intPartRaw, fracPartRaw] = str.split('.');
  const sign = intPartRaw.startsWith('-') ? '-' : '';
  const digits = intPartRaw.replace(/[^0-9]/g, '') || '0';
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const cleanFrac = fracPartRaw ? fracPartRaw.replace(/[^0-9]/g, '').replace(/0+$/, '') : '';
  return cleanFrac ? `${sign}${grouped},${cleanFrac}` : `${sign}${grouped}`;
}

interface OrdersFilters {
  searchTerm: string;
  selectedCustomerId: number | null;
  dateFrom: string;
  dateTo: string;
  ordering: OrderOrdering;
}

const INITIAL_FILTERS: OrdersFilters = {
  searchTerm: '',
  selectedCustomerId: null,
  dateFrom: '',
  dateTo: '',
  ordering: '-created_at',
};

@Component({
  selector: 'app-orders-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="orders-page">
      <app-page-header
        title="Commandes et ventes"
        subtitle="Consultez les commandes validées et encaissées de Jodaine Africa."
      >
        @if (canCreateOrder()) {
          <a actions routerLink="/commandes/nouvelle" class="btn-primary-orange">
            Nouvelle commande
          </a>
        }
      </app-page-header>

      <div class="filters-card">
        <div class="filters-grid">
          <div class="field field--grow">
            <label class="label" for="order-search">Recherche</label>
            <input
              id="order-search"
              type="search"
              class="input"
              placeholder="Référence (CMD-...), nom ou téléphone du client..."
              [value]="filters().searchTerm"
              (input)="onSearchInput($event)"
            />
          </div>

          <div class="field">
            <label class="label" for="order-customer">Client</label>
            <select
              id="order-customer"
              class="select"
              [value]="filters().selectedCustomerId ?? ''"
              (change)="onCustomerChange($event)"
            >
              <option value="">Tous les clients</option>
              @for (cust of customersOptions(); track cust.id) {
                <option [value]="cust.id">{{ cust.name }}</option>
              }
            </select>
          </div>

          <!-- NOUVEAU : SÉLECTEUR DE PÉRIODE -->
          <div class="field">
            <label class="label" for="order-preset">Période</label>
            <select
              id="order-preset"
              class="select"
              [value]="datePreset()"
              (change)="onPresetChange($event)"
            >
              <option value="today">Aujourd'hui</option>
              <option value="yesterday">Hier</option>
              <option value="this_week">Cette semaine</option>
              <option value="this_month">Ce mois</option>
              <option value="last_month">Mois précédent</option>
              <option value="this_year">Cette année</option>
              <option value="all">Toutes les périodes</option>
              <option value="custom">Personnalisé</option>
            </select>
          </div>

          <!-- DATES PERSONNALISÉES -->
          @if (datePreset() === 'custom') {
            <div class="field">
              <label class="label" for="order-date-from">Date de début</label>
              <input
                id="order-date-from"
                type="date"
                class="input"
                [value]="filters().dateFrom"
                (change)="onDateFromChange($event)"
              />
            </div>

            <div class="field">
              <label class="label" for="order-date-to">Date de fin</label>
              <input
                id="order-date-to"
                type="date"
                class="input"
                [value]="filters().dateTo"
                (change)="onDateToChange($event)"
              />
            </div>
          }

          <div class="field">
            <label class="label" for="order-ordering">Tri</label>
            <select
              id="order-ordering"
              class="select"
              [value]="filters().ordering"
              (change)="onOrderingChange($event)"
            >
              <option value="-created_at">Plus récentes</option>
              <option value="created_at">Plus anciennes</option>
              <option value="-total_paid">Montant décroissant</option>
              <option value="total_paid">Montant croissant</option>
              <option value="-reference">Référence (Z → A)</option>
              <option value="reference">Référence (A → Z)</option>
            </select>
          </div>
        </div>

        <div class="filters-footer">
          <span class="results-count">
            {{ totalCount() }} {{ totalCount() > 1 ? 'commandes' : 'commande' }}
          </span>
          @if (hasActiveFilters()) {
            <button type="button" class="btn-link" (click)="resetFilters()">
              Réinitialiser les filtres
            </button>
          }
        </div>
      </div>

      @if (loading()) {
        <div class="state-card" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-title">Chargement des commandes…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Impossible de charger les commandes</p>
          <p class="state-desc">{{ err }}</p>
          <button type="button" class="btn-secondary" (click)="reloadCurrent()">
            Réessayer
          </button>
        </div>
      } @else if (orders().length === 0) {
        <div class="state-card">
          <p class="state-title">Aucune commande trouvée</p>
          <p class="state-desc">
            @if (hasActiveFilters()) {
              Aucune commande ne correspond aux critères de recherche ou de filtrage sélectionnés.
            } @else {
              Aucune commande n'a encore été enregistrée.
            }
          </p>
          @if (hasActiveFilters()) {
            <button type="button" class="btn-secondary" (click)="resetFilters()">
              Réinitialiser les filtres
            </button>
          } @else if (canCreateOrder()) {
            <a routerLink="/commandes/nouvelle" class="btn-primary-orange">
              Nouvelle commande
            </a>
          }
        </div>
      } @else {
        <div class="desktop-table-wrap">
          <table class="orders-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Référence</th>
                <th>Client</th>
                <th class="col-num">Produits</th>
                <th class="col-num">Réduction totale</th>
                <th class="col-num">Montant total</th>
                <th>Paiement</th>
                <th>Statut</th>
                <th class="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (order of orders(); track order.id) {
                <tr>
                  <td class="cell-nowrap">{{ formatDate(order.created_at) }}</td>
                  <td class="cell-ref">
                    <a [routerLink]="['/commandes', order.id]" class="order-link">
                      {{ order.reference }}
                    </a>
                  </td>
                  <td>
                    <a [routerLink]="['/clients', order.customer.id]" class="customer-link">
                      {{ order.customer.name }}
                    </a>
                  </td>
                  <td class="col-num">{{ productsCount(order) }}</td>
                  <td class="col-num cell-nowrap">
                    {{ formatAmount(order.total_discount) }} FCFA
                  </td>
                  <td class="col-num cell-nowrap cell-amount">
                    {{ formatAmount(order.total_paid) }} FCFA
                  </td>
                  <td>
                    @if (order.payment_status === 'REFUNDED') {
                      <span class="badge badge--refunded">Remboursé</span>
                    } @else {
                      <span class="badge badge--paid">Payée</span>
                    }
                  </td>
                  <td>
                    @if (order.status === 'CANCELLED') {
                      <span class="badge badge--cancelled">Annulée</span>
                    } @else {
                      <span class="badge badge--validated">Validée</span>
                    }
                  </td>
                  <td class="col-actions">
                    <a [routerLink]="['/commandes', order.id]" class="action-btn">
                      Voir
                    </a>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="mobile-cards">
          @for (order of orders(); track order.id) {
            <article class="order-card">
              <div class="order-card__top">
                <div>
                  <a [routerLink]="['/commandes', order.id]" class="order-link order-card__ref">
                    {{ order.reference }}
                  </a>
                  <div class="order-card__date">{{ formatDate(order.created_at) }}</div>
                </div>
                <div class="order-card__badges">
                  @if (order.payment_status === 'REFUNDED') {
                    <span class="badge badge--refunded">Remboursé</span>
                  } @else {
                    <span class="badge badge--paid">Payée</span>
                  }
                  @if (order.status === 'CANCELLED') {
                    <span class="badge badge--cancelled">Annulée</span>
                  } @else {
                    <span class="badge badge--validated">Validée</span>
                  }
                </div>
              </div>

              <dl class="order-card__meta">
                <div>
                  <dt>Client</dt>
                  <dd>{{ order.customer.name }}</dd>
                </div>
                <div>
                  <dt>Produits</dt>
                  <dd>{{ productsCount(order) }}</dd>
                </div>
                <div>
                  <dt>Réduction totale</dt>
                  <dd>{{ formatAmount(order.total_discount) }} FCFA</dd>
                </div>
                <div>
                  <dt>Montant total</dt>
                  <dd class="cell-amount">{{ formatAmount(order.total_paid) }} FCFA</dd>
                </div>
              </dl>

              <div class="order-card__actions">
                <a [routerLink]="['/commandes', order.id]" class="action-btn">
                  Voir la commande
                </a>
              </div>
            </article>
          }
        </div>

        @if (totalPages() > 1) {
          <nav class="pagination-bar" aria-label="Pagination des commandes">
            <div class="pagination-info">
              Page <strong>{{ currentPage() }}</strong> sur <strong>{{ totalPages() }}</strong>
              ({{ totalCount() }} {{ totalCount() > 1 ? 'résultats' : 'résultat' }})
            </div>
            <div class="pagination-buttons">
              <button
                type="button"
                class="btn-secondary btn-sm"
                [disabled]="currentPage() <= 1"
                (click)="goToPage(currentPage() - 1)"
              >
                Précédent
              </button>
              <button
                type="button"
                class="btn-secondary btn-sm"
                [disabled]="currentPage() >= totalPages()"
                (click)="goToPage(currentPage() + 1)"
              >
                Suivant
              </button>
            </div>
          </nav>
        }
      }
    </section>
  `,
  styles: [`
    .orders-page {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .btn-primary-orange {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.6rem 1.05rem;
      border-radius: 8px;
      border: 1px solid var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
      font-weight: 600;
      font-size: 0.9rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-primary-orange:hover {
      filter: brightness(0.95);
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.52rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.875rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-secondary:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .btn-sm {
      padding: 0.4rem 0.75rem;
      font-size: 0.82rem;
    }

    .btn-link {
      border: none;
      background: transparent;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.85rem;
      text-decoration: underline;
      cursor: pointer;
      padding: 0;
    }

    .filters-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1rem 1.15rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 0.85rem 1rem;
      align-items: end;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 0;
    }

    .field--grow {
      grid-column: span 2;
    }

    .label {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
    }

    .input,
    .select {
      width: 100%;
      box-sizing: border-box;
      padding: 0.52rem 0.7rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.88rem;
      font-family: inherit;
    }

    .input:focus,
    .select:focus {
      outline: none;
      border-color: var(--jd-navy, #0a2a66);
      box-shadow: 0 0 0 2px rgba(10, 42, 102, 0.12);
    }

    .filters-footer {
      margin-top: 0.85rem;
      padding-top: 0.75rem;
      border-top: 1px solid #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .results-count {
      font-size: 0.84rem;
      color: #475569;
      font-weight: 500;
    }

    .desktop-table-wrap {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      overflow-x: auto;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .orders-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.88rem;
    }

    .orders-table th {
      padding: 0.75rem 0.85rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-weight: 700;
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }

    .orders-table td {
      padding: 0.78rem 0.85rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: middle;
    }

    .orders-table tbody tr:last-child td {
      border-bottom: none;
    }

    .orders-table tbody tr:hover {
      background: #f8fafc;
    }

    .col-num {
      text-align: right;
    }

    .cell-nowrap {
      white-space: nowrap;
    }

    .cell-ref {
      font-weight: 700;
      white-space: nowrap;
    }

    .cell-amount {
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .order-link,
    .customer-link {
      color: var(--jd-navy, #0a2a66);
      text-decoration: none;
      font-weight: 600;
    }

    .order-link:hover,
    .customer-link:hover {
      text-decoration: underline;
    }

    .badge {
      display: inline-block;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 600;
      white-space: nowrap;
    }

    .badge--paid {
      background: #dcfce7;
      color: #166534;
    }

    .badge--validated {
      background: #eff6ff;
      color: var(--jd-navy, #0a2a66);
    }

    .badge--cancelled {
      background: #fef2f2;
      color: #b91c1c;
    }

    .badge--refunded {
      background: #fffbeb;
      color: #92400e;
    }

    .col-actions {
      text-align: right;
      white-space: nowrap;
    }

    .action-btn {
      display: inline-flex;
      align-items: center;
      padding: 0.34rem 0.68rem;
      border-radius: 6px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
      text-decoration: none;
    }

    .action-btn:hover {
      background: #f1f5f9;
    }

    .mobile-cards {
      display: none;
    }

    .pagination-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.75rem 1rem;
    }

    .pagination-info {
      font-size: 0.85rem;
      color: #475569;
    }

    .pagination-buttons {
      display: flex;
      gap: 0.5rem;
    }

    .state-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 2.25rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.6rem;
    }

    .state-card--error {
      border-color: #fecaca;
      background: #fffafa;
    }

    .state-title {
      margin: 0;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .state-desc {
      margin: 0;
      max-width: 460px;
      font-size: 0.9rem;
      color: #64748b;
    }

    .spinner {
      width: 26px;
      height: 26px;
      border: 3px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    @media (max-width: 960px) {
      .filters-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .field--grow {
        grid-column: span 2;
      }
    }

    @media (max-width: 767px) {
      .desktop-table-wrap {
        display: none;
      }

      .mobile-cards {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
      }

      .order-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 0.9rem 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.7rem;
        box-shadow: 0 1px 2px rgba(10, 42, 102, 0.04);
      }

      .order-card__top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.6rem;
      }

      .order-card__ref {
        font-size: 0.98rem;
      }

      .order-card__date {
        font-size: 0.78rem;
        color: #64748b;
        margin-top: 0.1rem;
      }

      .order-card__badges {
        display: flex;
        gap: 0.35rem;
        flex-wrap: wrap;
      }

      .order-card__meta {
        margin: 0;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.5rem 0.75rem;
      }

      .order-card__meta dt {
        font-size: 0.72rem;
        text-transform: uppercase;
        color: #64748b;
        font-weight: 600;
      }

      .order-card__meta dd {
        margin: 0.1rem 0 0;
        font-size: 0.85rem;
        color: #1e293b;
        font-weight: 500;
      }

      .order-card__actions {
        display: flex;
        padding-top: 0.45rem;
        border-top: 1px solid #f1f5f9;
      }
    }

    @media (max-width: 540px) {
      .filters-grid {
        grid-template-columns: 1fr;
      }

      .field--grow {
        grid-column: span 1;
      }
    }
  `],
})
export class OrdersListComponent implements OnInit, OnDestroy {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly customersApi = inject(CustomersApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly searchInput$ = new Subject<string>();
  private readonly subscriptions = new Subscription();

  protected readonly formatDate = formatOrderDate;
  protected readonly formatAmount = formatDecimalAmount;

  protected readonly canCreateOrder = computed<boolean>(() =>
    this.auth.hasPermission('orders.create'),
  );

  // Signal unifié pour les filtres
  protected readonly filters = signal<OrdersFilters>(INITIAL_FILTERS);

  // --- NOUVEAU : SIGNAUX DE DATES ---
  protected readonly datePreset = signal<DatePreset>('today');
  // ---------------------------------

  protected readonly orders = signal<OrderItem[]>([]);
  protected readonly customersOptions = signal<CustomerItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly currentPage = signal<number>(1);
  protected readonly pageSize = signal<number>(20);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly totalPages = computed<number>(() => {
    const size = Math.max(1, this.pageSize());
    return Math.max(1, Math.ceil(this.totalCount() / size));
  });

  protected readonly hasActiveFilters = computed<boolean>(() => {
    const f = this.filters();
    return (
      Boolean(f.searchTerm.trim()) ||
      f.selectedCustomerId !== null ||
      Boolean(f.dateFrom.trim()) ||
      Boolean(f.dateTo.trim())
    );
  });

  ngOnInit(): void {
    this.loadCustomerFilterOptions();

    this.subscriptions.add(
      this.searchInput$.pipe(debounceTime(300)).subscribe((value) => {
        this.filters.update(f => ({ ...f, searchTerm: value }));
        this.updateQueryParams({ search: value.trim() || null, page: 1 });
      }),
    );

    this.subscriptions.add(
      this.route.queryParamMap.subscribe((params) => {
        const rawSearch = (params.get('search') ?? '').trim();
        const rawCustomer = Number.parseInt(params.get('customer') ?? '', 10);
        const customerId =
          Number.isFinite(rawCustomer) && rawCustomer > 0 ? rawCustomer : null;
        
        // --- LOGIQUE DES DATES ---
        const preset = (params.get('preset') ?? 'today') as DatePreset;
        this.datePreset.set(preset);

        let rawFrom = '';
        let rawTo = '';
        if (preset === 'custom') {
          rawFrom = (params.get('date_from') ?? '').trim();
          rawTo = (params.get('date_to') ?? '').trim();
        } else {
          const { from, to } = computeDateRange(preset);
          rawFrom = from;
          rawTo = to;
        }
        // -------------------------

        const rawOrdering = (params.get('ordering') ?? '').trim() as OrderOrdering;
        const parsedPage = Number.parseInt(params.get('page') ?? '1', 10);
        const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

        this.filters.set({
          searchTerm: rawSearch,
          selectedCustomerId: customerId,
          dateFrom: rawFrom,
          dateTo: rawTo,
          ordering: ALLOWED_ORDERINGS.has(rawOrdering) ? rawOrdering : '-created_at',
        });
        this.currentPage.set(page);

        this.fetchOrders();
      }),
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  protected productsCount(order: OrderItem): number {
    if (Array.isArray(order.lines)) {
      return order.lines.length;
    }
    return typeof order.lines_count === 'number' ? order.lines_count : 0;
  }

  protected onSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.searchInput$.next(target.value);
  }

  protected onCustomerChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const parsed = Number.parseInt(target.value, 10);
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    
    this.filters.update(f => ({ ...f, selectedCustomerId: value }));
    this.updateQueryParams({ customer: value, page: 1 });
  }

  // --- NOUVELLES MÉTHODES DE GESTION DES DATES ---
  protected onPresetChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as DatePreset;
    this.datePreset.set(val);
    
    let rawFrom = '';
    let rawTo = '';
    if (val !== 'custom') {
      const { from, to } = computeDateRange(val);
      rawFrom = from;
      rawTo = to;
    } else {
      rawFrom = this.filters().dateFrom;
      rawTo = this.filters().dateTo;
    }

    this.filters.update(f => ({ ...f, dateFrom: rawFrom, dateTo: rawTo }));
    
    this.updateQueryParams({ 
      preset: val !== 'today' ? val : null, 
      date_from: rawFrom || null, 
      date_to: rawTo || null,
      page: 1 
    });
  }

  protected onDateFromChange(event: Event): void {
    const target = event.target as HTMLInputElement;
    const value = (target.value || '').trim();
    this.filters.update(f => ({ ...f, dateFrom: value }));
    this.updateQueryParams({ date_from: value || null, page: 1 });
  }

  protected onDateToChange(event: Event): void {
    const target = event.target as HTMLInputElement;
    const value = (target.value || '').trim();
    this.filters.update(f => ({ ...f, dateTo: value }));
    this.updateQueryParams({ date_to: value || null, page: 1 });
  }
  // ------------------------------------------------

  protected onOrderingChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const value = (target.value || '-created_at') as OrderOrdering;
    const valid = ALLOWED_ORDERINGS.has(value) ? value : '-created_at';
    this.filters.update(f => ({ ...f, ordering: valid }));
    this.updateQueryParams({
      ordering: valid === '-created_at' ? null : valid,
      page: 1,
    });
  }

  protected resetFilters(): void {
    this.filters.set(INITIAL_FILTERS);
    this.datePreset.set('today');
    
    this.updateQueryParams({
      search: null,
      customer: null,
      preset: null,
      date_from: null,
      date_to: null,
      ordering: null,
      page: 1,
    });
  }

  protected goToPage(page: number): void {
    const clamped = Math.max(1, Math.min(page, this.totalPages()));
    if (clamped === this.currentPage()) return;
    this.updateQueryParams({ page: clamped > 1 ? clamped : null });
  }

  protected reloadCurrent(): void {
    this.fetchOrders();
  }

  private loadCustomerFilterOptions(): void {
    this.customersApi.list({ page: 1, page_size: 100 }).subscribe({
      next: (res) => {
        this.customersOptions.set(res.results ?? []);
      },
      error: () => {
        this.customersOptions.set([]);
      },
    });
  }

  private updateQueryParams(changes: Record<string, string | number | null>): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: changes,
      queryParamsHandling: 'merge',
    });
  }

  private fetchOrders(): void {
    const f = this.filters();
    const query: OrderListParams = {
      search: f.searchTerm,
      customer: f.selectedCustomerId,
      date_from: f.dateFrom,
      date_to: f.dateTo,
      ordering: f.ordering,
      page: this.currentPage(),
      page_size: this.pageSize(),
    };

    this.loading.set(true);
    this.errorMsg.set(null);

    this.ordersApi.list(query).subscribe({
      next: (res) => {
        this.orders.set(res.results ?? []);
        this.totalCount.set(typeof res.count === 'number' ? res.count : 0);
        this.currentPage.set(
          typeof res.page === 'number' && res.page > 0 ? res.page : 1,
        );
        if (typeof res.page_size === 'number' && res.page_size > 0) {
          this.pageSize.set(res.page_size);
        }
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.errorMsg.set(err?.message || 'Erreur lors du chargement des commandes.');
        this.loading.set(false);
      },
    });
  }
}