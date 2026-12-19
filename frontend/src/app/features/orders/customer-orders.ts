import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  OrderItem,
  OrderPdfDocType,
  OrdersApiService,
  isDepotMissing,
} from '../../core/orders/orders.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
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

function paymentStatusLabel(status: string): string {
  switch (status) {
    case 'PAID': return 'PAYÉ';
    case 'PARTIAL': return 'PARTIEL';
    case 'UNPAID': return 'IMPAYÉ';
    case 'REFUNDED': return 'REMBOURSÉ';
    default: return status;
  }
}

function paymentStatusBadgeClass(status: string): string {
  switch (status) {
    case 'PAID': return 'badge--paid';
    case 'PARTIAL': return 'badge--partial';
    case 'UNPAID': return 'badge--unpaid';
    case 'REFUNDED': return 'badge--refunded';
    default: return 'badge--unpaid';
  }
}

function orderStatusLabel(status: string): string {
  switch (status) {
    case 'VALIDATED': return 'VALIDÉE';
    case 'CANCELLED': return 'ANNULÉE';
    default: return status;
  }
}

function orderStatusBadgeClass(status: string): string {
  switch (status) {
    case 'VALIDATED': return 'badge--validated';
    case 'CANCELLED': return 'badge--cancelled';
    default: return 'badge--validated';
  }
}

