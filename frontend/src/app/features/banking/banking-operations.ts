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
import { Subject, Subscription, debounceTime } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  BankOrderingField,
  BankTransaction,
  BankTransactionDirection,
  BankTransactionsQuery,
  BankingApiService,
  formatBankDateTime,
  formatBankDecimal,
} from '../../core/banking/banking.api';
import { ApiError } from '../../core/orders/orders.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { isDepotMissing } from '../../core/banking/banking.api';
import { PageHeaderComponent } from '../../shared/page-header';
import { BankingAttachmentViewerComponent } from './banking-attachment-viewer';
import { BankingCancelModalComponent } from './banking-cancel-modal';
import { BankingOperationFormComponent } from './banking-operation-form';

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

@Component({
  selector: 'app-banking-operations',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PageHeaderComponent,
    BankingOperationFormComponent,
    BankingAttachmentViewerComponent,
    BankingCancelModalComponent,
  ],
  template: `
    <section class="jd-ops-page">
      <app-page-header
        title="Banque · Liste des opérations"
        subtitle="Grand livre immuable des dépôts et retraits bancaires."
      >
        <div actions class="jd-header-actions">
          @if (showDepotSelector()) {
            <div class="depot-selector">
              <label class="depot-selector__label" for="bf-depot">Dépôt</label>
              <select
                id="bf-depot"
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
          <a
            routerLink="/banque"
            [queryParams]="{ depot: depotId() }"
            class="jd-btn-secondary"
          >
            Tableau de bord
          </a>
          <a
            routerLink="/banque/rapports"
            [queryParams]="{ depot: depotId() }"
            class="jd-btn-secondary"
          >
            Rapports PDF
          </a>
          @if (canCreate()) {
            <button
              type="button"
              class="jd-btn-secondary"
              (click)="openForm('DEPOSIT')"
            >
              + Nouveau dépôt
            </button>
            <button
              type="button"
              class="jd-btn-primary"
              (click)="openForm('WITHDRAWAL')"
            >
              + Nouveau retrait
            </button>
          }
        </div>
      </app-page-header>

      @if (activeFormDirection(); as formDir) {
        <div
          class="jd-bank-modal-backdrop"
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="formDir === 'DEPOSIT' ? 'Nouveau dépôt bancaire' : 'Nouveau retrait bancaire'"
          (click)="closeForm()"
        >
          <div class="jd-bank-modal-dialog" (click)="$event.stopPropagation()">
            <app-banking-operation-form
              [direction]="formDir"
              [depotId]="depotId()"
              (created)="onOperationCreated()"
              (cancelledForm)="closeForm()"
            />
          </div>
        </div>
      }

      @if (viewerTransaction(); as vTx) {
        <app-banking-attachment-viewer
          [transaction]="vTx"
          [depotId]="depotId()"
          (closed)="viewerTransaction.set(null)"
        />
      }

      @if (cancelTransactionTarget(); as cTx) {
        <app-banking-cancel-modal
          [transaction]="cTx"
          [depotId]="depotId()"
          (cancelledDone)="onCancelCompleted()"
          (cancelledModal)="cancelTransactionTarget.set(null)"
        />
      }

      @if (stepNotice(); as notice) {
        <div class="jd-info-banner" role="status">
          <span>{{ notice }}</span>
          <button type="button" class="jd-link-btn" (click)="stepNotice.set(null)">
            Fermer
          </button>
        </div>
      }

      <section class="jd-filters-card" aria-label="Filtres des opérations bancaires">
        <div class="jd-filters-grid">
          <!-- NOUVEAU : SÉLECTEUR DE PÉRIODE -->
          <div class="jd-field jd-field--span2">
            <label class="jd-label" for="bf-preset">Période</label>
            <select
              id="bf-preset"
              class="jd-control"
              [value]="datePreset()"
              (change)="onPresetChange($any($event.target).value)"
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
            <div class="jd-field">
              <label class="jd-label" for="bf-from">Date de début</label>
              <input
                id="bf-from"
                type="date"
                class="jd-control"
                [value]="dateFrom()"
                (change)="onDateChange('from', $any($event.target).value)"
              />
            </div>

            <div class="jd-field">
              <label class="jd-label" for="bf-to">Date de fin</label>
              <input
                id="bf-to"
                type="date"
                class="jd-control"
                [value]="dateTo()"
                (change)="onDateChange('to', $any($event.target).value)"
              />
            </div>
          }

          <div class="jd-field">
            <label class="jd-label" for="bf-dir">Type</label>
            <select
              id="bf-dir"
              class="jd-control"
              [value]="direction()"
              (change)="onFilterChange('direction', $any($event.target).value)"
            >
              <option value="">Toutes</option>
              <option value="DEPOSIT">Dépôts</option>
              <option value="WITHDRAWAL">Retraits</option>
            </select>
          </div>

          <div class="jd-field">
            <label class="jd-label" for="bf-cancelled">Statut</label>
            <select
              id="bf-cancelled"
              class="jd-control"
              [value]="cancelled()"
              (change)="onFilterChange('cancelled', $any($event.target).value)"
            >
              <option value="">Tous les statuts</option>
              <option value="false">Non annulées</option>
              <option value="true">Annulées</option>
            </select>
          </div>

          <div class="jd-field">
            <label class="jd-label" for="bf-user">Utilisateur (ID)</label>
            <input
              id="bf-user"
              type="number"
              min="1"
              class="jd-control"
              placeholder="ID utilisateur"
              [value]="createdBy()"
              (input)="onFilterChange('created_by', $any($event.target).value)"
            />
          </div>

          <div class="jd-field">
            <label class="jd-label" for="bf-order">Tri</label>
            <select
              id="bf-order"
              class="jd-control"
              [value]="ordering()"
              (change)="onFilterChange('ordering', $any($event.target).value)"
            >
              <option value="-created_at">Date (récent → ancien)</option>
              <option value="created_at">Date (ancien → récent)</option>
              <option value="-amount">Montant (décroissant)</option>
              <option value="amount">Montant (croissant)</option>
              <option value="-reference">Référence (Z → A)</option>
              <option value="reference">Référence (A → Z)</option>
            </select>
          </div>

          <div class="jd-field jd-field--span2">
            <label class="jd-label" for="bf-search">Recherche</label>
            <input
              id="bf-search"
              type="search"
              class="jd-control"
              placeholder="Référence, motif ou référence externe..."
              [value]="search()"
              (input)="onSearchInput($any($event.target).value)"
            />
          </div>
        </div>

        <div class="jd-filters-footer">
          <span class="jd-result-count">
            {{ totalCount() }} opération(s) trouvée(s)
          </span>
          <button type="button" class="jd-btn-secondary jd-btn-sm" (click)="resetFilters()">
            Réinitialiser les filtres
          </button>
        </div>
      </section>

      @if (needsDepot()) {
        <div class="jd-state-box" role="status">
          <p class="jd-state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="jd-state-desc">Utilisez le sélecteur « Dépôt » en haut de page.</p>
        </div>
      } @else if (loading()) {
        <div class="jd-state-box" role="status" aria-live="polite">
          <div class="jd-spinner" aria-hidden="true"></div>
          <p class="jd-state-title">Chargement des opérations bancaires…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="jd-state-box jd-state-box--error" role="alert">
          <p class="jd-state-title">Erreur lors du chargement</p>
          <p class="jd-state-desc">{{ err }}</p>
          <button type="button" class="jd-btn-secondary" (click)="fetchTransactions(page())">
            Réessayer
          </button>
        </div>
      } @else if (transactions().length === 0) {
        <div class="jd-state-box">
          <p class="jd-state-title">Aucune opération bancaire trouvée</p>
          <p class="jd-state-desc">
            Modifiez vos critères de filtre ou réinitialisez la recherche.
          </p>
        </div>
      } @else {
        <div class="jd-table-card jd-desktop-only">
          <div class="jd-table-wrap">
            <table class="jd-table">
              <thead>
                <tr>
                  <th>Référence</th>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Motif</th>
                  <th class="jd-th-right">Montant</th>
                  <th>Utilisateur</th>
                  <th>Justificatif</th>
                  <th>Statut</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (tx of transactions(); track tx.id) {
                  <tr>
                    <td class="jd-td-ref jd-nowrap">
                      <a
                        [routerLink]="['/banque/operations', tx.id]"
                        [queryParams]="{ depot: depotId() }"
                        class="jd-ref-link"
                      >
                        {{ tx.reference }}
                      </a>
                    </td>
                    <td class="jd-nowrap">{{ formatDate(tx.created_at) }}</td>
                    <td class="jd-nowrap">
                      <span
                        class="jd-pill"
                        [class.jd-pill--in]="tx.direction === 'DEPOSIT'"
                        [class.jd-pill--out]="tx.direction === 'WITHDRAWAL'"
                      >
                        {{ tx.direction_label }}
                      </span>
                    </td>
                    <td>{{ tx.description || '—' }}</td>
                    <td
                      class="jd-td-right jd-nowrap jd-td-bold"
                      [class.jd-text-in]="tx.direction === 'DEPOSIT'"
                      [class.jd-text-out]="tx.direction === 'WITHDRAWAL'"
                    >
                      {{ tx.direction === 'DEPOSIT' ? '+' : '-' }}{{ formatAmount(tx.amount) }} FCFA
                    </td>
                    <td class="jd-nowrap">{{ tx.created_by?.username || '—' }}</td>
                    <td class="jd-nowrap">
                      @if (tx.has_attachment) {
                        <button
                          type="button"
                          class="jd-mini-link-btn"
                          (click)="openAttachmentViewer(tx)"
                        >
                          Consulter
                        </button>
                      } @else {
                        <span>—</span>
                      }
                    </td>
                    <td class="jd-nowrap">
                      @if (tx.is_cancelled) {
                        <span class="jd-badge jd-badge--cancel">Annulée</span>
                      } @else if (tx.is_counter_operation) {
                        <span class="jd-badge jd-badge--counter">Contre-opération</span>
                      } @else {
                        <span class="jd-badge jd-badge--valid">Validée</span>
                      }
                    </td>
                    <td class="jd-nowrap">
                      @if (canCancelTransaction(tx)) {
                        <button
                          type="button"
                          class="jd-mini-btn-warn"
                          (click)="openCancelNotice(tx)"
                        >
                          Annuler
                        </button>
                      } @else {
                        <span>—</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="jd-mobile-only">
          @for (tx of transactions(); track tx.id) {
            <article class="jd-mobile-card">
              <div class="jd-mobile-card__top">
                <a
                  [routerLink]="['/banque/operations', tx.id]"
                  [queryParams]="{ depot: depotId() }"
                  class="jd-ref-link"
                >
                  {{ tx.reference }}
                </a>
                <span
                  class="jd-td-bold"
                  [class.jd-text-in]="tx.direction === 'DEPOSIT'"
                  [class.jd-text-out]="tx.direction === 'WITHDRAWAL'"
                >
                  {{ tx.direction === 'DEPOSIT' ? '+' : '-' }}{{ formatAmount(tx.amount) }} FCFA
                </span>
              </div>
              <p class="jd-mobile-desc">{{ tx.description || '—' }}</p>
              <div class="jd-mobile-meta">
                <span>{{ tx.direction_label }}</span>
                <span>{{ formatDate(tx.created_at) }}</span>
                <span>{{ tx.created_by?.username || '—' }}</span>
              </div>
              <div class="jd-mobile-foot">
                <div>
                  @if (tx.is_cancelled) {
                    <span class="jd-badge jd-badge--cancel">Annulée</span>
                  } @else if (tx.is_counter_operation) {
                    <span class="jd-badge jd-badge--counter">Contre-opération</span>
                  } @else {
                    <span class="jd-badge jd-badge--valid">Validée</span>
                  }
                </div>
                <div class="jd-row-actions">
                  @if (tx.has_attachment) {
                    <button
                      type="button"
                      class="jd-mini-link-btn"
                      (click)="openAttachmentViewer(tx)"
                    >
                      Consulter
                    </button>
                  }
                  @if (canCancelTransaction(tx)) {
                    <button
                      type="button"
                      class="jd-mini-btn-warn"
                      (click)="openCancelNotice(tx)"
                    >
                      Annuler
                    </button>
                  }
                </div>
              </div>
            </article>
          }
        </div>

        <nav class="jd-pagination" aria-label="Pagination des opérations bancaires">
          <span class="jd-page-info">
            Page {{ page() }} sur {{ totalPages() }} ({{ totalCount() }} résultat(s))
          </span>
          <div class="jd-page-btns">
            <button
              type="button"
              class="jd-btn-secondary jd-btn-sm"
              [disabled]="page() <= 1"
              (click)="goToPage(page() - 1)"
            >
              Précédent
            </button>
            <button
              type="button"
              class="jd-btn-secondary jd-btn-sm"
              [disabled]="page() >= totalPages()"
              (click)="goToPage(page() + 1)"
            >
              Suivant
            </button>
          </div>
        </nav>
      }
    </section>
  `,
  styles: [`
    .jd-ops-page {
      display: flex;
      flex-direction: column;
      gap: 1.2rem;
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
      cursor: pointer;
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

    .jd-btn-sm {
      padding: 0.4rem 0.75rem;
      font-size: 0.8rem;
    }

    .jd-info-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.7rem 1rem;
      border-radius: 10px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      color: #0a2a66;
      font-size: 0.85rem;
      font-weight: 600;
    }

    .jd-link-btn {
      border: none;
      background: transparent;
      color: #1d4ed8;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }

    .jd-filters-card,
    .jd-table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.1rem 1.25rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .jd-filters-card {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .jd-filters-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.75rem 0.95rem;
    }

    .jd-field {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      min-width: 0;
    }

    .jd-field--span2 {
      grid-column: span 2;
    }

    .jd-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: #0a2a66;
    }

    .jd-control {
      width: 100%;
      box-sizing: border-box;
      padding: 0.5rem 0.68rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.86rem;
    }

    .jd-filters-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding-top: 0.5rem;
      border-top: 1px solid #f1f5f9;
    }

    .jd-result-count {
      font-size: 0.82rem;
      font-weight: 600;
      color: #475569;
    }

    .jd-table-wrap {
      overflow-x: auto;
    }

    .jd-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.85rem;
    }

    .jd-table th {
      padding: 0.7rem 0.75rem;
      background: #f8fafc;
      color: #0a2a66;
      font-size: 0.73rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }

    .jd-table td {
      padding: 0.7rem 0.75rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: middle;
    }

    .jd-td-ref {
      font-weight: 700;
      color: #0a2a66;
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

    .jd-text-in {
      color: #15803d !important;
    }

    .jd-text-out {
      color: #b91c1c !important;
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

    .jd-row-actions {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      flex-wrap: wrap;
    }

    .jd-ref-link {
      font-weight: 700;
      color: #0a2a66;
      text-decoration: none;
    }

    .jd-ref-link:hover {
      color: #1d4ed8;
      text-decoration: underline;
    }

    .jd-mini-link,
    .jd-mini-link-btn {
      font-size: 0.78rem;
      font-weight: 600;
      color: #0a2a66;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      padding: 0.22rem 0.55rem;
      border-radius: 6px;
      text-decoration: none;
      cursor: pointer;
    }

    .jd-mini-btn-warn {
      font-size: 0.78rem;
      font-weight: 600;
      color: #b91c1c;
      background: #fef2f2;
      border: 1px solid #fecaca;
      padding: 0.2rem 0.55rem;
      border-radius: 6px;
      cursor: pointer;
    }

    .jd-mobile-only {
      display: none;
      flex-direction: column;
      gap: 0.75rem;
    }

    .jd-mobile-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.95rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }

    .jd-mobile-card__top,
    .jd-mobile-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .jd-mobile-desc {
      margin: 0;
      font-size: 0.85rem;
      color: #334155;
    }

    .jd-mobile-meta {
      display: flex;
      gap: 0.65rem;
      flex-wrap: wrap;
      font-size: 0.76rem;
      color: #64748b;
    }

    .jd-pagination {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .jd-page-info {
      font-size: 0.84rem;
      color: #475569;
      font-weight: 600;
    }

    .jd-page-btns {
      display: flex;
      gap: 0.5rem;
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

    @media (max-width: 960px) {
      .jd-filters-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 768px) {
      .jd-desktop-only {
        display: none;
      }

      .jd-mobile-only {
        display: flex;
      }

      .jd-filters-grid {
        grid-template-columns: 1fr;
      }

      .jd-field--span2 {
        grid-column: span 1;
      }

      .jd-header-actions {
        width: 100%;
      }

      .jd-header-actions .jd-btn-primary,
      .jd-header-actions .jd-btn-secondary {
        flex: 1 1 auto;
      }
    }

    .jd-bank-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 60;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      background: rgba(15, 23, 42, 0.65);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
    }

    .jd-bank-modal-dialog {
      width: min(100%, 42rem);
      max-height: 92dvh;
      overflow-y: auto;
      border-radius: 12px;
      box-shadow: 0 24px 48px rgba(15, 23, 42, 0.25);
    }
  `],
})
export class BankingOperationsComponent implements OnInit, OnDestroy {
  private readonly bankingApi = inject(BankingApiService);
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly depotService = inject(DepotService);

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  private readonly searchSubject = new Subject<string>();
  private searchSub?: Subscription;
  private querySub?: Subscription;

