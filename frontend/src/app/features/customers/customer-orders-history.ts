import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { formatDoualaDateTime, formatFcfaAmount } from './customer-statistics-dates';
import {
  CustomerOrderHistoryItem,
  CustomerOrderOrdering,
} from './customer-statistics.model';

function isCancelledStatus(status: string | null | undefined): boolean {
  const s = (status || '').trim().toUpperCase();
  return s === 'CANCELLED' || s === 'CANCELED' || s === 'ANNULEE' || s === 'ANNULÉE';
}

function resolveOrderRoute(item: CustomerOrderHistoryItem): string[] {
  if (item.detail_url && item.detail_url.trim()) {
    const match = /\/orders\/(\d+)\/?$/.exec(item.detail_url.trim());
    if (match?.[1]) {
      return ['/commandes', match[1]];
    }
  }
  return ['/commandes', String(item.id)];
}

@Component({
  selector: 'app-customer-orders-history',
  imports: [RouterLink],
  template: `
    <section class="orders-history-block" aria-labelledby="customer-orders-history-title">
      <div class="block-head">
        <div>
          <h3 id="customer-orders-history-title" class="block-title">
            Historique des commandes
          </h3>
          <p class="block-subtitle">
            Commandes enregistrées sur la période sélectionnée (les commandes annulées sont marquées et exclues des indicateurs).
          </p>
        </div>

        <div class="ordering-control">
          <label class="ordering-label" for="customer-orders-ordering">Tri</label>
          <select
            id="customer-orders-ordering"
            class="ordering-select"
            [value]="ordering()"
            [disabled]="loading() || hiddenForPermission()"
            (change)="orderingChange.emit($any($event.target).value)"
          >
            <option value="-created_at">Date (plus récentes)</option>
            <option value="created_at">Date (plus anciennes)</option>
            <option value="-total_paid">Montant (décroissant)</option>
            <option value="total_paid">Montant (croissant)</option>
            <option value="-reference">Référence (Z → A)</option>
            <option value="reference">Référence (A → Z)</option>
          </select>
        </div>
      </div>

      @if (hiddenForPermission()) {
        <div class="state-box state-box--compact" role="status">
          <p class="state-text">
            L’historique des commandes requiert les permissions clients et commandes.
          </p>
        </div>
      } @else if (loading()) {
        <div class="state-box state-box--compact" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-text">Chargement de l’historique des commandes…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="state-box state-box--error state-box--compact" role="alert">
          <p class="empty-title">Erreur de chargement des commandes</p>
          <p class="empty-desc">{{ err }}</p>
          <button
            type="button"
            class="btn-retry"
            (click)="retry.emit()"
          >
            Réessayer
          </button>
        </div>
      } @else if (orders().length === 0) {
        <div class="empty-box" role="status">
          <p class="empty-title">Aucune commande sur cette période</p>
          <p class="empty-desc">
            Aucune commande ne correspond aux critères sélectionnés pour ce client.
          </p>
        </div>
      } @else {
        <div class="table-wrap desktop-table">
          <table class="data-table">
            <thead>
              <tr>
                <th>Référence</th>
                <th>Date</th>
                <th class="col-right">Produits</th>
                <th class="col-right">Montant total</th>
                <th>Statut</th>
                <th class="col-actions">Action</th>
              </tr>
            </thead>
            <tbody>
              @for (ord of orders(); track ord.id) {
                <tr [class.row--cancelled]="isCancelled(ord.status)">
                  <td class="cell-nowrap cell-bold">
                    <a [routerLink]="orderLink(ord)" class="ref-link">
                      {{ ord.reference }}
                    </a>
                  </td>
                  <td class="cell-nowrap">{{ formatDate(ord.created_at) }}</td>
                  <td class="col-right cell-nowrap">{{ ord.lines_count }}</td>
                  <td class="col-right cell-nowrap cell-bold">
                    {{ formatFcfa(ord.total_paid) }}
                  </td>
                  <td class="cell-nowrap">
                    @if (isCancelled(ord.status)) {
                      <span class="status-pill status-pill--cancelled">Annulée</span>
                    } @else {
                      <span class="status-pill status-pill--validated">
                        {{ ord.status || 'VALIDATED' }}
                      </span>
                    }
                    @if (ord.payment_status) {
                      <span class="payment-tag">{{ ord.payment_status }}</span>
                    }
                  </td>
                  <td class="col-actions cell-nowrap">
                    <a [routerLink]="orderLink(ord)" class="btn-detail">
                      Consulter
                    </a>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="mobile-cards">
          @for (ord of orders(); track ord.id) {
            <article class="mobile-order-card" [class.row--cancelled]="isCancelled(ord.status)">
              <div class="mobile-order-card__top">
                <div>
                  <a [routerLink]="orderLink(ord)" class="ref-link cell-bold">
                    {{ ord.reference }}
                  </a>
                  <div class="mobile-date">{{ formatDate(ord.created_at) }}</div>
                </div>
                @if (isCancelled(ord.status)) {
                  <span class="status-pill status-pill--cancelled">Annulée</span>
                } @else {
                  <span class="status-pill status-pill--validated">
                    {{ ord.status || 'VALIDATED' }}
                  </span>
                }
              </div>

              <div class="mobile-order-card__mid">
                <span><strong>{{ ord.lines_count }}</strong> produit(s)</span>
                <strong class="mobile-amount">{{ formatFcfa(ord.total_paid) }}</strong>
              </div>

              <div class="mobile-order-card__foot">
                <span class="payment-tag">{{ ord.payment_status || '—' }}</span>
                <a [routerLink]="orderLink(ord)" class="btn-detail">
                  Consulter
                </a>
              </div>
            </article>
          }
        </div>

        @if (totalPages() > 1) {
          <nav class="pagination-bar" aria-label="Pagination de l’historique des commandes">
            <span class="pagination-info">
              Page <strong>{{ page() }}</strong> sur <strong>{{ totalPages() }}</strong>
              ({{ totalCount() }} {{ totalCount() > 1 ? 'commandes' : 'commande' }})
            </span>
            <div class="pagination-actions">
              <button
                type="button"
                class="btn-page"
                [disabled]="page() <= 1 || loading()"
                (click)="pageChange.emit(page() - 1)"
              >
                Précédent
              </button>
              <button
                type="button"
                class="btn-page"
                [disabled]="page() >= totalPages() || loading()"
                (click)="pageChange.emit(page() + 1)"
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
    .orders-history-block {
      display: flex;
      flex-direction: column;
      gap: 0.8rem;
      padding-top: 0.35rem;
    }

    .block-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .block-title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .block-subtitle {
      margin: 0.15rem 0 0;
      font-size: 0.82rem;
      color: #64748b;
    }

    .ordering-control {
      display: flex;
      align-items: center;
      gap: 0.45rem;
    }

    .ordering-label {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
    }

    .ordering-select {
      padding: 0.42rem 0.65rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0f172a;
      font-size: 0.82rem;
    }

    .table-wrap {
      overflow-x: auto;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      background: #ffffff;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.86rem;
    }

    .data-table th {
      padding: 0.65rem 0.75rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }

    .data-table td {
      padding: 0.68rem 0.75rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: middle;
    }

    .data-table tr:last-child td {
      border-bottom: none;
    }

    .row--cancelled {
      background: #fffafa;
    }

    .col-right {
      text-align: right;
    }

    .col-actions {
      text-align: right;
    }

    .cell-nowrap {
      white-space: nowrap;
    }

    .cell-bold {
      font-weight: 700;
    }

    .ref-link {
      color: var(--jd-navy, #0a2a66);
      text-decoration: none;
    }

    .ref-link:hover {
      color: #1d4ed8;
      text-decoration: underline;
    }

    .status-pill {
      display: inline-block;
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .status-pill--validated {
      background: #dcfce7;
      color: #166534;
    }

    .status-pill--cancelled {
      background: #fee2e2;
      color: #b91c1c;
      border: 1px solid #fca5a5;
    }

    .payment-tag {
      display: inline-block;
      margin-left: 0.35rem;
      padding: 0.14rem 0.45rem;
      border-radius: 6px;
      background: #f1f5f9;
      color: #475569;
      font-size: 0.72rem;
      font-weight: 600;
    }

    .btn-detail {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.35rem 0.7rem;
      border-radius: 7px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
      text-decoration: none;
    }

    .btn-detail:hover {
      background: #eff6ff;
      border-color: #93c5fd;
    }

    .mobile-cards {
      display: none;
      flex-direction: column;
      gap: 0.65rem;
    }

    .mobile-order-card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      background: #f8fafc;
      padding: 0.8rem 0.9rem;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
    }

    .mobile-order-card__top,
    .mobile-order-card__mid,
    .mobile-order-card__foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .mobile-date {
      font-size: 0.78rem;
      color: #64748b;
      margin-top: 0.15rem;
    }

    .mobile-amount {
      color: #0a2a66;
      font-size: 0.9rem;
    }

    .pagination-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding-top: 0.25rem;
    }

    .pagination-info {
      font-size: 0.82rem;
      color: #475569;
    }

    .pagination-actions {
      display: flex;
      gap: 0.5rem;
    }

    .btn-page {
      padding: 0.4rem 0.75rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-page:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .btn-retry {
      padding: 0.4rem 0.8rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .empty-box,
    .state-box {
      border: 1px dashed #cbd5e1;
      border-radius: 10px;
      background: #f8fafc;
      padding: 1rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.35rem;
    }

    .state-box--error {
      border-style: solid;
      border-color: #fecaca;
      background: #fffafa;
    }

    .empty-title {
      margin: 0;
      font-size: 0.88rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .empty-desc,
    .state-text {
      margin: 0;
      font-size: 0.83rem;
      color: #64748b;
    }

    .spinner {
      width: 20px;
      height: 20px;
      border: 2.5px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    @media (max-width: 767px) {
      .desktop-table {
        display: none;
      }

      .mobile-cards {
        display: flex;
      }

      .ordering-control {
        width: 100%;
        justify-content: space-between;
      }
    }
  `],
})
export class CustomerOrdersHistoryComponent {
  readonly orders = input<ReadonlyArray<CustomerOrderHistoryItem>>([]);
  readonly totalCount = input<number>(0);
  readonly page = input<number>(1);
  readonly pageSize = input<number>(20);
  readonly ordering = input<CustomerOrderOrdering>('-created_at');
  readonly loading = input<boolean>(false);
  readonly errorMsg = input<string | null>(null);
  readonly hiddenForPermission = input<boolean>(false);

  readonly pageChange = output<number>();
  readonly orderingChange = output<CustomerOrderOrdering>();
  readonly retry = output<void>();

  protected readonly formatDate = formatDoualaDateTime;
  protected readonly formatFcfa = formatFcfaAmount;
  protected readonly isCancelled = isCancelledStatus;

  protected readonly totalPages = computed<number>(() => {
    const size = Math.max(1, this.pageSize());
    return Math.max(1, Math.ceil(this.totalCount() / size));
  });

  protected orderLink(item: CustomerOrderHistoryItem): string[] {
    return resolveOrderRoute(item);
  }
}
