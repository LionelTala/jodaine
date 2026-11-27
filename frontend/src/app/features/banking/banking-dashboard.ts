import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import {
  BankAccount,
  BankSummary,
  BankTransaction,
  BankingApiService,
  formatBankDateTime,
  formatBankDecimal,
} from '../../core/banking/banking.api';
import { ApiError } from '../../core/orders/orders.api';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';

@Component({
  selector: 'app-banking-dashboard',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="jd-bank-page">
      <app-page-header
        title="Banque · Tableau de bord"
        subtitle="Suivi du compte bancaire unique, du solde et des derniers mouvements."
      >
        <div actions class="jd-header-actions">
          <a routerLink="/banque/operations" class="jd-btn-secondary">
            Liste des opérations
          </a>
          <a routerLink="/banque/rapports" class="jd-btn-secondary">
            Rapports PDF
          </a>
          @if (canCreate()) {
            <a
              routerLink="/banque/operations"
              [queryParams]="{ action: 'deposit' }"
              class="jd-btn-secondary"
            >
              + Nouveau dépôt
            </a>
            <a
              routerLink="/banque/operations"
              [queryParams]="{ action: 'withdrawal' }"
              class="jd-btn-primary"
            >
              + Nouveau retrait
            </a>
          }
        </div>
      </app-page-header>

      @if (loading()) {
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
          <article class="jd-kpi jd-kpi--featured">
            <span class="jd-kpi__label">Solde actuel</span>
            <strong class="jd-kpi__value">{{ formatAmount(summary()?.balance) }} FCFA</strong>
            <span class="jd-kpi__meta">Calculé par le serveur (dépôts − retraits)</span>
          </article>

          <article class="jd-kpi">
            <span class="jd-kpi__label">Total des dépôts</span>
            <strong class="jd-kpi__value jd-text-in">
              {{ formatAmount(summary()?.total_deposits) }} FCFA
            </strong>
            <span class="jd-kpi__meta">{{ summary()?.count_deposits ?? 0 }} dépôt(s)</span>
          </article>

          <article class="jd-kpi">
            <span class="jd-kpi__label">Total des retraits</span>
            <strong class="jd-kpi__value jd-text-out">
              {{ formatAmount(summary()?.total_withdrawals) }} FCFA
            </strong>
            <span class="jd-kpi__meta">{{ summary()?.count_withdrawals ?? 0 }} retrait(s)</span>
          </article>

          <article class="jd-kpi">
            <span class="jd-kpi__label">Nombre d'opérations</span>
            <strong class="jd-kpi__value">{{ totalOperationsCount() }}</strong>
            <span class="jd-kpi__meta">Dépôts et retraits enregistrés</span>
          </article>
        </div>

        <section class="jd-card" aria-labelledby="recent-bank-ops-title">
          <div class="jd-card__head">
            <h2 id="recent-bank-ops-title" class="jd-card__title">Derniers mouvements</h2>
            <a routerLink="/banque/operations" class="jd-link-action">
              Voir toutes les opérations →
            </a>
          </div>

          @if (recentTransactions().length === 0) {
            <p class="jd-empty">Aucune opération bancaire enregistrée pour le moment.</p>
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
                        <a [routerLink]="['/banque/operations']" [queryParams]="{ search: tx.reference }">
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
      font-size: 0.8rem;
      font-weight: 600;
      color: #0a2a66;
    }

    .jd-control {
      width: 100%;
      box-sizing: border-box;
      padding: 0.5rem 0.7rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 0.88rem;
      color: #0f172a;
      background: #ffffff;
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
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  protected readonly formatAmount = formatBankDecimal;
  protected readonly formatDate = formatBankDateTime;

  protected readonly canCreate = computed<boolean>(() =>
    this.auth.hasPermission('banking.create'),
  );

  protected readonly canManageAccount = computed<boolean>(() => {
    if (this.auth.hasPermission('banking.manage_account')) return true;
    const u = this.auth.user() as { role?: string; is_superuser?: boolean } | null;
    const roleUpper = String(u?.role ?? '').toUpperCase();
    return Boolean(u?.is_superuser) || roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN';
  });

  protected readonly account = signal<BankAccount | null>(null);
  protected readonly summary = signal<BankSummary | null>(null);
  protected readonly recentTransactions = signal<BankTransaction[]>([]);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly editingAccount = signal<boolean>(false);
  protected readonly savingAccount = signal<boolean>(false);
  protected readonly accountError = signal<string | null>(null);
  protected readonly editBankName = signal<string>('');
  protected readonly editAccountHolder = signal<string>('');
  protected readonly editAccountNumber = signal<string>('');
  protected readonly editExtraInfo = signal<string>('');
  protected readonly editIsActive = signal<boolean>(true);

  protected readonly totalOperationsCount = computed<number>(() => {
    const s = this.summary();
    if (!s) return 0;
    return (s.count_deposits ?? 0) + (s.count_withdrawals ?? 0);
  });

  ngOnInit(): void {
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
      })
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

  protected loadDashboard(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    let doneCount = 0;
    let hadError: string | null = null;

    const finish = () => {
      doneCount += 1;
      if (doneCount >= 3) {
        if (hadError && !this.summary() && !this.account()) {
          this.errorMsg.set(hadError);
        }
        this.loading.set(false);
      }
    };

    this.bankingApi.getAccount().subscribe({
      next: (acc) => {
        this.account.set(acc);
        finish();
      },
      error: (err: ApiError) => {
        hadError = err?.message || 'Erreur lors du chargement du compte bancaire.';
        finish();
      },
    });

    this.bankingApi.getSummary().subscribe({
      next: (sum) => {
        this.summary.set(sum);
        finish();
      },
      error: (err: ApiError) => {
        hadError = err?.message || 'Erreur lors du chargement de la synthèse bancaire.';
        finish();
      },
    });

    this.bankingApi
      .listTransactions({ ordering: '-created_at', page: 1, page_size: 10 })
      .subscribe({
        next: (res) => {
          this.recentTransactions.set(res.results ?? []);
          finish();
        },
        error: (err: ApiError) => {
          hadError = err?.message || 'Erreur lors du chargement des mouvements récents.';
          finish();
        },
      });
  }
}