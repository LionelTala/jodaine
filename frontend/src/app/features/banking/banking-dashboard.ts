import { 
  ChangeDetectionStrategy, 
  Component, 
  OnInit, 
  computed, 
  inject, 
  signal 
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import {
  BankAccount,
  BankSummary,
  BankTransaction,
  BankTransactionsQuery,
  BankingApiService,
  formatBankDateTime,
  formatBankDecimal,
} from '../../core/banking/banking.api';
import { ApiError } from '../../core/orders/orders.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { isDepotMissing } from '../../core/banking/banking.api';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';
import { BankingAccountHistoryComponent } from './banking-account-history';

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
  selector: 'app-banking-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent, BankingAccountHistoryComponent],
  template: `
    <section class="jd-bank-page">
      <app-page-header
        title="Banque · Tableau de bord"
        subtitle="Suivi du compte bancaire unique, du solde et des derniers mouvements."
      >
        <div actions class="jd-header-actions">
          @if (showDepotSelector()) {
            <div class="depot-selector">
              <label class="depot-selector__label" for="dash-depot">Dépôt</label>
              <select
                id="dash-depot"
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
            routerLink="/banque/operations"
            [queryParams]="{ depot: depotId() }"
            class="jd-btn-secondary"
          >
            Liste des opérations
          </a>
          <a
            routerLink="/banque/rapports"
            [queryParams]="{ depot: depotId() }"
            class="jd-btn-secondary"
          >
            Rapports PDF
          </a>
          @if (canDownloadReport()) {
            <button
              type="button"
              class="jd-btn-secondary"
              [disabled]="downloadingReport() || needsDepot()"
              (click)="downloadReportPdf()"
            >
              {{ downloadingReport() ? 'Génération…' : 'Rapport PDF' }}
            </button>
          }
          @if (canCreate()) {
            <a
              routerLink="/banque/operations"
              [queryParams]="{ action: 'deposit', depot: depotId() }"
              class="jd-btn-secondary"
            >
              + Nouveau dépôt
            </a>
            <a
              routerLink="/banque/operations"
              [queryParams]="{ action: 'withdrawal', depot: depotId() }"
              class="jd-btn-primary"
            >
              + Nouveau retrait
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
          <p class="jd-state-title">Chargement des informations bancaires…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="jd-state-box jd-state-box--error" role="alert">
          <p class="jd-state-title">Impossible de charger le tableau de bord bancaire</p>
          <p class="jd-state-desc">{{ err }}</p>
          <button type="button" class="jd-btn-secondary" (click)="loadDashboard()">
            Réessayer
          </button>
        </div>
      } @else {
        @if (account(); as acc) {
          <section class="jd-account-card" aria-labelledby="bank-account-title">
            <div class="jd-account-card__head">
              <div>
                <span class="jd-eyebrow">Compte bancaire</span>
                <h2 id="bank-account-title" class="jd-account-title">
                  {{ acc.bank_name || 'Banque non renseignée' }}
                </h2>
                <p class="jd-account-sub">
                  Intitulé : <strong>{{ acc.account_holder || '—' }}</strong>
                  · Référence du compte : <strong>{{ acc.account_number || '—' }}</strong>
                </p>
              </div>
              <div class="jd-account-right">
                <span
                  class="jd-status-pill"
                  [class.jd-status-pill--active]="acc.is_active"
                  [class.jd-status-pill--inactive]="!acc.is_active"
                >
                  {{ acc.is_active ? 'Actif' : 'Inactif' }}
                </span>
                <button
                  type="button"
                  class="jd-btn-secondary"
                  (click)="accountHistoryOpen.set(true)"
                >
                  Voir l’historique
                </button>
                @if (canManageAccount()) {
                  <button
                    type="button"
                    class="jd-btn-secondary"
                    (click)="toggleEditAccount()"
                  >
                    {{ editingAccount() ? 'Fermer l’édition' : 'Modifier' }}
                  </button>
                }
              </div>
            </div>

            @if (acc.extra_info) {
              <p class="jd-account-extra">{{ acc.extra_info }}</p>
            }

            @if (editingAccount() && canManageAccount()) {
              <form class="jd-edit-form" (ngSubmit)="saveAccount()" novalidate>
                @if (accountError(); as aErr) {
                  <div class="jd-alert-error" role="alert">{{ aErr }}</div>
                }
                <div class="jd-edit-grid">
                  <div class="jd-field">
                    <label class="jd-label" for="ba-name">Nom de la banque</label>
                    <input
                      id="ba-name"
                      type="text"
                      class="jd-control"
                      [value]="editBankName()"
                      (input)="editBankName.set($any($event.target).value)"
                      [disabled]="savingAccount()"
                    />
                  </div>
                  <div class="jd-field">
                    <label class="jd-label" for="ba-holder">Intitulé du compte</label>
                    <input
                      id="ba-holder"
                      type="text"
                      class="jd-control"
                      [value]="editAccountHolder()"
                      (input)="editAccountHolder.set($any($event.target).value)"
                      [disabled]="savingAccount()"
                    />
                  </div>
                  <div class="jd-field">
                    <label class="jd-label" for="ba-number">Référence du compte</label>
                    <input
                      id="ba-number"
                      type="text"
                      class="jd-control"
                      [value]="editAccountNumber()"
                      (input)="editAccountNumber.set($any($event.target).value)"
                      [disabled]="savingAccount()"
                    />
                  </div>
                  <div class="jd-field">
                    <label class="jd-label" for="ba-active">Statut du compte</label>
                    <select
                      id="ba-active"
                      class="jd-control"
                      [value]="editIsActive() ? 'true' : 'false'"
                      (change)="editIsActive.set($any($event.target).value === 'true')"
                      [disabled]="savingAccount()"
                    >
                      <option value="true">Actif</option>
                      <option value="false">Inactif</option>
                    </select>
                  </div>
                  <div class="jd-field jd-field--span2">
                    <label class="jd-label" for="ba-extra">Informations complémentaires</label>
                    <input
                      id="ba-extra"
                      type="text"
                      class="jd-control"
                      [value]="editExtraInfo()"
                      (input)="editExtraInfo.set($any($event.target).value)"
                      [disabled]="savingAccount()"
                    />
                  </div>
                </div>
                <div class="jd-edit-actions">
                  <button
                    type="button"
                    class="jd-btn-secondary"
                    (click)="editingAccount.set(false)"
                    [disabled]="savingAccount()"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    class="jd-btn-primary"
                    [disabled]="savingAccount()"
                  >
                    {{ savingAccount() ? 'Enregistrement…' : 'Enregistrer les modifications' }}
                  </button>
                </div>
              </form>
            }
          </section>
        }

        <div class="jd-kpi-grid">
          <!-- 1. SOLDE GLOBAL (TOUJOURS LE VRAI SOLDE) -->
          <article class="jd-kpi jd-kpi--featured">
            <span class="jd-kpi__label">Solde actuel (global)</span>
            <strong class="jd-kpi__value">{{ formatAmount(globalSummary()?.balance) }} FCFA</strong>
            <span class="jd-kpi__meta">Total toutes périodes (dépôts − retraits)</span>
          </article>

          <!-- 2. DÉPÔTS DE LA PÉRIODE (CALCULÉ PAR ANGULAR) -->
          <article class="jd-kpi">
            <span class="jd-kpi__label">Dépôts (période)</span>
            <strong class="jd-kpi__value jd-text-in">
              {{ formatAmount(periodSummary()?.total_deposits) }} FCFA
            </strong>
            <span class="jd-kpi__meta">{{ periodSummary()?.count_deposits ?? 0 }} dépôt(s)</span>
          </article>

          <!-- 3. RETRAITS DE LA PÉRIODE (CALCULÉ PAR ANGULAR) -->
          <article class="jd-kpi">
            <span class="jd-kpi__label">Retraits (période)</span>
            <strong class="jd-kpi__value jd-text-out">
              {{ formatAmount(periodSummary()?.total_withdrawals) }} FCFA
            </strong>
            <span class="jd-kpi__meta">{{ periodSummary()?.count_withdrawals ?? 0 }} retrait(s)</span>
          </article>

          <!-- 4. RÉSULTAT NET DE LA PÉRIODE -->
          <article class="jd-kpi">
            <span class="jd-kpi__label">Résultat net (période)</span>
            <strong class="jd-kpi__value">{{ netResultFormatted() }} FCFA</strong>
            <span class="jd-kpi__meta">{{ totalOperationsCount() }} mouvement(s)</span>
          </article>
        </div>

        <section class="jd-card" aria-labelledby="recent-bank-ops-title">
          <div class="jd-card__head">
            <h2 id="recent-bank-ops-title" class="jd-card__title">Derniers mouvements</h2>
            <a
              routerLink="/banque/operations"
              [queryParams]="{ depot: depotId() }"
              class="jd-link-action"
            >
              Voir toutes les opérations →
            </a>
          </div>

          @if (recentTransactions().length === 0) {
            <p class="jd-empty">Aucune opération bancaire enregistrée sur cette période.</p>
          } @else {
            <div class="jd-table-wrap">
              <table class="jd-table">
                <thead>
                  <tr>
                    <th>Référence</th>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Motif</th>
                    <th class="jd-th-right">Montant</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  @for (tx of recentTransactions(); track tx.id) {
                    <tr>
                      <td class="jd-td-ref">
                        <a
                          [routerLink]="['/banque/operations']"
                          [queryParams]="{ search: tx.reference, depot: depotId() }"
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
                      <td class="jd-nowrap">
                        @if (tx.is_cancelled) {
                          <span class="jd-badge jd-badge--cancel">Annulée</span>
                        } @else if (tx.is_counter_operation) {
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

      @if (accountHistoryOpen()) {
        <app-banking-account-history
          [depotId]="depotId()"
          (closed)="accountHistoryOpen.set(false)"
        />
      }
    </section>
  `,
  styles: [`
    .jd-bank-page {
      display: flex;
      flex-direction: column;
      gap: 1.3rem;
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
      cursor: pointer;
    }

    .jd-btn-primary:hover:not(:disabled) {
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

    .jd-btn-secondary:hover:not(:disabled) {
      border-color: #1d4ed8;
      background: #eff6ff;
    }

    .jd-account-card,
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

    .jd-account-card {
      border-top: 3px solid #0a2a66;
    }

    .jd-account-card__head,
    .jd-card__head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.85rem;
      flex-wrap: wrap;
    }

    .jd-account-right {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .jd-eyebrow {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1d4ed8;
    }

    .jd-account-title,
    .jd-card__title {
      margin: 0.15rem 0 0;
      font-size: 1.08rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .jd-account-sub {
      margin: 0.25rem 0 0;
      font-size: 0.85rem;
      color: #475569;
    }

    .jd-account-extra {
      margin: 0;
      font-size: 0.84rem;
      color: #334155;
      background: #f8fafc;
      padding: 0.55rem 0.8rem;
      border-radius: 8px;
    }

    .jd-status-pill {
      padding: 0.22rem 0.65rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
    }

    .jd-status-pill--active {
      background: #dcfce7;
      color: #166534;
    }

    .jd-status-pill--inactive {
      background: #fef2f2;
      color: #b91c1c;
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

    .jd-edit-form {
      border-top: 1px solid #e2e8f0;
      padding-top: 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .jd-edit-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.8rem 1rem;
    }

    .jd-field--span2 {
      grid-column: span 2;
    }

    .jd-edit-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .jd-alert-error {
      padding: 0.65rem 0.85rem;
      border-radius: 8px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      font-size: 0.84rem;
      font-weight: 600;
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
      font-size: 1.35rem;
      font-weight: 800;
      color: #0a2a66;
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

    .jd-link-action {
      font-size: 0.84rem;
      font-weight: 700;
      color: #1d4ed8;
      text-decoration: none;
    }

    .jd-empty {
      margin: 0;
      font-size: 0.86rem;
      color: #64748b;
    }

    .jd-table-wrap {
      overflow-x: auto;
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
      .jd-edit-grid {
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
  `],
})
export class BankingDashboardComponent implements OnInit {
  private readonly bankingApi = inject(BankingApiService);
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly formatAmount = formatBankDecimal;
  protected readonly formatDate = formatBankDateTime;

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly canCreate = computed<boolean>(() =>
    this.auth.hasPermission('banking.create'),
  );

