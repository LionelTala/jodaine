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
import { Subscription } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  CASH_EXPENSE_CATEGORY_OPTIONS,
  CashApiService,
  CashDirection,
  CashExpenseCategory,
  CashMovement,
  CashMovementsQuery,
  CashOrderingField,
  formatCashDateTime,
  formatCashDecimal,
  isDepotMissing,
} from '../../core/cash/cash.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ApiError } from '../../core/orders/orders.api';
import { PageHeaderComponent } from '../../shared/page-header';
import { CashCancelModalComponent } from './cash-cancel-modal';
import { CashMovementFormComponent } from './cash-movement-form';
import { CashReportSectionComponent } from './cash-report-section';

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
      to: lastDay.toISOString().split('T')[0],
    };
  }

  if (preset === 'this_year') {
    const firstDay = new Date(today.getFullYear(), 0, 1);
    return { from: firstDay.toISOString().split('T')[0], to: todayStr };
  }

  return { from: todayStr, to: todayStr };
}

@Component({
  selector: 'app-cash-operations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PageHeaderComponent,
    CashMovementFormComponent,
    CashCancelModalComponent,
    CashReportSectionComponent,
  ],
  template: `
    <section class="cash-ops-page">
      <app-page-header
        title="Liste des opérations de caisse"
        subtitle="Filtrez, consultez et suivez les mouvements de caisse en lecture immuable."
      >
        <div actions class="header-actions">
          @if (showDepotSelector()) {
            <div class="depot-selector">
              <label class="depot-selector__label" for="cash-depot">Dépôt</label>
              <select
                id="cash-depot"
                class="depot-selector__select"
                [value]="depotId() ?? ''"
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
          <a routerLink="/caisse" class="btn-secondary">Tableau de bord</a>
          <button
            type="button"
            class="btn-secondary"
            (click)="toggleReportSection()"
          >
            {{ showReportSection() ? 'Masquer Rapports PDF' : 'Rapports PDF' }}
          </button>
          @if (canManage()) {
            <button
              type="button"
              class="btn-secondary"
              (click)="openForm('IN')"
            >
              + Nouvelle entrée
            </button>
            <button
              type="button"
              class="btn-primary-orange"
              (click)="openForm('OUT')"
            >
              + Nouvelle dépense
            </button>
          }
        </div>
      </app-page-header>

      <section class="filters-card" aria-label="Filtres des opérations">
        <div class="filters-grid">
          <div class="field field--span2">
            <label class="label" for="cash-f-preset">Période</label>
            <select
              id="cash-f-preset"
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

          @if (datePreset() === 'custom') {
            <div class="field">
              <label class="label" for="cash-f-from">Date début</label>
              <input
                id="cash-f-from"
                type="date"
                class="input"
                [value]="dateFrom()"
                (change)="onDateChange('from', $event)"
              />
            </div>

            <div class="field">
              <label class="label" for="cash-f-to">Date fin</label>
              <input
                id="cash-f-to"
                type="date"
                class="input"
                [value]="dateTo()"
                (change)="onDateChange('to', $event)"
              />
            </div>
          }

          <div class="field">
            <label class="label" for="cash-f-direction">Sens</label>
            <select
              id="cash-f-direction"
              class="select"
              [value]="direction()"
              (change)="onFilterSelect('direction', $event)"
            >
              <option value="">Toutes les opérations</option>
              <option value="IN">Entrées</option>
              <option value="OUT">Sorties</option>
            </select>
          </div>





          <div class="field">
            <label class="label" for="cash-f-category">Catégorie (dépense)</label>
            <select
              id="cash-f-category"
              class="select"
              [value]="expenseCategory()"
              (change)="onFilterSelect('expense_category', $event)"
            >
              <option value="">Toutes catégories</option>
              @for (c of expenseCategories; track c.value) {
                <option [value]="c.value">{{ c.label }}</option>
              }
            </select>
          </div>



          <div class="field">
            <label class="label" for="cash-f-ordering">Tri</label>
            <select
              id="cash-f-ordering"
              class="select"
              [value]="ordering()"
              (change)="onFilterSelect('ordering', $event)"
            >
              <option value="-created_at">Date (plus récentes)</option>
              <option value="created_at">Date (plus anciennes)</option>
              <option value="-amount">Montant (décroissant)</option>
              <option value="amount">Montant (croissant)</option>
              <option value="reference">Référence (A → Z)</option>
              <option value="-reference">Référence (Z → A)</option>
            </select>
          </div>

          <div class="field field--span2">
            <label class="label" for="cash-f-search">Recherche</label>
            <input
              id="cash-f-search"
              type="search"
              class="input"
              placeholder="Référence (CAI-...) ou mots dans la description..."
              [value]="search()"
              (input)="onFilterInput('search', $event)"
            />
          </div>

          <div class="field field--span2 field--actions">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="loading()"
              (click)="resetFilters()"
            >
              Réinitialiser les filtres
            </button>
          </div>
        </div>
      </section>

      @if (showReportSection()) {
        <app-cash-report-section
          [initialFilters]="activeQueryFilters()"
          [depotId]="depotId()"
          (close)="showReportSection.set(false)"
        />
      }

        @if (activeFormDirection(); as formDir) {
          <div
            class="cash-form-backdrop"
            role="dialog"
            aria-modal="true"
            [attr.aria-label]="formDir === 'IN' ? 'Nouvelle entrée en caisse' : 'Nouvelle sortie en caisse'"
            (click)="closeForm()"
          >
            <div class="cash-form-modal" (click)="$event.stopPropagation()">
              <app-cash-movement-form
                [direction]="formDir"
                [depotId]="depotId()"
                (created)="onMovementCreated($event)"
                (close)="closeForm()"
              />
            </div>
          </div>
        }

        @if (movementToCancel(); as targetMv) {
          <app-cash-cancel-modal
            [movement]="targetMv"
            [depotId]="depotId()"
            (cancelled)="onMovementCancelled($event)"
            (close)="closeCancelModal()"
          />
        }

        @if (loading()) {
          <div class="state-card" role="status" aria-live="polite">
            <div class="spinner" aria-hidden="true"></div>
            <p class="state-title">Chargement des opérations de caisse…</p>
          </div>
        } @else if (errorMsg(); as err) {
          <div class="state-card state-card--error" role="alert">
            <p class="state-title">Erreur de chargement</p>
            <p class="state-desc">{{ err }}</p>
            <button type="button" class="btn-secondary" (click)="fetchMovements(page())">
              Réessayer
            </button>
          </div>
        } @else if (movements().length === 0) {
          <div class="state-card">
            <p class="state-title">Aucune opération trouvée</p>
            <p class="state-desc">
              Aucun mouvement de caisse ne correspond aux filtres actifs.
            </p>
          </div>
        } @else {
          <div class="table-card desktop-only">
            <div class="table-wrap">
              <table class="ops-table">
                <thead>
                  <tr>
                    <th>Référence</th>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Description</th>
                    <th>Catégorie</th>
                    <th>Moyen de paiement</th>
                    <th class="col-num">Montant</th>
                    <th>Responsable</th>
                    <th>Statut</th>
                    <th class="col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (mv of movements(); track mv.id) {
                    <tr>
                      <td class="cell-ref">
                        <a [routerLink]="['/caisse/operations', mv.id]" class="ref-link">
                          {{ mv.reference }}
                        </a>
                      </td>
                      <td class="cell-nowrap">{{ formatDate(mv.created_at) }}</td>
                      <td class="cell-nowrap">
                        <span
                          class="dir-pill"
                          [class.dir-pill--in]="mv.direction === 'IN'"
                          [class.dir-pill--out]="mv.direction === 'OUT'"
                        >
                          {{ mv.direction_label }}
                        </span>
                      </td>
                      <td>
                        <div>{{ mv.description || '—' }}</div>
                        <div class="sub-meta">
                          {{ mv.origin_label }}
                          @if (mv.order) {
                            · Commande {{ mv.order.reference }}
                          }
                        </div>
                      </td>
                      <td>{{ mv.expense_category_label || '—' }}</td>
                      <td class="cell-nowrap">{{ mv.payment_method_label }}</td>
                      <td
                        class="col-num cell-nowrap cell-bold"
                        [class.amount-in]="mv.direction === 'IN'"
                        [class.amount-out]="mv.direction === 'OUT'"
                      >
                        {{ mv.direction === 'IN' ? '+' : '-' }}{{ formatAmount(mv.amount) }} FCFA
                      </td>
                      <td>{{ mv.created_by?.username || '—' }}</td>
                      <td class="cell-nowrap">
                        @if (mv.is_cancelled) {
                          <span class="badge badge--cancelled">Annulée</span>
                        } @else if (mv.is_counter_operation) {
                          <span class="badge badge--counter">Contre-opération</span>
                        } @else {
                          <span class="badge badge--valid">Validée</span>
                        }
                      </td>
                      <td class="col-actions cell-nowrap">
                        <div class="row-actions">
                          <a [routerLink]="['/caisse/operations', mv.id]" class="mini-link">
                            Détail
                          </a>
                          @if (mv.has_attachment) {
                            <a
                              [href]="attachmentUrl(mv.id)"
                              target="_blank"
                              rel="noopener noreferrer"
                              download
                              class="mini-link"
                            >
                              Justificatif
                            </a>
                          }
                          @if (canCancelMovement(mv)) {
                            <button
                              type="button"
                              class="mini-btn-danger"
                              (click)="openCancelModal(mv)"
                            >
                              Annuler
                            </button>
                          }
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>

          <div class="mobile-cards mobile-only">
            @for (mv of movements(); track mv.id) {
              <article class="op-mobile-card">
                <div class="op-mobile-card__top">
                  <strong class="cell-ref">{{ mv.reference }}</strong>
                  <span
                    class="cell-bold"
                    [class.amount-in]="mv.direction === 'IN'"
                    [class.amount-out]="mv.direction === 'OUT'"
                  >
                    {{ mv.direction === 'IN' ? '+' : '-' }}{{ formatAmount(mv.amount) }} FCFA
                  </span>
                </div>
                <div class="op-mobile-card__meta">
                  <span>{{ formatDate(mv.created_at) }}</span>
                  <span>{{ mv.payment_method_label }}</span>
                </div>
                <p class="op-mobile-card__desc">{{ mv.description || '—' }}</p>
                <div class="op-mobile-card__footer">
                  <div>
                    <span
                      class="dir-pill"
                      [class.dir-pill--in]="mv.direction === 'IN'"
                      [class.dir-pill--out]="mv.direction === 'OUT'"
                    >
                      {{ mv.direction_label }}
                    </span>
                    @if (mv.is_cancelled) {
                      <span class="badge badge--cancelled">Annulée</span>
                    } @else if (mv.is_counter_operation) {
                      <span class="badge badge--counter">Contre-opération</span>
                    } @else {
                      <span class="badge badge--valid">Validée</span>
                    }
                  </div>
                  <div class="row-actions">
                    <a [routerLink]="['/caisse/operations', mv.id]" class="mini-link">
                      Détail
                    </a>
                    @if (mv.has_attachment) {
                      <a
                        [href]="attachmentUrl(mv.id)"
                        target="_blank"
                        rel="noopener noreferrer"
                        download
                        class="mini-link"
                      >
                        Justificatif
                      </a>
                    }
                    @if (canCancelMovement(mv)) {
                      <button
                        type="button"
                        class="mini-btn-danger"
                        (click)="openCancelModal(mv)"
                      >
                        Annuler
                      </button>
                    }
                  </div>
                </div>
              </article>
            }
          </div>

          <div class="pagination-bar">
            <span class="pagination-info">
              {{ totalCount() }} opération(s) · Page {{ page() }} sur {{ totalPages() }}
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
      }
    </section>
  `,
  styles: [`
    .cash-ops-page { display: flex; flex-direction: column; gap: 1.15rem; }
    .header-actions { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .depot-selector { display: inline-flex; align-items: center; gap: 0.4rem; }
    .depot-selector__label { font-size: 0.78rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }
    .depot-selector__select {
      box-sizing: border-box; padding: 0.45rem 0.6rem; border: 1px solid #cbd5e1;
      border-radius: 8px; background: #ffffff; color: #0f172a; font-size: 0.85rem;
    }
    .depot-badge {
      display: inline-flex; align-items: center; padding: 0.5rem 0.7rem;
      border-radius: 8px; background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.82rem; font-weight: 600; color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }
    .btn-primary-orange {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 0.56rem 1rem; border-radius: 8px;
      border: 1px solid var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316); color: #ffffff;
      font-weight: 600; font-size: 0.88rem; cursor: pointer;
    }
    .btn-primary-orange:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-secondary {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 0.54rem 0.95rem; border-radius: 8px;
      border: 1px solid #cbd5e1; background: #ffffff;
      color: var(--jd-navy, #0a2a66); font-weight: 600; font-size: 0.86rem;
      text-decoration: none; cursor: pointer;
    }
    .btn-secondary:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-sm { padding: 0.4rem 0.75rem; font-size: 0.8rem; }
    .filters-card, .table-card {
      background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }
    .filters-card { padding: 1rem 1.2rem; }
    .filters-grid {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.75rem 0.9rem; align-items: end;
    }
    .field { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
    .field--span2 { grid-column: span 2; }
    .field--actions { align-items: flex-end; }
    .label { font-size: 0.78rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }
    .input, .select {
      width: 100%; box-sizing: border-box; padding: 0.48rem 0.65rem;
      border: 1px solid #cbd5e1; border-radius: 8px; background: #ffffff;
      color: #0f172a; font-size: 0.85rem;
    }
    .table-card { overflow: hidden; }
    .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
    .ops-table { width: 100%; border-collapse: collapse; text-align: left; font-size: 0.85rem; }
    .ops-table th {
      padding: 0.7rem 0.75rem; background: #f8fafc; color: var(--jd-navy, #0a2a66);
      font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0; white-space: nowrap;
    }
    .ops-table td {
      padding: 0.7rem 0.75rem; border-bottom: 1px solid #f1f5f9;
      color: #1e293b; vertical-align: middle;
    }
    .cell-ref { font-weight: 700; color: var(--jd-navy, #0a2a66); white-space: nowrap; }
    .sub-meta { font-size: 0.76rem; color: #64748b; margin-top: 0.12rem; }
    .cell-nowrap { white-space: nowrap; }
    .cell-bold { font-weight: 700; }
    .amount-in { color: #15803d; }
    .amount-out { color: #b91c1c; }
    .col-num { text-align: right; }
    .col-actions { text-align: right; }
    .dir-pill, .badge {
      display: inline-block; padding: 0.16rem 0.5rem; border-radius: 999px;
      font-size: 0.73rem; font-weight: 700; margin-right: 0.25rem;
    }
    .dir-pill--in { background: #dcfce7; color: #166534; }
    .dir-pill--out { background: #fee2e2; color: #991b1b; }
    .badge--valid { background: #eff6ff; color: var(--jd-navy, #0a2a66); }
    .badge--cancelled { background: #fef2f2; color: #b91c1c; }
    .badge--counter { background: #fff7ed; color: #9a3412; }
    .ref-link { color: var(--jd-navy, #0a2a66); font-weight: 700; text-decoration: none; }
    .ref-link:hover { text-decoration: underline; }
    .row-actions { display: inline-flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
    .mini-link {
      font-size: 0.78rem; font-weight: 600; color: var(--jd-navy, #0a2a66);
      background: #f1f5f9; padding: 0.22rem 0.55rem; border-radius: 6px;
      text-decoration: none;
    }
    .mini-btn-danger {
      font-size: 0.78rem; font-weight: 600; color: #b91c1c; background: #fef2f2;
      border: 1px solid #fecaca; padding: 0.2rem 0.55rem;
      border-radius: 6px; cursor: pointer;
    }
    .mobile-cards { display: none; flex-direction: column; gap: 0.75rem; }
    .op-mobile-card {
      background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px;
      padding: 0.85rem 1rem; display: flex; flex-direction: column; gap: 0.45rem;
    }
    .op-mobile-card__top, .op-mobile-card__meta, .op-mobile-card__footer {
      display: flex; align-items: center; justify-content: space-between;
      gap: 0.5rem; flex-wrap: wrap;
    }
    .op-mobile-card__meta { font-size: 0.78rem; color: #64748b; }
    .op-mobile-card__desc { margin: 0; font-size: 0.85rem; color: #1e293b; }
    .pagination-bar {
      display: flex; align-items: center; justify-content: space-between;
      gap: 0.75rem; padding: 0.75rem 1rem; background: #ffffff;
      border: 1px solid #e2e8f0; border-radius: 12px;
      flex-wrap: wrap; font-size: 0.84rem; color: #475569;
    }
    .pagination-btns { display: flex; gap: 0.5rem; }
    .state-card {
      background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;
      padding: 2rem 1.5rem; text-align: center; display: flex;
      flex-direction: column; align-items: center; gap: 0.65rem;
    }
    .state-card--error { border-color: #fecaca; background: #fffafa; }
    .state-title { margin: 0; font-weight: 700; font-size: 1rem; color: var(--jd-navy, #0a2a66); }
    .state-desc { margin: 0; max-width: 480px; font-size: 0.88rem; color: #64748b; }
    .spinner {
      width: 24px; height: 24px; border: 3px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316); border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .cash-form-backdrop {
      position: fixed; inset: 0; z-index: 60; display: flex;
      align-items: center; justify-content: center; padding: 1rem;
      background: rgba(15, 23, 42, 0.65); backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
    }
    .cash-form-modal {
      width: min(100%, 40rem); max-height: 92dvh; overflow-y: auto;
      background: #ffffff; border-radius: 1rem;
      box-shadow: 0 24px 48px rgba(15, 23, 42, 0.25);
    }
    @media (max-width: 960px) {
      .filters-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .field--span2 { grid-column: span 1; }
      .field--actions { align-items: stretch; }
    }
    @media (max-width: 768px) {
      .desktop-only { display: none; }
      .mobile-only { display: flex; }
      .filters-grid { grid-template-columns: 1fr; }
      .header-actions { width: 100%; }
      .header-actions .btn-primary-orange, .header-actions .btn-secondary { flex: 1 1 auto; }
      .pagination-bar { flex-direction: column; align-items: stretch; }
      .pagination-btns { justify-content: space-between; }
    }
  `],
})
export class CashOperationsComponent implements OnInit, OnDestroy {
  private readonly cashApi = inject(CashApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);