  protected readonly formatAmount = formatBankDecimal;
  protected readonly formatDate = formatBankDateTime;

  protected readonly canCreate = computed<boolean>(() =>
    this.auth.hasPermission('banking.create'),
  );

  protected readonly activeFormDirection = signal<BankTransactionDirection | null>(null);
  protected readonly viewerTransaction = signal<BankTransaction | null>(null);
  protected readonly cancelTransactionTarget = signal<BankTransaction | null>(null);
  protected readonly transactions = signal<BankTransaction[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(20);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly stepNotice = signal<string | null>(null);

  // --- NOUVEAUX SIGNAUX DE DATES ---
  protected readonly datePreset = signal<DatePreset>('today');
  protected readonly dateFrom = signal<string>(getTodayStr());
  protected readonly dateTo = signal<string>(getTodayStr());
  // ---------------------------------

  protected readonly direction = signal<'' | BankTransactionDirection>('');
  protected readonly cancelled = signal<'' | 'true' | 'false'>('');
  protected readonly createdBy = signal<string>('');
  protected readonly ordering = signal<BankOrderingField>('-created_at');
  protected readonly search = signal<string>('');

  protected readonly totalPages = computed<number>(() => {
    const size = Math.max(1, this.pageSize());
    return Math.max(1, Math.ceil(this.totalCount() / size));
  });

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.searchSub = this.searchSubject.pipe(debounceTime(300)).subscribe((term) => {
      this.search.set(term);
      this.syncUrl({ search: term || null, page: 1 });
    });

    this.querySub = this.route.queryParamMap.subscribe((qp) => {
      const qDepotRaw = qp.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);
      const dirRaw = qp.get('direction');
      this.direction.set(
        dirRaw === 'DEPOSIT' || dirRaw === 'WITHDRAWAL' ? dirRaw : '',
      );

      const cancRaw = qp.get('cancelled');
      this.cancelled.set(
        cancRaw === 'true' || cancRaw === 'false' ? cancRaw : '',
      );

      // --- LOGIQUE DES DATES ---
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
      // -------------------------

      this.createdBy.set(qp.get('created_by') ?? '');

      const ordRaw = qp.get('ordering') as BankOrderingField | null;
      const validOrderings: ReadonlyArray<BankOrderingField> = [
        'created_at',
        '-created_at',
        'amount',
        '-amount',
        'reference',
        '-reference',
      ];
      this.ordering.set(
        ordRaw && validOrderings.includes(ordRaw) ? ordRaw : '-created_at',
      );

      const qSearch = qp.get('search') ?? '';
      this.search.set(qSearch);

      const pRaw = Number.parseInt(qp.get('page') ?? '1', 10);
      const nextPage = Number.isFinite(pRaw) && pRaw > 0 ? pRaw : 1;
      this.page.set(nextPage);

      const action = qp.get('action');
      if (action === 'deposit' && this.canCreate()) {
        this.activeFormDirection.set('DEPOSIT');
      } else if (action === 'withdrawal' && this.canCreate()) {
        this.activeFormDirection.set('WITHDRAWAL');
      }

      if (this.needsDepot()) {
        this.transactions.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.fetchTransactions(nextPage);
    });
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    this.syncUrl({ depot: valid, page: 1 });
  }