  protected readonly canDownloadReport = computed<boolean>(() => {
    if (this.auth.hasPermission('banking.view')) return true;
    const u = this.auth.user() as { role?: string; is_superuser?: boolean } | null;
    const roleUpper = String(u?.role ?? '').toUpperCase();
    return Boolean(u?.is_superuser) || roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN';
  });

  protected readonly canManageAccount = computed<boolean>(() => {
    if (this.auth.hasPermission('banking.manage_account')) return true;
    const u = this.auth.user() as { role?: string; is_superuser?: boolean } | null;
    const roleUpper = String(u?.role ?? '').toUpperCase();
    return Boolean(u?.is_superuser) || roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN';
  });

  protected readonly datePreset = signal<DatePreset>('today');
  protected readonly dateFrom = signal<string>(getTodayStr());
  protected readonly dateTo = signal<string>(getTodayStr());

  protected readonly account = signal<BankAccount | null>(null);
  protected readonly globalSummary = signal<BankSummary | null>(null);
  protected readonly periodSummary = signal<{ total_deposits: string, total_withdrawals: string, count_deposits: number, count_withdrawals: number } | null>(null);
  protected readonly recentTransactions = signal<BankTransaction[]>([]);
  
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly downloadingReport = signal<boolean>(false);

  protected readonly accountHistoryOpen = signal<boolean>(false);
  protected readonly editingAccount = signal<boolean>(false);
  protected readonly savingAccount = signal<boolean>(false);
  protected readonly accountError = signal<string | null>(null);
  protected readonly editBankName = signal<string>('');
  protected readonly editAccountHolder = signal<string>('');
  protected readonly editAccountNumber = signal<string>('');
  protected readonly editExtraInfo = signal<string>('');
  protected readonly editIsActive = signal<boolean>(true);