@Component({
  selector: 'app-customer-orders',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="customer-orders-page">
      <app-page-header
        [title]="customerName() ? 'Commandes — ' + customerName() : 'Historique client'"
        subtitle="Commandes enregistrées pour ce client."
      >
        <div actions class="header-actions">
          @if (showDepotSelector()) {
            <div class="depot-slot">
              <label for="cust-orders-depot" class="depot-label">Dépôt</label>
              <select
                id="cust-orders-depot"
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

          <a [routerLink]="['/commandes/historique']" [queryParams]="{ depot: depotId() ?? null }" class="btn-secondary">
            Historique global
          </a>
          @if (customerId(); as cid) {
            <a
              [routerLink]="['/clients', cid]"
              [queryParams]="{ depot: depotId() ?? null }"
              class="btn-secondary"
            >
              Fiche client
            </a>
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
      } @else if (loading()) {
        <div class="state-card" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-title">Chargement des commandes du client…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Erreur de chargement</p>
          <p class="state-desc">{{ err }}</p>
          <button type="button" class="btn-secondary" (click)="reload()">Réessayer</button>
        </div>
      } @else if (orders().length === 0) {
        <div class="state-card">
          <p class="state-title">Aucune commande enregistrée pour ce client</p>
          <p class="state-desc">
            Ce client n'a pas encore de commande sur ce dépôt. Créez une nouvelle commande pour commencer.
          </p>
          @if (canCreate()) {
            <a
              [routerLink]="['/commandes/nouvelle']"
              [queryParams]="{ depot: depotId() ?? null, customer: customerId() ?? null }"
              class="btn-primary-orange"
            >
              + Nouvelle commande
            </a>
          }
        </div>
      } @else {
        <div class="table-card">
          <div class="table-wrap">
            <table class="orders-table">
              <thead>
                <tr>
                  <th>Référence</th>
                  <th>Date</th>
                  <th>Employé</th>
                  <th>État</th>
                  <th class="col-num">Total payé</th>
                  <th class="col-num">Solde dû</th>
                  <th>PDF</th>
                  <th class="col-actions">Fiche</th>
                </tr>
              </thead>
              <tbody>
                @for (ord of orders(); track ord.id) {
                  <tr>
                    <td class="cell-ref">{{ ord.reference }}</td>
                    <td class="cell-nowrap">{{ formatDate(ord.created_at) }}</td>
                    <td>{{ ord.created_by?.username || '—' }}</td>
                    <td class="cell-nowrap">
                      <span class="badge" [class]="statusBadge(ord.status)">
                        {{ statusLabel(ord.status) }}
                      </span>
                      <span class="badge" [class]="paymentBadge(ord.payment_status)">
                        {{ paymentLabel(ord.payment_status) }}
                      </span>
                    </td>
                    <td class="col-num cell-nowrap cell-bold">
                      {{ formatAmount(ord.total_paid) }} FCFA
                    </td>
                    <td class="col-num cell-nowrap" [class.cell-due]="+ord.balance_due > 0">
                      {{ formatAmount(ord.balance_due) }} FCFA
                    </td>
                    <td class="cell-nowrap">
                      <div class="pdf-links">
                        <a
                          [href]="pdfUrl(ord.id, 'order')"
                          target="_blank"
                          rel="noopener noreferrer"
                          download
                          class="mini-link"
                        >
                          Commande
                        </a>
                        <a
                          [href]="pdfUrl(ord.id, 'invoice')"
                          target="_blank"
                          rel="noopener noreferrer"
                          download
                          class="mini-link"
                        >
                          Facture
                        </a>
                        <a
                          [href]="pdfUrl(ord.id, 'receipt')"
                          target="_blank"
                          rel="noopener noreferrer"
                          download
                          class="mini-link"
                        >
                          Reçu
                        </a>
                      </div>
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
              {{ totalCount() }} commande(s) · Page {{ page() }} sur {{ totalPages() }}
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
    </section>
  `,
  styles: [`
    .customer-orders-page { display: flex; flex-direction: column; gap: 1.2rem; }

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
    }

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

    .table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
      overflow: hidden;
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
    .cell-due { color: #b91c1c; }
    .col-num { text-align: right; }
    .col-actions { text-align: right; }

    .btn-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      text-decoration: none;
    }
    .btn-link:hover { text-decoration: underline; }

    .pdf-links { display: inline-flex; gap: 0.45rem; flex-wrap: wrap; }

    .mini-link {
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      background: #f1f5f9;
      padding: 0.16rem 0.45rem;
      border-radius: 5px;
      text-decoration: none;
    }

    .mini-link:hover { background: #e2e8f0; }

    .badge {
      display: inline-block;
      padding: 0.16rem 0.48rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      margin-right: 0.25rem;
    }

    .badge--validated { background: #eff6ff; color: var(--jd-navy, #0a2a66); }
    .badge--cancelled { background: #fef2f2; color: #b91c1c; }
    .badge--paid { background: #dcfce7; color: #166534; }
    .badge--partial { background: #fff7ed; color: #9a3412; }
    .badge--unpaid { background: #f1f5f9; color: #475569; }
    .badge--refunded { background: #fffbeb; color: #92400e; }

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

    .state-title {
      margin: 0;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .state-desc {
      margin: 0;
      max-width: 480px;
      font-size: 0.88rem;
      color: #64748b;
    }

    .spinner {
      width: 24px;
      height: 24px;
      border: 3px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin { to { transform: rotate(360deg); } }

    @media (max-width: 560px) {
      .header-actions { flex-direction: column; align-items: stretch; }
      .depot-slot { min-width: 0; width: 100%; }
    }
  `],
})
export class CustomerOrdersComponent implements OnInit, OnDestroy {
  private readonly ordersApi = inject(OrdersApiService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();

  protected readonly formatDate = formatDateTime;
  protected readonly formatAmount = formatDecimalAmount;
  protected readonly paymentLabel = paymentStatusLabel;
  protected readonly paymentBadge = paymentStatusBadgeClass;
  protected readonly statusLabel = orderStatusLabel;
  protected readonly statusBadge = orderStatusBadgeClass;

  protected readonly customerId = signal<number | null>(null);
  protected readonly customerName = signal<string>('');
  protected readonly canCreate = computed<boolean>(() =>
    this.auth.hasPermission('orders.create'),
  );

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

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize)),
  );

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.route.paramMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const rawId = params.get('customerId');
      const parsed = rawId ? Number.parseInt(rawId, 10) : NaN;
      const nextId = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      this.customerId.set(nextId);
      if (nextId === null) {
        this.errorMsg.set('Identifiant client invalide.');
        return;
      }
      this.loadCustomerName(nextId);
    });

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

      this.fetchOrders(1);
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private loadCustomerName(customerId: number): void {
    // Utilise l'endpoint customers/{id} via ApiService — mais pour rester simple
    // et ne pas dépendre d'un service non fourni ici, on laisse le nom vide.
    // Le titre affichera "Historique client" si le nom n'est pas chargé.
    // (Optionnel : injecter CustomersApiService et appeler getById)
    this.customerName.set('');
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

  protected reload(): void {
    this.fetchOrders(this.page());
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.fetchOrders(nextPage);
  }

  protected pdfUrl(id: number, docType: OrderPdfDocType): string {
    return this.ordersApi.getPdfUrl(id, docType);
  }

  protected fetchOrders(targetPage: number): void {
    const cid = this.customerId();
    if (cid === null) return;
    if (this.needsDepot()) return;

    this.loading.set(true);
    this.errorMsg.set(null);
    this.page.set(targetPage);

    this.ordersApi
      .listByCustomer(
        cid,
        {
          page: targetPage,
          page_size: this.pageSize,
        },
        this.depotId(),
      )
      .subscribe({
        next: (res) => {
          this.orders.set(res.results ?? []);
          this.totalCount.set(res.count ?? (res.results?.length ?? 0));
          if (res.results && res.results.length > 0 && !this.customerName()) {
            const first = res.results[0] as any;
            if (first?.customer?.name) {
              this.customerName.set(first.customer.name);
            }
          }
          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.loading.set(false);
          this.errorMsg.set(
            isDepotMissing(err)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err?.message || 'Impossible de charger les commandes du client.',
          );
        },
      });
  }
}