  protected readonly expenseCategories = CASH_EXPENSE_CATEGORY_OPTIONS;
  protected readonly formatAmount = formatCashDecimal;
  protected readonly formatDate = formatCashDateTime;
  protected readonly canManage = computed<boolean>(() =>
    this.auth.hasPermission('cash.manage'),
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

  protected readonly datePreset = signal<DatePreset>('today');
  protected readonly dateFrom = signal<string>(getTodayStr());
  protected readonly dateTo = signal<string>(getTodayStr());

  protected readonly movements = signal<CashMovement[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly page = signal<number>(1);
  protected readonly pageSize = 20;
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly showReportSection = signal<boolean>(false);
  protected readonly activeFormDirection = signal<CashDirection | null>(null);

  protected readonly activeQueryFilters = computed<CashMovementsQuery>(() => ({
    direction: this.direction(),
    expense_category: this.expenseCategory(),
    date_from: this.dateFrom(),
    date_to: this.dateTo(),
    search: this.search().trim(),
  }));
  protected readonly movementToCancel = signal<CashMovement | null>(null);

  protected readonly direction = signal<'' | CashDirection>('');
  protected readonly expenseCategory = signal<'' | CashExpenseCategory>('');
  protected readonly search = signal<string>('');
  protected readonly ordering = signal<CashOrderingField>('-created_at');

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize)),
  );

  private querySub: Subscription | null = null;
  private lastLoadedDepotId: number | null | undefined = undefined;

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.querySub = this.route.queryParamMap.subscribe((qp) => {
      const qDepotRaw = qp.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      const depotChanged = this.lastLoadedDepotId !== nextDepotId;
      this.depotId.set(nextDepotId);

      const dir = (qp.get('direction') ?? '') as '' | CashDirection;
      const ec = (qp.get('expense_category') ?? '') as '' | CashExpenseCategory;

      const preset = (qp.get('preset') ?? 'today') as DatePreset;
      this.datePreset.set(preset);

      if (preset === 'custom') {
        this.dateFrom.set(qp.get('date_from') ?? getTodayStr());
        this.dateTo.set(qp.get('date_to') ?? getTodayStr());
      } else {
        const { from, to } = computeDateRange(preset);
        this.dateFrom.set(from);
        this.dateTo.set(to);
      }

      const s = qp.get('search') ?? '';
      const ord = ((qp.get('ordering') ?? '-created_at') as CashOrderingField);
      const rawPage = qp.get('page');
      const parsedPage = rawPage ? Number.parseInt(rawPage, 10) : 1;
      const targetPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

      this.direction.set(dir);
      this.expenseCategory.set(ec);
      this.search.set(s);
      this.ordering.set(ord);
      this.page.set(targetPage);

      const action = qp.get('action');
      if (this.canManage() && !this.needsDepot()) {
        if (action === 'in') this.activeFormDirection.set('IN');
        else if (action === 'out') this.activeFormDirection.set('OUT');
      }

      if (this.needsDepot()) {
        this.movements.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.errorMsg.set(null);
        this.lastLoadedDepotId = nextDepotId;
        return;
      }

      this.fetchMovements(targetPage);
      this.lastLoadedDepotId = nextDepotId;
    });
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    this.syncUrl(1, valid);
  }

  protected toggleReportSection(): void {
    this.showReportSection.update((v) => !v);
  }

  protected openForm(dir: CashDirection): void {
    this.activeFormDirection.set(dir);
  }

  protected closeForm(): void {
    this.activeFormDirection.set(null);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { action: null },
      queryParamsHandling: 'merge',
    });
  }

  protected onMovementCreated(_mv: CashMovement): void {
    this.activeFormDirection.set(null);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { action: null },
      queryParamsHandling: 'merge',
    });
    this.fetchMovements(1);
  }

  protected onPresetChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as DatePreset;
    this.datePreset.set(val);

    if (val !== 'custom') {
      const { from, to } = computeDateRange(val);
      this.dateFrom.set(from);
      this.dateTo.set(to);
    }

    this.syncUrl(1);
  }

  protected onDateChange(type: 'from' | 'to', event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    if (type === 'from') this.dateFrom.set(val);
    else this.dateTo.set(val);
    this.syncUrl(1);
  }

  protected onFilterSelect(
    field: 'direction' | 'expense_category' | 'ordering',
    event: Event,
  ): void {
    const val = (event.target as HTMLSelectElement).value;
    if (field === 'direction') this.direction.set(val as '' | CashDirection);
    if (field === 'expense_category') this.expenseCategory.set(val as '' | CashExpenseCategory);
    if (field === 'ordering') this.ordering.set(val as CashOrderingField);
    this.syncUrl(1);
  }

  protected onFilterInput(
    field: 'search',
    event: Event,
  ): void {
    const val = (event.target as HTMLInputElement).value;
    if (field === 'search') this.search.set(val);
    this.syncUrl(1);
  }

  protected resetFilters(): void {
    this.direction.set('');
    this.expenseCategory.set('');
    this.search.set('');
    this.ordering.set('-created_at');
    this.datePreset.set('today');
    const { from, to } = computeDateRange('today');
    this.dateFrom.set(from);
    this.dateTo.set(to);
    this.syncUrl(1);
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.syncUrl(nextPage);
  }

  protected canCancelMovement(mv: CashMovement): boolean {
    if (!this.auth.hasPermission('cash.cancel')) return false;
    if (mv.origin !== 'MANUAL') return false;
    if (mv.is_cancelled || mv.is_counter_operation) return false;

    const currentUser = this.auth.user() as
      | { id?: number | string; role?: string; is_superuser?: boolean }
      | null;
    if (!currentUser) return false;

    const roleUpper = String(currentUser.role ?? '').toUpperCase();
    const isAdmin =
      Boolean(currentUser.is_superuser) ||
      roleUpper === 'ADMIN' ||
      roleUpper === 'SUPER_ADMIN';
    if (isAdmin) return true;

    const authorId = mv.created_by?.id;
    return authorId !== undefined && String(authorId) === String(currentUser.id ?? '');
  }

  protected openCancelModal(mv: CashMovement): void {
    if (!this.canCancelMovement(mv)) return;
    this.movementToCancel.set(mv);
  }

  protected closeCancelModal(): void {
    this.movementToCancel.set(null);
  }

  protected onMovementCancelled(_counterOp: CashMovement): void {
    this.movementToCancel.set(null);
    this.fetchMovements(this.page());
  }

  protected attachmentUrl(id: number): string {
    return this.cashApi.getAttachmentUrl(id, this.depotId());
  }

  private syncUrl(targetPage: number, overrideDepot?: number | null): void {
    const depotValue = overrideDepot !== undefined ? overrideDepot : this.depotId();
    const qp: Record<string, string | number | null> = {
      direction: this.direction() || null,
      expense_category: this.expenseCategory() || null,
      date_from: this.dateFrom() || null,
      date_to: this.dateTo() || null,
      preset: this.datePreset() !== 'today' ? this.datePreset() : null,
      search: this.search().trim() || null,
      ordering: this.ordering() !== '-created_at' ? this.ordering() : null,
      page: targetPage > 1 ? targetPage : null,
      depot: depotValue !== null ? depotValue : null,
    };

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: qp,
      queryParamsHandling: 'merge',
    });
  }

  protected fetchMovements(targetPage: number): void {
    if (this.needsDepot()) return;

    this.loading.set(true);
    this.errorMsg.set(null);

    const query: CashMovementsQuery = {
      direction: this.direction(),
      expense_category: this.expenseCategory(),
      date_from: this.dateFrom(),
      date_to: this.dateTo(),
      search: this.search().trim(),
      ordering: this.ordering(),
      page: targetPage,
      page_size: this.pageSize,
    };

    this.cashApi.listMovements(query, this.depotId()).subscribe({
      next: (res) => {
        this.movements.set(res.results ?? []);
        this.totalCount.set(res.count ?? (res.results?.length ?? 0));
        this.page.set(res.page ?? targetPage);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        if (isDepotMissing(err)) {
          this.errorMsg.set('Veuillez sélectionner un dépôt pour afficher les données.');
        } else {
          this.errorMsg.set(
            err?.message || 'Impossible de charger la liste des opérations de caisse.',
          );
        }
      },
    });
  }
}




