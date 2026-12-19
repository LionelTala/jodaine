import {ChangeDetectionStrategy, 
  Component, 
  OnInit, 
  computed, 
  inject, 
  signal, input} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import {
  CASH_EXPENSE_CATEGORY_OPTIONS,
  CASH_PAYMENT_METHOD_OPTIONS,
  CashMovement,
  CashApiService,
  formatCashDateTime,
  formatCashDecimal,
} from '../../core/cash/cash.api';
import { ApiError } from '../../core/orders/orders.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { PageHeaderComponent } from '../../shared/page-header';

// --- GESTION DES DATES ---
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
// --- FIN GESTION DES DATES ---

function parseDecimalToScaled(raw: string | number | null | undefined, scale = 2): bigint {
  if (raw === null || raw === undefined) return 0n;
  const normalized = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) return 0n;
  const negative = normalized.startsWith('-');
  const unsigned = normalized.replace(/^[+-]/, '');
  const [intPart, fracPart = ''] = unsigned.split('.');
  const padded = (fracPart + '0'.repeat(scale)).slice(0, scale);
  const digits = `${intPart || '0'}${padded}`.replace(/^0+(?=\d)/, '') || '0';
  const val = BigInt(digits);
  return negative ? -val : val;
}

function formatScaled(scaled: bigint, scale = 2): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = 10n ** BigInt(scale);
  const intPart = abs / factor;
  const fracPart = (abs % factor).toString().padStart(scale, '0').replace(/0+$/, '');
  const grouped = intPart.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const prefix = negative ? '-' : '';
  return fracPart ? `${prefix}${grouped},${fracPart}` : `${prefix}${grouped}`;
}