  ngOnDestroy(): void {
    this.searchSub?.unsubscribe();
    this.querySub?.unsubscribe();
  }

  // --- NOUVELLES MÉTHODES DE GESTION DES DATES ---
  protected onPresetChange(val: string): void {
    const preset = val as DatePreset;
    this.datePreset.set(preset);
    
    if (preset !== 'custom') {
      const { from, to } = computeDateRange(preset);
      this.dateFrom.set(from);
      this.dateTo.set(to);
    }
    
    this.syncUrl({ 
      preset: preset !== 'today' ? preset : null, 
      date_from: this.dateFrom() || null, 
      date_to: this.dateTo() || null,
      page: 1 
    });
  }

  protected onDateChange(type: 'from' | 'to', val: string): void {
    if (type === 'from') this.dateFrom.set(val);
    else this.dateTo.set(val);
    
    this.syncUrl({ 
      date_from: this.dateFrom() || null, 
      date_to: this.dateTo() || null,
      page: 1 
    });
  }
  // ------------------------------------------------

  protected attachmentUrl(id: number): string {
    return this.bankingApi.getAttachmentUrl(id, this.depotId());
  }

  protected canCancelTransaction(tx: BankTransaction): boolean {
    if (!this.auth.hasPermission('banking.cancel')) return false;
    if (tx.is_cancelled || tx.is_counter_operation) return false;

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

    const authorId = tx.created_by?.id;
    return authorId !== undefined && String(authorId) === String(currentUser.id ?? '');
  }

