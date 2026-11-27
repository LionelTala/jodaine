import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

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
  selector: 'app-order-history',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="order-history-page">
      <app-page-header
        title="Historique des commandes"
        subtitle="Consultez l'historique complet des commandes enregistrées, validées et payées."
      >
        <div actions class="header-actions">
          <a routerLink="/commandes" class="btn-secondary">Liste des commandes</a>
          @if (canCreate()) {
            <a routerLink="/commandes/nouvelle" class="btn-primary-orange">
              + Nouvelle commande
            </a>
          }
        </div>
      </app-page-header>

      <section class="filters-card" aria-label="Filtres de l'historique">
        <div class="filters-grid">
          <div class="field">
            <label class="label" for="history-search">Recherche (référence ou client)</label>
            <input
              id="history-search"
              type="search"
              class="input"
              placeholder="Ex. CMD-2026 ou Bar Le Refuge..."
              [value]="search()"
              (input)="onSearchInput($event)"
            />
          </div>

          <div class="field">
            <label class="label" for="history-date-from">Date début</label>
            <input
              id="history-date-from"
              type="date"
              class="input"
              [value]="dateFrom()"
              (change)="onDateChange('from', $event)"
            />
          </div>

          <div class="field">
            <label class="label" for="history-date-to">Date fin</label>
            <input
              id="history-date-to"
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
          <p class="state-title">Chargement de l'historique…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Erreur de chargement</p>
          <p class="state-desc">{{ err }}</p>
          <button type="button" class="btn-secondary" (click)="fetchHistory(page())">
            Réessayer
          </button>
        </div>
      } @else if (orders().length === 0) {
        <div class="state-card">
          <p class="state-title">Aucune commande dans l'historique</p>
          <p class="state-desc">
            Aucune commande ne correspond aux critères sélectionnés.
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
                    <td>
                      <a
                        [routerLink]="['/commandes/client', ord.customer.id]"
                        class="customer-link"
                      >
                        {{ ord.customer.name }}
                      </a>
                    </td>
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
    .order-history-page {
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

    .btn-secondary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .btn-sm {
      padding: 0.4rem 0.75rem;
      font-size: 0.8rem;
    }

    .filters-card,
    .table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .filters-card {
      padding: 1rem 1.2rem;
    }

    .filters-grid {
      display: grid;
      grid-template-columns: minmax(200px, 2fr) repeat(2, minmax(140px, 1fr)) auto;
      gap: 0.75rem 0.9rem;
      align-items: end;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      min-width: 0;
    }

    .label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
    }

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

    .table-card {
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

    .col-num {
      text-align: right;
    }

    .col-actions {
      text-align: right;
    }

    .customer-link,
    .btn-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      text-decoration: none;
    }

    .customer-link:hover,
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

    .mini-link:hover {
      background: #e2e8f0;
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

    .pagination-btns {
      display: flex;
      gap: 0.5rem;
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

    @media (max-width: 900px) {
      .filters-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 560px) {
      .filters-grid {
        grid-template-columns: 1fr;
      }
    }
  `],
})
export class OrderHistoryComponent implements OnInit {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly auth = inject(AuthService);

  protected readonly formatDate = formatDateTime;
  protected readonly formatAmount = formatDecimalAmount;
  protected readonly canCreate = computed<boolean>(() =>
    this.auth.hasPermission('orders.create'),
  );

  protected readonly orders = signal<OrderItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly page = signal<number>(1);
  protected readonly pageSize = 20;
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly search = signal<string>('');
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize)),
  );

  ngOnInit(): void {
    this.fetchHistory(1);
  }

  protected onSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.search.set(target.value);
    this.fetchHistory(1);
  }

  protected onDateChange(bound: 'from' | 'to', event: Event): void {
    const target = event.target as HTMLInputElement;
    if (bound === 'from') this.dateFrom.set(target.value);
    else this.dateTo.set(target.value);
    this.fetchHistory(1);
  }

  protected resetFilters(): void {
    this.search.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.fetchHistory(1);
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.fetchHistory(nextPage);
  }

  protected pdfUrl(id: number, docType: OrderPdfDocType): string {
    return this.ordersApi.getPdfUrl(id, docType);
  }

  protected fetchHistory(targetPage: number): void {
    this.loading.set(true);
    this.errorMsg.set(null);
    this.page.set(targetPage);

    this.ordersApi
      .list({
        search: this.search().trim(),
        date_from: this.dateFrom(),
        date_to: this.dateTo(),
        page: targetPage,
        page_size: this.pageSize,
      })
      .subscribe({
        next: (res) => {
          this.orders.set(res.results ?? []);
          this.totalCount.set(res.count ?? (res.results?.length ?? 0));
          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.errorMsg.set(
            err?.message || 'Impossible de charger l’historique des commandes.',
          );
          this.loading.set(false);
        },
      });
  }
}