  protected readonly totalOperationsCount = computed<number>(() => {
    const s = this.periodSummary();
    if (!s) return 0;
    return (s.count_deposits ?? 0) + (s.count_withdrawals ?? 0);
  });

  protected readonly netResultFormatted = computed<string>(() => {
    const s = this.periodSummary();
    if (!s) return '0';
    const inScaled = parseDecimalToScaled(s.total_deposits, 2);
    const outScaled = parseDecimalToScaled(s.total_withdrawals, 2);
    return formatScaled(inScaled - outScaled, 2);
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
      this.depotId.set(next);
      if (this.needsDepot()) {
        this.account.set(null);
        this.globalSummary.set(null);
        this.periodSummary.set(null);
        this.recentTransactions.set([]);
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
    this.depotId.set(valid);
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

  protected toggleEditAccount(): void {
    const next = !this.editingAccount();
    if (next && this.account()) {
      const acc = this.account()!;
      this.editBankName.set(acc.bank_name ?? '');
      this.editAccountHolder.set(acc.account_holder ?? '');
      this.editAccountNumber.set(acc.account_number ?? '');
      this.editExtraInfo.set(acc.extra_info ?? '');
      this.editIsActive.set(Boolean(acc.is_active));
      this.accountError.set(null);
    }
    this.editingAccount.set(next);
  }

  protected saveAccount(): void {
    if (this.savingAccount()) return;
    this.savingAccount.set(true);
    this.accountError.set(null);

    this.bankingApi
      .updateAccount({
        bank_name: this.editBankName().trim(),
        account_holder: this.editAccountHolder().trim(),
        account_number: this.editAccountNumber().trim(),
        extra_info: this.editExtraInfo().trim(),
        is_active: this.editIsActive(),
      }, this.depotId())
      .subscribe({
        next: (updated) => {
          this.account.set(updated);
          this.savingAccount.set(false);
          this.editingAccount.set(false);
          this.toast.success('Informations du compte bancaire mises à jour.');
        },
        error: (err: ApiError) => {
          this.savingAccount.set(false);
          this.accountError.set(
            err?.message || 'Impossible de mettre à jour le compte bancaire.',
          );
        },
      });
  }

  protected downloadReportPdf(): void {
    if (this.downloadingReport()) return;
    if (this.needsDepot()) return;

    this.downloadingReport.set(true);

    const query: BankTransactionsQuery = {
      date_from: this.dateFrom() || undefined,
      date_to: this.dateTo() || undefined,
      ordering: '-created_at',
    };

    // Ouvrir un onglet vide dans le contexte du clic (évite le popup blocker)
    const reportWindow = window.open('', '_blank');
    if (reportWindow) {
      try {
        reportWindow.document.write(
          '<!doctype html><html><head><title>Rapport PDF</title></head>' +
            '<body style="font-family:system-ui,sans-serif;padding:2rem;color:#0a2a66;">' +
            '<p>Génération du rapport PDF en cours…</p></body></html>',
        );
        reportWindow.document.close();
      } catch {
        // Ignore : certains navigateurs bloquent document.write cross-origin
      }
    }

    this.bankingApi.downloadReportPdf(query, this.depotId()).subscribe({
      next: (blob) => {
        this.downloadingReport.set(false);
        if (!blob || blob.size === 0) {
          if (reportWindow && !reportWindow.closed) {
            reportWindow.close();
          }
          this.toast.error('Le rapport PDF reçu est vide.');
          return;
        }

        const url = URL.createObjectURL(blob);
        if (reportWindow && !reportWindow.closed) {
          reportWindow.location.href = url;
        } else {
          // Popup bloqué → fallback
          window.open(url, '_blank', 'noopener,noreferrer');
        }
        // Libère l'URL blob après 60s (le temps que le PDF charge)
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: (err: ApiError) => {
        this.downloadingReport.set(false);
        if (reportWindow && !reportWindow.closed) {
          reportWindow.close();
        }
        this.toast.error(
          err?.message || 'Impossible de générer le rapport PDF.',
        );
      },
    });
  }

  protected loadDashboard(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    let accountLoaded = false;
    let globalLoaded = false;
    let listLoaded = false;
    let hadError: string | null = null;

    const finishIfReady = () => {
      if (accountLoaded && globalLoaded && listLoaded) {
        if (hadError && !this.account() && !this.globalSummary() && this.recentTransactions().length === 0) {
          this.errorMsg.set(hadError);
        }
        this.loading.set(false);
      }
    };

    if (this.needsDepot()) return;

    // 1. COMPTE BANCAIRE
    this.bankingApi.getAccount(this.depotId()).subscribe({
      next: (acc) => {
        this.account.set(acc);
        accountLoaded = true;
        finishIfReady();
      },
      error: (err: ApiError) => {
        hadError = isDepotMissing(err)
          ? 'Veuillez sélectionner un dépôt pour afficher les données.'
          : err?.message || 'Erreur lors du chargement du compte.';
        accountLoaded = true;
        finishIfReady();
      },
    });

    // 2. SOLDE GLOBAL (SANS FILTRE)
    this.bankingApi.getSummary({}, this.depotId()).subscribe({
      next: (sum) => {
        this.globalSummary.set(sum);
        globalLoaded = true;
        finishIfReady();
      },
      error: (err: ApiError) => {
        hadError = isDepotMissing(err)
          ? 'Veuillez sélectionner un dépôt pour afficher les données.'
          : err?.message || 'Erreur lors du chargement du solde global.';
        globalLoaded = true;
        finishIfReady();
      },
    });

    // 3. TRANSACTIONS DE LA PÉRIODE (CALCUL DES TOTAUX)
    this.bankingApi
      .listTransactions({ 
        date_from: this.dateFrom(), 
        date_to: this.dateTo(),
        ordering: '-created_at', 
        page: 1, 
        page_size: 100 
      }, this.depotId())
      .subscribe({
        next: (res) => {
          const txs = res.results ?? [];
          this.recentTransactions.set(txs);

          let totalDep = 0n;
          let totalWit = 0n;
          let countDep = 0;
          let countWit = 0;

          for (const tx of txs) {
            const amt = parseDecimalToScaled(tx.amount, 2);
            if (tx.direction === 'DEPOSIT') {
              totalDep += amt;
              countDep++;
            } else if (tx.direction === 'WITHDRAWAL') {
              totalWit += amt;
              countWit++;
            }
          }

          this.periodSummary.set({
            total_deposits: formatScaled(totalDep, 2),
            total_withdrawals: formatScaled(totalWit, 2),
            count_deposits: countDep,
            count_withdrawals: countWit,
          });

          listLoaded = true;
          finishIfReady();
        },
        error: (err: ApiError) => {
          hadError = isDepotMissing(err)
            ? 'Veuillez sélectionner un dépôt pour afficher les données.'
            : err?.message || 'Erreur lors du chargement des mouvements.';
          listLoaded = true;
          finishIfReady();
        },
      });
  }
}