  protected openForm(kind: BankTransactionDirection): void {
    this.activeFormDirection.set(kind);
  }

  protected closeForm(): void {
    this.activeFormDirection.set(null);
  }

  protected onOperationCreated(): void {
    this.activeFormDirection.set(null);
    this.fetchTransactions(1);
  }

  protected openAttachmentViewer(tx: BankTransaction): void {
    this.viewerTransaction.set(tx);
  }

  protected openCancelNotice(tx: BankTransaction): void {
    this.cancelTransactionTarget.set(tx);
  }

  protected onCancelCompleted(): void {
    this.cancelTransactionTarget.set(null);
    this.fetchTransactions(this.page());
  }

  protected onFilterChange(
    key: 'direction' | 'cancelled' | 'date_from' | 'date_to' | 'created_by' | 'ordering',
    value: string,
  ): void {
    if (key === 'direction') this.direction.set(value as '' | BankTransactionDirection);
    if (key === 'cancelled') this.cancelled.set(value as '' | 'true' | 'false');
    if (key === 'created_by') this.createdBy.set(value);
    if (key === 'ordering') {
      this.ordering.set((value as BankOrderingField) || '-created_at');
    }

    this.syncUrl({
      [key]: value || null,
      page: 1,
    });
  }

  protected onSearchInput(value: string): void {
    this.searchSubject.next(value);
  }

