import { Component, computed, input } from '@angular/core';

import { formatFcfaAmount } from './customer-statistics-dates';
import { CustomerProductFormat, CustomerTopProduct } from './customer-statistics.model';

function resolveFormatBadgeClass(item: CustomerTopProduct): string {
  const fmt: CustomerProductFormat = item.format;
  const labelLower = (item.format_label || '').toLowerCase();

  if (labelLower.includes('carton')) {
    return 'format-badge--carton';
  }
  switch (fmt) {
    case 'PACK':
      return 'format-badge--pack';
    case 'HALF':
      return 'format-badge--half';
    case 'UNIT':
      return 'format-badge--unit';
    default:
      return 'format-badge--pack';
  }
}

@Component({
  selector: 'app-customer-top-products',
  template: `
    <section class="top-products-block" aria-labelledby="customer-top-products-title">
      <div class="block-head">
        <div>
          <h3 id="customer-top-products-title" class="block-title">
            Produits les plus commandés
          </h3>
          <p class="block-subtitle">
            Classement par quantité en conditionnements (snapshots appliqués, 10 maximum).
          </p>
        </div>
        <span class="block-count">
          {{ items().length }} {{ items().length > 1 ? 'lignes' : 'ligne' }}
        </span>
      </div>

      @if (loading()) {
        <div class="state-box state-box--compact" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-text">Chargement des produits les plus commandés…</p>
        </div>
      } @else if (hiddenForPermission()) {
        <div class="state-box state-box--compact" role="status">
          <p class="state-text">
            Détails des produits non disponibles avec vos permissions actuelles.
          </p>
        </div>
      } @else if (items().length === 0) {
        <div class="empty-box" role="status">
          <p class="empty-title">Aucun produit commandé sur cette période</p>
          <p class="empty-desc">
            Les produits apparaîtront ici dès qu’une commande validée sera enregistrée.
          </p>
        </div>
      } @else {
        <div class="table-wrap desktop-table">
          <table class="data-table">
            <thead>
              <tr>
                <th>Produit</th>
                <th>Marque</th>
                <th>Conditionnement</th>
                <th class="col-right">Quantité</th>
                <th class="col-right">Montant généré</th>
                <th class="col-right">Commandes</th>
              </tr>
            </thead>
            <tbody>
              @for (item of items(); track trackRow(item)) {
                <tr>
                  <td>
                    <div class="product-name">{{ item.product_name }}</div>
                    <div class="product-ref">{{ item.product_reference }}</div>
                  </td>
                  <td class="cell-nowrap">{{ item.brand_name || '—' }}</td>
                  <td class="cell-nowrap">
                    <span class="format-badge" [class]="badgeClass(item)">
                      {{ item.format_label || item.format }}
                    </span>
                    @if (item.units_per_pack_snapshot > 0) {
                      <span class="pack-hint">({{ item.units_per_pack_snapshot }} u.)</span>
                    }
                  </td>
                  <td class="col-right cell-nowrap cell-bold">
                    {{ item.quantity }} {{ formatUnitWord(item) }}
                  </td>
                  <td class="col-right cell-nowrap cell-bold cell-blue">
                    {{ formatFcfa(item.amount_fcfa) }}
                  </td>
                  <td class="col-right cell-nowrap">
                    {{ item.order_count }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="mobile-cards">
          @for (item of items(); track trackRow(item)) {
            <article class="mobile-item-card">
              <div class="mobile-item-card__top">
                <div>
                  <div class="product-name">{{ item.product_name }}</div>
                  <div class="product-ref">
                    {{ item.product_reference }}
                    @if (item.brand_name) {
                      · {{ item.brand_name }}
                    }
                  </div>
                </div>
                <span class="format-badge" [class]="badgeClass(item)">
                  {{ item.format_label || item.format }}
                </span>
              </div>

              <div class="mobile-metrics">
                <div class="metric-cell">
                  <span class="metric-cell__label">Quantité</span>
                  <strong class="metric-cell__val">
                    {{ item.quantity }} {{ formatUnitWord(item) }}
                  </strong>
                </div>
                <div class="metric-cell">
                  <span class="metric-cell__label">Montant généré</span>
                  <strong class="metric-cell__val metric-cell__val--blue">
                    {{ formatFcfa(item.amount_fcfa) }}
                  </strong>
                </div>
                <div class="metric-cell">
                  <span class="metric-cell__label">Commandes</span>
                  <strong class="metric-cell__val">{{ item.order_count }}</strong>
                </div>
              </div>
            </article>
          }
        </div>
      }
    </section>
  `,
  styles: [`
    .top-products-block {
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

    .block-count {
      font-size: 0.8rem;
      font-weight: 600;
      color: #64748b;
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

    .col-right {
      text-align: right;
    }

    .cell-nowrap {
      white-space: nowrap;
    }

    .cell-bold {
      font-weight: 700;
    }

    .cell-blue {
      color: #1d4ed8;
    }

    .product-name {
      font-weight: 700;
      color: #0f172a;
    }

    .product-ref {
      font-size: 0.78rem;
      color: #64748b;
    }

    .pack-hint {
      font-size: 0.76rem;
      color: #64748b;
      margin-left: 0.25rem;
    }

    .format-badge {
      display: inline-block;
      padding: 0.2rem 0.58rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .format-badge--pack {
      background: #eff6ff;
      color: #0a2a66;
      border: 1px solid #bfdbfe;
    }

    .format-badge--half {
      background: #fff7ed;
      color: #c2410c;
      border: 1px solid #fed7aa;
    }

    .format-badge--unit {
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #cbd5e1;
    }

    .format-badge--carton {
      background: #ecfeff;
      color: #0e7490;
      border: 1px solid #a5f3fc;
    }

    .mobile-cards {
      display: none;
      flex-direction: column;
      gap: 0.65rem;
    }

    .mobile-item-card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      background: #f8fafc;
      padding: 0.8rem 0.9rem;
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .mobile-item-card__top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .mobile-metrics {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.5rem;
      padding-top: 0.45rem;
      border-top: 1px solid #e2e8f0;
    }

    .metric-cell {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }

    .metric-cell__label {
      font-size: 0.72rem;
      color: #64748b;
    }

    .metric-cell__val {
      font-size: 0.84rem;
      color: #0f172a;
    }

    .metric-cell__val--blue {
      color: #1d4ed8;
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

      .mobile-metrics {
        grid-template-columns: 1fr;
      }
    }
  `],
})
export class CustomerTopProductsComponent {
  readonly items = input<ReadonlyArray<CustomerTopProduct>>([]);
  readonly loading = input<boolean>(false);
  readonly hiddenForPermission = input<boolean>(false);

  protected readonly formatFcfa = formatFcfaAmount;

  protected readonly hasItems = computed<boolean>(() => this.items().length > 0);

  protected trackRow(item: CustomerTopProduct): string {
    return `${item.product_id}-${item.format}-${item.units_per_pack_snapshot}`;
  }

  protected badgeClass(item: CustomerTopProduct): string {
    return resolveFormatBadgeClass(item);
  }

  protected formatUnitWord(item: CustomerTopProduct): string {
    const label = (item.format_label || '').trim();
    if (!label) return item.format;
    const lower = label.toLowerCase();
    if (lower === 'bouteille' && item.quantity > 1) return 'bouteilles';
    if (lower === 'casier' && item.quantity > 1) return 'casiers';
    if (lower === 'carton' && item.quantity > 1) return 'cartons';
    if (lower === 'demi-casier' && item.quantity > 1) return 'demi-casiers';
    return label.toLowerCase();
  }
}