@Component({
  selector: 'app-cash-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="jd-cash-page">
      <app-page-header
        title="Caisse · Tableau de bord"
        subtitle="Suivi du solde global, des entrées, des dépenses et des dernières opérations."
      >
        <div actions class="jd-header-actions">
          @if (showDepotSelector()) {
            <div class="depot-selector">
              <label class="depot-selector__label" for="dash-depot">Dépôt</label>
              <select
                id="dash-depot"
                class="depot-selector__select"
                [value]="currentDepotId() ?? ''"
                (change)="onDepotChange($event)"
              >
                <option value="">— Sélectionner —</option>
                @for (d of depots(); track d.id) {
                  <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
                }
              </select>
            </div>
          } @else if (auth.user()?.depot; as empDepot) {
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          }
          <a routerLink="/caisse/operations" class="jd-btn-secondary">
            Liste des opérations
          </a>
          @if (canManage()) {
            <a
              routerLink="/caisse/operations"
              [queryParams]="{ action: 'in' }"
              class="jd-btn-secondary"
            >
              + Nouvelle entrée
            </a>
            <a
              routerLink="/caisse/operations"
              [queryParams]="{ action: 'out' }"
              class="jd-btn-primary"
            >
              + Nouvelle dépense
            </a>
          }
        </div>
      </app-page-header>

      <!-- SÉLECTEUR DE PÉRIODE -->
      <section class="jd-filters-bar" aria-label="Filtre de période">
        <div class="jd-field jd-field--period">
          <label class="jd-label" for="dash-preset">Période d'affichage</label>
          <select
            id="dash-preset"
            class="jd-control"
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

        @if (datePreset() === 'custom') {
          <div class="jd-field">
            <label class="jd-label" for="dash-from">Du</label>
            <input
              id="dash-from"
              type="date"
              class="jd-control"
              [value]="dateFrom()"
              (change)="onDateChange('from', $event)"
            />
          </div>
          <div class="jd-field">
            <label class="jd-label" for="dash-to">Au</label>
            <input
              id="dash-to"
              type="date"
              class="jd-control"
              [value]="dateTo()"
              (change)="onDateChange('to', $event)"
            />
          </div>
        }
      </section>

      @if (needsDepot()) {
        <div class="jd-state-box" role="status">
          <p class="jd-state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="jd-state-desc">Utilisez le sélecteur « Dépôt » en haut de page.</p>
        </div>
      } @else if (loading()) {
        <div class="jd-state-box" role="status" aria-live="polite">
          <div class="jd-spinner" aria-hidden="true"></div>
          <p class="jd-state-title">Chargement de la caisse…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="jd-state-box jd-state-box--error" role="alert">
          <p class="jd-state-title">Impossible de charger les indicateurs de caisse</p>
          <p class="jd-state-desc">{{ err }}</p>
          <button type="button" class="jd-btn-secondary" (click)="loadDashboard()">
            Réessayer
          </button>
        </div>
      } @else {
        <div class="jd-kpi-grid">
          <!-- CARTE 1 : SOLDE (calculé par Angular sur la période sélectionnée) -->
          <article class="jd-kpi jd-kpi--featured">
            <span class="jd-kpi__label">Solde de la période</span>
            <strong class="jd-kpi__value">{{ formatAmount(summary()?.balance) }} FCFA</strong>
            <span class="jd-kpi__meta">Entrées − sorties (contre-opérations incluses)</span>
          </article>

          <article class="jd-kpi">
            <span class="jd-kpi__label">Total des entrées</span>
            <strong class="jd-kpi__value jd-text-in">{{ formatAmount(summary()?.total_in) }} FCFA</strong>
            <span class="jd-kpi__meta">{{ summary()?.count_in ?? 0 }} opération(s)</span>
          </article>

          <article class="jd-kpi">
            <span class="jd-kpi__label">Total des sorties</span>
            <strong class="jd-kpi__value jd-text-out">{{ formatAmount(summary()?.total_out) }} FCFA</strong>
            <span class="jd-kpi__meta">{{ summary()?.count_out ?? 0 }} opération(s)</span>
          </article>

          <article class="jd-kpi">
            <span class="jd-kpi__label">Résultat net</span>
            <strong class="jd-kpi__value">{{ netResultFormatted() }} FCFA</strong>
            <span class="jd-kpi__meta">{{ totalOperationsCount() }} mouvement(s) au total</span>
          </article>
        </div>

        <div class="jd-split-grid">
          <section class="jd-card" aria-labelledby="in-method-title">
            <div class="jd-card__head">
              <h2 id="in-method-title" class="jd-card__title">Entrées par moyen de paiement</h2>
            </div>
            @if (inByPaymentMethod().length === 0) {
              <p class="jd-empty">Aucune entrée enregistrée.</p>
            } @else {
              <ul class="jd-list">
                @for (row of inByPaymentMethod(); track row.label) {
                  <li class="jd-list__item">
                    <span class="jd-list__label">{{ row.label }}</span>
                    <strong class="jd-list__val jd-text-in">{{ row.amountFormatted }} FCFA</strong>
                  </li>
                }
              </ul>
            }
          </section>

          <section class="jd-card" aria-labelledby="out-cat-title">
            <div class="jd-card__head">
              <h2 id="out-cat-title" class="jd-card__title">Dépenses par catégorie</h2>
            </div>
            @if (outByCategory().length === 0) {
              <p class="jd-empty">Aucune dépense enregistrée.</p>
            } @else {
              <ul class="jd-list">
                @for (row of outByCategory(); track row.label) {
                  <li class="jd-list__item">
                    <span class="jd-list__label">{{ row.label }}</span>
                    <strong class="jd-list__val jd-text-out">{{ row.amountFormatted }} FCFA</strong>
                  </li>
                }
              </ul>
            }
          </section>
        </div>

        <section class="jd-card" aria-labelledby="recent-ops-title">
          <div class="jd-card__head jd-card__head--between">
            <h2 id="recent-ops-title" class="jd-card__title">Dernières opérations</h2>
            <a routerLink="/caisse/operations" class="jd-link-action">Voir tout l'historique →</a>
          </div>

          @if (recentMovements().length === 0) {
            <p class="jd-empty">Aucune opération enregistrée sur cette période.</p>
          } @else {
            <div class="jd-table-wrap">
              <table class="jd-table">
                <thead>
                  <tr>
                    <th>Référence</th>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Description</th>
                    <th>Moyen</th>
                    <th class="jd-th-right">Montant</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  @for (mv of recentMovements(); track mv.id) {
                    <tr>
                      <td class="jd-td-ref">
                        <a [routerLink]="['/caisse/operations', mv.id]">{{ mv.reference }}</a>
                      </td>
                      <td class="jd-nowrap">{{ formatDate(mv.created_at) }}</td>
                      <td class="jd-nowrap">
                        <span
                          class="jd-pill"
                          [class.jd-pill--in]="mv.direction === 'IN'"
                          [class.jd-pill--out]="mv.direction === 'OUT'"
                        >
                          {{ mv.direction_label }}
                        </span>
                      </td>
                      <td>{{ mv.description || '—' }}</td>
                      <td class="jd-nowrap">{{ mv.payment_method_label }}</td>
                      <td
                        class="jd-td-right jd-nowrap jd-td-bold"
                        [class.jd-text-in]="mv.direction === 'IN'"
                        [class.jd-text-out]="mv.direction === 'OUT'"
                      >
                        {{ mv.direction === 'IN' ? '+' : '-' }}{{ formatAmount(mv.amount) }} FCFA
                      </td>
                      <td class="jd-nowrap">
                        @if (mv.is_cancelled) {
                          <span class="jd-badge jd-badge--cancel">Annulée</span>
                        } @else if (mv.is_counter_operation) {
                          <span class="jd-badge jd-badge--counter">Contre-opération</span>
                        } @else {
                          <span class="jd-badge jd-badge--valid">Validée</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      }
    </section>
  `,
  styles: [`
    .jd-cash-page {
      display: flex;
      flex-direction: column;
      gap: 1.35rem;
      background: #f8fafc;
      padding: 0.25rem 0 1rem;
    }

    .jd-header-actions {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      flex-wrap: wrap;
    }

    .depot-selector {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
    }

    .depot-selector__label {
      font-size: 0.78rem;
      font-weight: 600;
      color: #0a2a66;
    }

    .depot-selector__select {
      box-sizing: border-box;
      padding: 0.45rem 0.6rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.85rem;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.5rem 0.7rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }

    .jd-btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.56rem 1.05rem;
      border-radius: 8px;
      border: 1px solid #ea580c;
      background: #ea580c;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.86rem;
      text-decoration: none;
      box-shadow: 0 2px 6px rgba(234, 88, 12, 0.2);
    }

    .jd-btn-primary:hover {
      background: #c2410c;
      border-color: #c2410c;
    }

    .jd-btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.54rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0a2a66;
      font-weight: 600;
      font-size: 0.86rem;
      text-decoration: none;
      cursor: pointer;
    }

    .jd-btn-secondary:hover {
      border-color: #1d4ed8;
      background: #eff6ff;
    }

    .jd-filters-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.85rem 1rem;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.9rem 1.15rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .jd-field {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      min-width: 0;
    }

    .jd-field--period {
      min-width: 15rem;
    }

    .jd-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: #0a2a66;
    }

    .jd-control {
      box-sizing: border-box;
      padding: 0.48rem 0.65rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.85rem;
    }

    .jd-kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 1rem;
    }

    .jd-kpi {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.15rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .jd-kpi--featured {
      border-color: #1d4ed8;
      border-left: 4px solid #0a2a66;
    }

    .jd-kpi__label {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #64748b;
    }

    .jd-kpi__value {
      font-size: 1.38rem;
      font-weight: 800;
      color: #0a2a66;
      line-height: 1.2;
    }

    .jd-kpi__meta {
      font-size: 0.78rem;
      color: #64748b;
    }

    .jd-text-in {
      color: #15803d !important;
    }

    .jd-text-out {
      color: #b91c1c !important;
    }

    .jd-split-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.15rem;
    }

    .jd-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.2rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .jd-card__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .jd-card__title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .jd-link-action {
      font-size: 0.84rem;
      font-weight: 700;
      color: #1d4ed8;
      text-decoration: none;
    }

    .jd-link-action:hover {
      text-decoration: underline;
    }

    .jd-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .jd-list__item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.6rem 0.8rem;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #eef2f6;
      font-size: 0.87rem;
    }

    .jd-list__label {
      color: #1e293b;
      font-weight: 500;
    }

    .jd-list__val {
      font-weight: 700;
    }

    .jd-empty {
      margin: 0;
      font-size: 0.86rem;
      color: #64748b;
    }

    .jd-table-wrap {
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }

    .jd-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.86rem;
    }

    .jd-table th {
      padding: 0.72rem 0.8rem;
      background: #f8fafc;
      color: #0a2a66;
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }

    .jd-table td {
      padding: 0.72rem 0.8rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: middle;
    }

    .jd-td-ref a {
      font-weight: 700;
      color: #0a2a66;
      text-decoration: none;
    }

    .jd-td-ref a:hover {
      color: #1d4ed8;
      text-decoration: underline;
    }

    .jd-nowrap {
      white-space: nowrap;
    }

    .jd-td-bold {
      font-weight: 700;
    }

    .jd-th-right,
    .jd-td-right {
      text-align: right;
    }

    .jd-pill,
    .jd-badge {
      display: inline-block;
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 700;
    }

    .jd-pill--in {
      background: #dcfce7;
      color: #166534;
    }

    .jd-pill--out {
      background: #fee2e2;
      color: #991b1b;
    }

    .jd-badge--valid {
      background: #eff6ff;
      color: #1d4ed8;
    }

    .jd-badge--cancel {
      background: #fef2f2;
      color: #b91c1c;
    }

    .jd-badge--counter {
      background: #fff7ed;
      color: #c2410c;
    }

    .jd-state-box {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 2.2rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
    }

    .jd-state-box--error {
      border-color: #fecaca;
      background: #fffafa;
    }

    .jd-state-title {
      margin: 0;
      font-weight: 700;
      font-size: 1rem;
      color: #0a2a66;
    }

    .jd-state-desc {
      margin: 0;
      max-width: 480px;
      font-size: 0.88rem;
      color: #64748b;
    }

    .jd-spinner {
      width: 24px;
      height: 24px;
      border: 3px solid #e2e8f0;
      border-top-color: #ea580c;
      border-radius: 999px;
      animation: jd-spin 0.75s linear infinite;
    }

    @keyframes jd-spin {
      to {
        transform: rotate(360deg);
      }
    }

    @media (max-width: 1024px) {
      .jd-kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 768px) {
      .jd-kpi-grid,
      .jd-split-grid {
        grid-template-columns: 1fr;
      }

      .jd-header-actions {
        width: 100%;
      }

      .jd-header-actions .jd-btn-primary,
      .jd-header-actions .jd-btn-secondary {
        flex: 1 1 auto;
      }

      .jd-kpi__value {
        font-size: 1.2rem;
      }
    }
  `],
})
export class CashDashboardComponent implements OnInit {

  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depots = signal<Depot[]>([]);
  private readonly _currentDepotId = signal<number | null>(null);
  protected readonly currentDepotId = this._currentDepotId.asReadonly();
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this._currentDepotId() === null,
  );
  readonly depotId = input<number | null>(null);
  private readonly cashApi = inject(CashApiService);

  protected readonly formatAmount = formatCashDecimal;
  protected readonly formatDate = formatCashDateTime;
  protected readonly canManage = computed<boolean>(() =>
    this.auth.hasPermission('cash.manage'),
  );

  protected readonly datePreset = signal<DatePreset>('today');
  protected readonly dateFrom = signal<string>(getTodayStr());
  protected readonly dateTo = signal<string>(getTodayStr());

  // On calcule le résumé nous-mêmes à partir des mouvements de la période
  protected readonly summary = signal<{ total_in: string, total_out: string, balance: string, count_in: number, count_out: number } | null>(null);
  
  // On garde tous les mouvements (jusqu'à 100) pour les graphiques et le tableau
  protected readonly movementsSample = signal<CashMovement[]>([]);
  
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly totalOperationsCount = computed<number>(() => {
    const s = this.summary();
    if (!s) return 0;
    return (s.count_in ?? 0) + (s.count_out ?? 0);
  });

  protected readonly netResultFormatted = computed<string>(() => {
    const s = this.summary();
    if (!s) return '0';
    const inScaled = parseDecimalToScaled(s.total_in, 2);
    const outScaled = parseDecimalToScaled(s.total_out, 2);
    return formatScaled(inScaled - outScaled, 2);
  });

  protected readonly recentMovements = computed<CashMovement[]>(() =>
    this.movementsSample().slice(0, 10),
  );

  protected readonly inByPaymentMethod = computed<
    Array<{ label: string; amountFormatted: string }>
  >(() => {
    const totals = new Map<string, { label: string; scaled: bigint }>();
    for (const opt of CASH_PAYMENT_METHOD_OPTIONS) {
      totals.set(opt.value, { label: opt.label, scaled: 0n });
    }
    for (const mv of this.movementsSample()) {
      if (mv.direction !== 'IN') continue;
      const key = mv.payment_method;
      const current = totals.get(key) ?? {
        label: mv.payment_method_label || key,
        scaled: 0n,
      };
      current.scaled += parseDecimalToScaled(mv.amount, 2);
      totals.set(key, current);
    }
    return Array.from(totals.values())
      .filter((r) => r.scaled !== 0n)
      .map((r) => ({
        label: r.label,
        amountFormatted: formatScaled(r.scaled, 2),
      }));
  });

  protected readonly outByCategory = computed<
    Array<{ label: string; amountFormatted: string }>
  >(() => {
    const totals = new Map<string, { label: string; scaled: bigint }>();
    for (const opt of CASH_EXPENSE_CATEGORY_OPTIONS) {
      totals.set(opt.value, { label: opt.label, scaled: 0n });
    }
    for (const mv of this.movementsSample()) {
      if (mv.direction !== 'OUT') continue;
      const key = mv.expense_category ?? 'AUTRES_DEPENSES';
      const label =
        mv.expense_category_label ||
        CASH_EXPENSE_CATEGORY_OPTIONS.find((c) => c.value === key)?.label ||
        key;
      const current = totals.get(key) ?? { label, scaled: 0n };
      current.scaled += parseDecimalToScaled(mv.amount, 2);
      totals.set(key, current);
    }
    return Array.from(totals.values())
      .filter((r) => r.scaled !== 0n)
      .map((r) => ({
        label: r.label,
        amountFormatted: formatScaled(r.scaled, 2),
      }));
  });

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.route.queryParamMap.subscribe((qp) => {
      const raw = qp.get('depot');
      const parsed = raw ? Number.parseInt(raw, 10) : NaN;
      const next = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      this._currentDepotId.set(next);
      if (this.needsDepot()) {
        this.summary.set(null);
        this.movementsSample.set([]);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }
      this.loadDashboard();
    });
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this._currentDepotId.set(valid);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { depot: valid, page: null },
      queryParamsHandling: 'merge',
    });
  }

  protected onPresetChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as DatePreset;
    this.datePreset.set(val);
    
    if (val !== 'custom') {
      const { from, to } = computeDateRange(val);
      this.dateFrom.set(from);
      this.dateTo.set(to);
    }
    
    this.loadDashboard();
  }

  protected onDateChange(type: 'from' | 'to', event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    if (type === 'from') this.dateFrom.set(val);
    else this.dateTo.set(val);
    this.loadDashboard();
  }

  protected loadDashboard(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    // On fait UN SEUL appel à l'API pour récupérer les mouvements de la période
    if (this.needsDepot()) return;

    this.cashApi
      .listMovements({ 
        date_from: this.dateFrom(), 
        date_to: this.dateTo(),
        ordering: '-created_at', 
        page: 1, 
        page_size: 100 
      }, this._currentDepotId())
      .subscribe({
        next: (res) => {
          const movements = res.results ?? [];
          this.movementsSample.set(movements);

          // On calcule les totaux nous-mêmes avec Angular !
          let totalIn = 0n;
          let totalOut = 0n;
          let countIn = 0;
          let countOut = 0;

          for (const mv of movements) {
            const amt = parseDecimalToScaled(mv.amount, 2);
            if (mv.direction === 'IN') {
              totalIn += amt;
              countIn++;
            } else if (mv.direction === 'OUT') {
              totalOut += amt;
              countOut++;
            }
          }

          const balance = totalIn - totalOut;

          this.summary.set({
            total_in: formatScaled(totalIn, 2),
            total_out: formatScaled(totalOut, 2),
            balance: formatScaled(balance, 2),
            count_in: countIn,
            count_out: countOut,
          });

          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.errorMsg.set(
            err?.message || 'Erreur lors du chargement des opérations récentes.'
          );
          this.loading.set(false);
        },
      });
  }
}