  protected resetFilters(): void {
    this.direction.set('');
    this.cancelled.set('');
    this.createdBy.set('');
    this.ordering.set('-created_at');
    this.search.set('');
    
    // Reset des dates à "Aujourd'hui"
    this.datePreset.set('today');
    const { from, to } = computeDateRange('today');
    this.dateFrom.set(from);
    this.dateTo.set(to);

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        direction: null,
        cancelled: null,
        preset: null,
        date_from: null,
        date_to: null,
        created_by: null,
        ordering: null,
        search: null,
        page: null,
        depot: this.depotId() ?? null,
      },
    });
  }

  protected goToPage(targetPage: number): void {
    const safePage = Math.min(Math.max(1, targetPage), this.totalPages());
    this.syncUrl({ page: safePage });
  }

  private syncUrl(patch: Record<string, string | number | null>): void {
    const withDepot = { ...patch };
    if (!Object.prototype.hasOwnProperty.call(withDepot, 'depot')) {
      withDepot['depot'] = this.depotId() ?? null;
    }
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: withDepot,
      queryParamsHandling: 'merge',
    });
  }

  protected fetchTransactions(targetPage: number): void {
    if (this.needsDepot()) return;

    this.loading.set(true);
    this.errorMsg.set(null);

    const query: BankTransactionsQuery = {
      direction: this.direction(),
      cancelled: this.cancelled(),
      date_from: this.dateFrom(),
      date_to: this.dateTo(),
      created_by: this.createdBy().trim(),
      ordering: this.ordering(),
      search: this.search().trim(),
      page: targetPage,
      page_size: this.pageSize(),
    };

    this.bankingApi.listTransactions(query, this.depotId()).subscribe({
      next: (res) => {
        this.transactions.set(res.results ?? []);
        this.totalCount.set(res.count ?? (res.results?.length ?? 0));
        this.page.set(res.page ?? targetPage);
        if (res.page_size) this.pageSize.set(res.page_size);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        if (isDepotMissing(err)) {
          this.errorMsg.set('Veuillez sélectionner un dépôt pour afficher les données.');
        } else {
          this.errorMsg.set(
            err?.message || 'Impossible de charger les transactions bancaires.',
          );
        }
      },
    });
  }
}

