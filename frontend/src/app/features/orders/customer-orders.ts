import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  OrderItem,
  OrderPdfDocType,
  OrdersApiService,
} from '../../core/orders/orders.api';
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
          <a routerLink="/commandes/historique" class="btn-secondary">
            Historique global
          </a>
          @if (customerId(); as cid) {
            <a [routerLink]="['/clients', cid]" class="btn-secondary">
              Fiche client
            </a>
          }
          @if (canCreate()) {
            <a routerLink="/commandes/nouvelle" class="btn-primary-orange">
              + Nouvelle commande
            </a>
          }
        </div>
      </app-page-header>

      @if (loading()) {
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
            Ce client n'a pas encore de commande validée dans le système.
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
                  <th>Employé</th>
                  <th>État</th>
                  <th class="col-num">Total payé</th>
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
                      <span class="badge badge--validated">VALIDÉ</span>
                      <span class="badge badge--paid">PAYÉ</span>
                    </td>
                    <td class="col-num cell-nowrap cell-bold">
                      {{ formatAmount(ord.total_paid) }} FCFA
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
                      <a [routerLink]="['/commandes', ord.id]" class="btn-link">
                        Voir
                      </a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }
    </section>
  `,
  styles: [`
    .customer-orders-page {
      display: flex;
      flex-direction: column;
      gap: 1.2rem;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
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

    .table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
      overflow: hidden;
    }

    .table-wrap {
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }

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

    .cell-ref {
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }

    .cell-nowrap {
      white-space: nowrap;
    }

    .cell-bold {
      font-weight: 700;
    }

    .col-num,
    .col-actions {
      text-align: right;
    }

    .btn-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      text-decoration: none;
    }

    .btn-link:hover {
      text-decoration: underline;
    }

    .pdf-links {
      display: inline-flex;
      gap: 0.45rem;
      flex-wrap: wrap;
    }

    .mini-link {
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      background: #f1f5f9;
      padding: 0.16rem 0.45rem;
      border-radius: 5px;
      text-decoration: none;
    }

    .badge {
      display: inline-block;
      padding: 0.16rem 0.48rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      margin-right: 0.25rem;
    }

    .badge--validated {
      background: #eff6ff;
      color: var(--jd-navy, #0a2a66);
    }

    .badge--paid {
      background: #dcfce7;
      color: #166534;
    }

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

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
  `],
})
export class CustomerOrdersComponent implements OnInit {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);

  protected readonly formatDate = formatDateTime;
  protected readonly formatAmount = formatDecimalAmount;
  protected readonly canCreate = computed<boolean>(() =>
    this.auth.hasPermission('orders.create'),
  );

  protected readonly customerId = signal<number | null>(null);
  protected readonly orders = signal<OrderItem[]>([]);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly customerName = computed<string>(() => {
    const first = this.orders()[0];
    return first?.customer?.name || '';
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const raw = params.get('customerId');
      const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
      if (!Number.isFinite(parsed) || parsed <= 0) {
        this.customerId.set(null);
        this.orders.set([]);
        this.errorMsg.set('Identifiant client invalide.');
        return;
      }
      this.customerId.set(parsed);
      this.fetchCustomerOrders(parsed);
    });
  }

  protected reload(): void {
    const cid = this.customerId();
    if (cid !== null) {
      this.fetchCustomerOrders(cid);
    }
  }

  protected pdfUrl(id: number, docType: OrderPdfDocType): string {
    return this.ordersApi.getPdfUrl(id, docType);
  }

  private fetchCustomerOrders(cid: number): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.ordersApi.list({ customer: cid, page: 1, page_size: 100 }).subscribe({
      next: (res) => {
        this.orders.set(res.results ?? []);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.errorMsg.set(
          err?.message || 'Impossible de charger les commandes de ce client.',
        );
        this.loading.set(false);
      },
    });
  }
}