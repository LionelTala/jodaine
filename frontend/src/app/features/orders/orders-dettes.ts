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
  Payment,
  isDepotMissing,
} from '../../core/orders/orders.api';
import { CustomerItem, CustomersApiService } from '../../core/customers/customers.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';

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

function parsePositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

@Component({
  selector: 'app-orders-dettes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent, ModalComponent],
  template: `
    <section class="orders-dettes-page">
      <app-page-header
        title="Dettes"
        subtitle="Commandes partiellement ou non payées."
      >
        <div actions class="header-actions">
          @if (showDepotSelector()) {
            <div class="depot-slot">
              <label for="dettes-depot" class="depot-label">Dépôt</label>
              <select
                id="dettes-depot"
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
              <label class="label" for="dettes-search">Recherche</label>
              <input
                id="dettes-search"
                type="search"
                class="input"
                placeholder="Référence (CMD-...), nom du client..."
                [value]="search()"
                (input)="onSearchInput($event)"
              />
            </div>
            <div class="field">
              <label class="label" for="dettes-customer">Client</label>
              <select
                id="dettes-customer"
                class="select"
                [value]="customerFilter() ?? ''"
                (change)="onCustomerChange($event)"
              >
                <option value="">Tous les clients</option>
                @for (c of customersOptions(); track c.id) {
                  <option [value]="c.id">{{ c.name }}</option>
                }
              </select>
            </div>
            <div class="field">
              <label class="label" for="dettes-from">Date début</label>
              <input
                id="dettes-from"
                type="date"
                class="input"
                [value]="dateFrom()"
                (change)="onDateChange('from', $event)"
              />
            </div>
            <div class="field">
              <label class="label" for="dettes-to">Date fin</label>
              <input
                id="dettes-to"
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
            <p class="state-title">Chargement des dettes…</p>
          </div>
        } @else if (errorMsg(); as err) {
          <div class="state-card state-card--error" role="alert">
            <p class="state-title">Impossible de charger les dettes</p>
            <p class="state-desc">{{ err }}</p>
            <button type="button" class="btn-secondary" (click)="reload()">Réessayer</button>
          </div>
        } @else if (orders().length === 0) {
          <div class="state-card">
            <p class="state-title">Aucune dette trouvée</p>
            <p class="state-desc">
              Aucune commande partiellement ou non payée ne correspond aux critères.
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
                    <th>État</th>
                    <th>Statut paiement</th>
                    <th class="col-num">Total dû</th>
                    <th class="col-num">Total payé</th>
                    <th class="col-num">Solde dû</th>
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
                        <span class="badge badge--validated">VALIDÉE</span>
                      </td>
                      <td class="cell-nowrap">
                        <span
                          class="badge"
                          [class.badge--partial]="ord.payment_status === 'PARTIAL'"
                          [class.badge--unpaid]="ord.payment_status === 'UNPAID'"
                        >
                          {{ ord.payment_status === 'PARTIAL' ? 'PARTIEL' : 'IMPAYÉ' }}
                        </span>
                      </td>
                      <td class="col-num cell-nowrap">{{ formatAmount(ord.total_paid) }} FCFA</td>
                      <td class="col-num cell-nowrap">{{ formatAmount(ord.total_paid_amount) }} FCFA</td>
                      <td class="col-num cell-nowrap" [class.cell-due]="isPositive(ord.balance_due)">
                        {{ formatAmount(ord.balance_due) }} FCFA
                      </td>
                      <td class="col-actions cell-nowrap">
                        <div class="row-actions">
                          <a
                            [routerLink]="['/commandes', ord.id]"
                            [queryParams]="{ depot: depotId() ?? null }"
                            class="btn-link"
                          >
                            Voir
                          </a>
                          @if (canPay() && isPositive(ord.balance_due)) {
                            <button
                              type="button"
                              class="btn-link"
                              (click)="openPaymentModal(ord)"
                            >
                              Enregistrer une avance
                            </button>
                          }
                          <button
                            type="button"
                            class="btn-link"
                            (click)="openPaymentsListModal(ord)"
                          >
                            Voir les paiements
                          </button>
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <div class="pagination-bar">
              <span class="pagination-info">
                {{ totalCount() }} dette(s) · Page {{ page() }} sur {{ totalPages() }}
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

      <!-- MODAL : Enregistrer une avance -->
      <app-modal
        [open]="paymentModalOrder() !== null"
        title="Enregistrer une avance"
        (closed)="closePaymentModal()"
      >
        @if (paymentModalOrder(); as ord) {
          <form class="modal-form" (submit)="submitPayment($event)" novalidate>
            <p class="modal-meta">
              Commande <strong>{{ ord.reference }}</strong> · Client {{ ord.customer.name }}
            </p>
            <p class="modal-meta modal-meta--due">
              Solde dû : <strong>{{ formatAmount(ord.balance_due) }} FCFA</strong>
            </p>

            <div class="form-field">
              <label for="pay-amount" class="field-label">Montant (FCFA) *</label>
              <input
                id="pay-amount"
                type="text"
                inputmode="decimal"
                class="input"
                [value]="paymentAmount()"
                (input)="onPaymentAmountInput($event)"
                placeholder="Ex. 50 000"
              />
              @if (paymentAmountError(); as err) {
                <p class="field-error" role="alert">{{ err }}</p>
              }
            </div>

            <div class="form-field">
              <label for="pay-method" class="field-label">Mode de paiement</label>
              <input
                id="pay-method"
                type="text"
                class="input"
                [value]="paymentMethod()"
                (input)="onPaymentMethodInput($event)"
                placeholder="Ex. Espèces, Mobile Money..."
              />
            </div>

            <div class="form-field">
              <label for="pay-note" class="field-label">Note</label>
              <input
                id="pay-note"
                type="text"
                class="input"
                [value]="paymentNote()"
                (input)="onPaymentNoteInput($event)"
                placeholder="Ex. Reçu n°123"
              />
            </div>

            <div footer class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                [disabled]="submittingPayment()"
                (click)="closePaymentModal()"
              >
                Annuler
              </button>
              <button
                type="submit"
                class="btn-primary-orange"
                [disabled]="submittingPayment()"
              >
                @if (submittingPayment()) { Enregistrement… } @else { Enregistrer }
              </button>
            </div>
          </form>
        }
      </app-modal>

      <!-- MODAL : Voir les paiements -->
      <app-modal
        [open]="paymentsListOrder() !== null"
        title="Paiements de la commande"
        (closed)="closePaymentsListModal()"
      >
        @if (paymentsListOrder(); as ord) {
          <p class="modal-meta">
            Commande <strong>{{ ord.reference }}</strong>
          </p>

          @if (loadingPayments()) {
            <div class="inline-state">
              <div class="spinner spinner--sm" aria-hidden="true"></div>
              <span>Chargement des paiements…</span>
            </div>
          } @else if (paymentsError(); as pErr) {
            <div class="inline-error" role="alert">
              <span>{{ pErr }}</span>
              <button type="button" class="btn-link" (click)="loadPaymentsForModal()">
                Réessayer
              </button>
            </div>
          } @else if (paymentsList().length === 0) {
            <p class="muted-text">Aucun paiement enregistré pour cette commande.</p>
          } @else {
            <div class="table-wrap">
              <table class="payments-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th class="col-num">Montant</th>
                    <th>Mode</th>
                    <th>Note</th>
                    <th>Par</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of paymentsList(); track p.id) {
                    <tr>
                      <td class="cell-nowrap">{{ formatDate(p.created_at) }}</td>
                      <td class="col-num cell-nowrap cell-bold">{{ formatAmount(p.amount) }} FCFA</td>
                      <td>{{ p.method || '—' }}</td>
                      <td>{{ p.note || '—' }}</td>
                      <td>{{ p.created_by?.username || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

        }
        <div footer class="modal-actions">
          <button
            type="button"
            class="btn-secondary"
            (click)="closePaymentsListModal()"
          >
            Fermer
          </button>
        </div>
      </app-modal>
    </section>
  `,
  styles: [`
    .orders-dettes-page { display: flex; flex-direction: column; gap: 1.2rem; }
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
    .btn-primary-orange:hover:not(:disabled) { filter: brightness(0.95); }
    .btn-primary-orange:disabled { opacity: 0.55; cursor: not-allowed; }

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
      border: none;
      background: transparent;
      cursor: pointer;
      padding: 0;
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
      grid-template-columns: minmax(200px, 2fr) minmax(160px, 1fr) repeat(2, minmax(140px, 1fr)) auto;
      gap: 0.75rem 0.9rem;
      align-items: end;
    }
    @media (max-width: 1100px) { .filters-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 560px) { .filters-grid { grid-template-columns: 1fr; } }

    .field { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
    .label { font-size: 0.78rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }

    .input, .select {
      width: 100%;
      box-sizing: border-box;
      padding: 0.48rem 0.65rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.85rem;
      font-family: inherit;
    }

    .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }

    .orders-table, .payments-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.86rem;
    }
    .orders-table th, .payments-table th {
      padding: 0.72rem 0.8rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }
    .orders-table td, .payments-table td {
      padding: 0.72rem 0.8rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: middle;
    }

    .cell-ref { font-weight: 700; color: var(--jd-navy, #0a2a66); white-space: nowrap; }
    .cell-nowrap { white-space: nowrap; }
    .cell-bold { font-weight: 700; }
    .cell-due { color: #b91c1c; font-weight: 700; }
    .col-num { text-align: right; }
    .col-actions { text-align: right; }

    .row-actions {
      display: inline-flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
      justify-content: flex-end;
    }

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
    .badge--validated { background: #eff6ff; color: var(--jd-navy, #0a2a66); }
    .badge--partial { background: #fff7ed; color: #9a3412; }
    .badge--unpaid { background: #f1f5f9; color: #475569; }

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
    .spinner--sm { width: 16px; height: 16px; border-width: 2px; }
    @keyframes spin { to { transform: rotate(360deg); } }

    .modal-form { display: flex; flex-direction: column; gap: 0.85rem; }
    .modal-meta { margin: 0; font-size: 0.88rem; color: #1e293b; }
    .modal-meta--due { color: #9a3412; font-weight: 600; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 0.65rem; flex-wrap: wrap; }

    .form-field { display: flex; flex-direction: column; gap: 0.35rem; }
    .field-label { font-size: 0.85rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }
    .field-error { margin: 0; font-size: 0.8rem; color: #b91c1c; }

    .muted-text { margin: 0; font-size: 0.86rem; color: #64748b; }

    .inline-state, .inline-error {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.8rem 0.95rem;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      font-size: 0.85rem;
      color: #475569;
    }
    .inline-error {
      border-color: #fecaca;
      background: #fef2f2;
      color: #991b1b;
      justify-content: space-between;
    }
  `],
})
export class OrdersDettesComponent implements OnInit, OnDestroy {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly customersApi = inject(CustomersApiService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();
  private readonly searchInput$ = new Subject<string>();
  private readonly subscriptions = new Subscription();

  protected readonly formatDate = formatDateTime;
  protected readonly formatAmount = formatDecimalAmount;

  protected readonly canPay = computed(() => this.auth.hasPermission('orders.pay'));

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
  protected readonly customerFilter = signal<number | null>(null);
  protected readonly customersOptions = signal<CustomerItem[]>([]);
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');

  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize)),
  );

  // --- Modal paiement (avance) ---
  protected readonly paymentModalOrder = signal<OrderItem | null>(null);
  protected readonly paymentAmount = signal<string>('');
  protected readonly paymentMethod = signal<string>('');
  protected readonly paymentNote = signal<string>('');
  protected readonly paymentAmountError = signal<string | null>(null);
  protected readonly submittingPayment = signal<boolean>(false);

  // --- Modal liste des paiements ---
  protected readonly paymentsListOrder = signal<OrderItem | null>(null);
  protected readonly paymentsList = signal<Payment[]>([]);
  protected readonly loadingPayments = signal<boolean>(false);
  protected readonly paymentsError = signal<string | null>(null);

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

      const rawCustomer = Number.parseInt(params.get('customer') ?? '', 10);
      const nextCustomerId =
        Number.isFinite(rawCustomer) && rawCustomer > 0 ? rawCustomer : null;
      this.customerFilter.set(nextCustomerId);

      if (this.needsDepot()) {
        this.orders.set([]);
        this.totalCount.set(0);
        this.customersOptions.set([]);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.loadCustomersOptions();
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

  protected onCustomerChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const parsed = Number.parseInt(target.value, 10);
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    this.customerFilter.set(value);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { customer: value, page: null },
      queryParamsHandling: 'merge',
    });
  }

  protected onDateChange(bound: 'from' | 'to', event: Event): void {
    const target = event.target as HTMLInputElement;
    if (bound === 'from') this.dateFrom.set(target.value);
    else this.dateTo.set(target.value);
    this.fetch(1);
  }

  protected resetFilters(): void {
    this.search.set('');
    this.customerFilter.set(null);
    this.dateFrom.set('');
    this.dateTo.set('');
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { customer: null, page: null },
      queryParamsHandling: 'merge',
    });
    this.fetch(1);
  }

  protected reload(): void {
    this.fetch(this.page());
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.fetch(nextPage);
  }

  protected isPositive(v: string | number | null | undefined): boolean {
    const n = Number(v);
    return Number.isFinite(n) && n > 0;
  }

  // --- Modal paiement ---
  protected openPaymentModal(ord: OrderItem): void {
    if (!this.canPay()) return;
    this.paymentModalOrder.set(ord);
    this.paymentAmount.set('');
    this.paymentMethod.set('');
    this.paymentNote.set('');
    this.paymentAmountError.set(null);
    this.submittingPayment.set(false);
  }

  protected closePaymentModal(): void {
    if (this.submittingPayment()) return;
    this.paymentModalOrder.set(null);
  }

  protected onPaymentAmountInput(event: Event): void {
    this.paymentAmount.set((event.target as HTMLInputElement).value);
    this.paymentAmountError.set(null);
  }

  protected onPaymentMethodInput(event: Event): void {
    this.paymentMethod.set((event.target as HTMLInputElement).value);
  }

  protected onPaymentNoteInput(event: Event): void {
    this.paymentNote.set((event.target as HTMLInputElement).value);
  }

  protected submitPayment(event: Event): void {
    event.preventDefault();
    if (this.submittingPayment()) return;
    const ord = this.paymentModalOrder();
    if (!ord) return;

    const amount = parsePositiveNumber(this.paymentAmount());
    if (amount === null) {
      this.paymentAmountError.set('Le montant doit être un nombre strictement positif.');
      return;
    }
    const balance = Number(ord.balance_due);
    if (Number.isFinite(balance) && amount > balance) {
      this.paymentAmountError.set(
        `Le montant ne peut pas dépasser le solde dû (${formatDecimalAmount(balance)} FCFA).`,
      );
      return;
    }

    this.submittingPayment.set(true);
    const method = this.paymentMethod().trim();
    const note = this.paymentNote().trim();

    this.ordersApi
      .createPayment(
        ord.id,
        {
          amount,
          ...(method ? { method } : {}),
          ...(note ? { note } : {}),
        },
        this.depotId(),
      )
      .subscribe({
        next: (updated) => {
          this.submittingPayment.set(false);
          this.paymentModalOrder.set(null);
          this.toast.success(
            updated?.payment_status === 'PAID'
              ? 'Paiement enregistré : commande intégralement payée.'
              : 'Paiement enregistré.',
          );
          this.fetch(this.page());
        },
        error: (err: ApiError) => {
          this.submittingPayment.set(false);
          if (isDepotMissing(err)) {
            this.paymentAmountError.set('Veuillez sélectionner un dépôt pour cette opération.');
            return;
          }
          if (err.errors?.['amount']) {
            this.paymentAmountError.set(err.errors['amount'][0]);
          } else if (err.errors?.['detail']) {
            this.paymentAmountError.set(err.errors['detail'][0]);
          } else {
            this.paymentAmountError.set(err.message || "Impossible d'enregistrer le paiement.");
          }
        },
      });
  }

  // --- Modal liste des paiements ---
  protected openPaymentsListModal(ord: OrderItem): void {
    this.paymentsListOrder.set(ord);
    this.paymentsList.set([]);
    this.paymentsError.set(null);
    this.loadPaymentsForModal();
  }

  protected closePaymentsListModal(): void {
    this.paymentsListOrder.set(null);
  }

  protected loadPaymentsForModal(): void {
    const ord = this.paymentsListOrder();
    if (!ord) return;
    this.loadingPayments.set(true);
    this.paymentsError.set(null);

    this.ordersApi.listPayments(ord.id, null).subscribe({
      next: (list) => {
        this.paymentsList.set(list ?? []);
        this.loadingPayments.set(false);
      },
      error: (err: ApiError) => {
        this.paymentsList.set([]);
        this.paymentsError.set(err?.message || 'Impossible de charger les paiements.');
        this.loadingPayments.set(false);
      },
    });
  }

  private loadCustomersOptions(): void {
    if (this.needsDepot()) return;
    this.customersApi.list({ page: 1, page_size: 100 }, this.depotId()).subscribe({
      next: (res) => this.customersOptions.set(res.results ?? []),
      error: () => this.customersOptions.set([]),
    });
  }

  private fetch(targetPage: number): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);
    this.page.set(targetPage);

    this.ordersApi
      .listDebts(
        {
          search: this.search().trim(),
          customer: this.customerFilter(),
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
              : err?.message || 'Erreur lors du chargement des dettes.',
          );
        },
      });
  }
}