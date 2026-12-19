import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';

import {
  BankTransaction,
  BankTransactionDirection,
  BankTransactionsQuery,
  BankingApiService,
  formatBankDecimal,
} from '../../core/banking/banking.api';
import { ApiError } from '../../core/orders/orders.api';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';

function parseDecimalString(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) ? val : 0;
}

function formatCentsFromDecimalStrings(values: ReadonlyArray<string>): string {
  let centsTotal = 0;
  for (const raw of values) {
    const cleaned = String(raw ?? '').trim().replace(/\s+/g, '').replace(',', '.');
    if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) continue;
    const neg = cleaned.startsWith('-');
    const unsigned = cleaned.replace(/^[+-]/, '');
    const [intPart = '0', fracPart = ''] = unsigned.split('.');
    const paddedFrac = (fracPart + '00').slice(0, 2);
    const cents =
      Number.parseInt(intPart || '0', 10) * 100 +
      Number.parseInt(paddedFrac || '0', 10);
    centsTotal += neg ? -cents : cents;
  }
  const sign = centsTotal < 0 ? '-' : '';
  const absCents = Math.abs(centsTotal);
  const intUnits = Math.floor(absCents / 100);
  const remCents = absCents % 100;
  const grouped = String(intUnits).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return remCents > 0
    ? `${sign}${grouped},${String(remCents).padStart(2, '0')}`
    : `${sign}${grouped}`;
}

@Component({
  selector: 'app-banking-reports',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="jd-reports-page">
      <app-page-header
        title="Rapports bancaires"
        subtitle="Génération de relevés PDF conformes aux filtres sélectionnés (toutes opérations correspondantes)."
      >
        <div actions class="jd-header-actions">
          @if (showDepotSelector()) {
            <div class="depot-selector">
              <label class="depot-selector__label" for="br-depot">Dépôt</label>
              <select
                id="br-depot"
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
            routerLink="/banque/operations"
            [queryParams]="{ depot: depotId() }"
            class="jd-btn-secondary"
          >
            Liste des opérations
          </a>
          <button
            type="button"
            class="jd-btn-primary"
            [disabled]="generatingPdf()"
            (click)="onGeneratePdf()"
          >
            {{ generatingPdf() ? 'Génération du PDF…' : 'Générer le rapport PDF' }}
          </button>
        </div>
      </app-page-header>

      @if (needsDepot()) {
        <div class="jd-state-box" role="status">
          <p class="jd-state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="jd-state-desc">Utilisez le sélecteur « Dépôt » en haut de page.</p>
        </div>
      }

      @if (pdfError(); as pErr) {
        <div class="jd-alert-error" role="alert">{{ pErr }}</div>
      }

      <section class="jd-card" aria-labelledby="bank-report-filters-title">
        <div class="jd-card__head">
          <h2 id="bank-report-filters-title" class="jd-card__title">
            Critères du rapport PDF
          </h2>
          <button
            type="button"
            class="jd-btn-secondary jd-btn-sm"
            (click)="resetFilters()"
            [disabled]="generatingPdf()"
          >
            Réinitialiser
          </button>
        </div>

        <div class="jd-filters-grid">
          <div class="jd-field">
            <label class="jd-label" for="br-direction">Type d’opération</label>
            <select
              id="br-direction"
              class="jd-control"
              [value]="direction()"
              (change)="onFilterChange('direction', $any($event.target).value)"
            >
              <option value="">Toutes les opérations</option>
              <option value="DEPOSIT">Dépôts</option>
              <option value="WITHDRAWAL">Retraits</option>
            </select>
          </div>

          <div class="jd-field">
            <label class="jd-label" for="br-date-from">Date de début</label>
            <input
              id="br-date-from"
              type="date"
              class="jd-control"
              [value]="dateFrom()"
              (change)="onFilterChange('date_from', $any($event.target).value)"
            />
          </div>

          <div class="jd-field">
            <label class="jd-label" for="br-date-to">Date de fin</label>
            <input
              id="br-date-to"
              type="date"
              class="jd-control"
              [value]="dateTo()"
              (change)="onFilterChange('date_to', $any($event.target).value)"
            />
          </div>

          <div class="jd-field">
            <label class="jd-label" for="br-user">Utilisateur (ID)</label>
            <input
              id="br-user"
              type="number"
              min="1"
              class="jd-control"
              placeholder="Ex. 1"
              [value]="createdBy()"
              (input)="onFilterChange('created_by', $any($event.target).value)"
            />
          </div>

          <div class="jd-field">
            <label class="jd-label" for="br-cancelled">Statut</label>
            <select
              id="br-cancelled"
              class="jd-control"
              [value]="cancelled()"
              (change)="onFilterChange('cancelled', $any($event.target).value)"
            >
              <option value="">Tous les statuts</option>
              <option value="false">Non annulées</option>
              <option value="true">Annulées</option>
            </select>
          </div>

          <div class="jd-field jd-field--span2">
            <label class="jd-label" for="br-search">Recherche mots-clés</label>
            <input
              id="br-search"
              type="search"
              class="jd-control"
              placeholder="Référence (BQ-DEP-... / BQ-WIT-...), motif ou référence externe"
              [value]="search()"
              (input)="onFilterChange('search', $any($event.target).value)"
            />
          </div>
        </div>
      </section>

      <section class="jd-card" aria-labelledby="bank-report-summary-title">
        <div class="jd-card__head">
          <h2 id="bank-report-summary-title" class="jd-card__title">
            Filtres sélectionnés et totaux disponibles avant génération
          </h2>
          @if (loadingPreview()) {
            <span class="jd-muted-tag">Actualisation des totaux…</span>
          }
        </div>

        <div class="jd-chips-wrap">
          @for (chip of activeFilterChips(); track chip.label) {
            <span class="jd-chip">
              <strong>{{ chip.label }} :</strong> {{ chip.value }}
            </span>
          }
        </div>

        @if (previewError(); as prevErr) {
          <div class="jd-alert-error" role="alert">{{ prevErr }}</div>
        } @else {
          <div class="jd-kpi-grid">
            <article class="jd-kpi">
              <span class="jd-kpi__label">Opérations correspondantes</span>
              <strong class="jd-kpi__value">{{ matchedTotalCount() }}</strong>
              <span class="jd-kpi__meta">
                {{ loadedTransactions().length }} ligne(s) analysée(s)
              </span>
            </article>

            <article class="jd-kpi">
              <span class="jd-kpi__label">Total dépôts (sélection)</span>
              <strong class="jd-kpi__value jd-text-in">
                {{ filteredDepositsFormatted() }} FCFA
              </strong>
              <span class="jd-kpi__meta">{{ filteredDepositsCount() }} dépôt(s)</span>
            </article>

            <article class="jd-kpi">
              <span class="jd-kpi__label">Total retraits (sélection)</span>
              <strong class="jd-kpi__value jd-text-out">
                {{ filteredWithdrawalsFormatted() }} FCFA
              </strong>
              <span class="jd-kpi__meta">{{ filteredWithdrawalsCount() }} retrait(s)</span>
            </article>

            <article class="jd-kpi jd-kpi--featured">
              <span class="jd-kpi__label">Solde net (sélection)</span>
              <strong class="jd-kpi__value">{{ filteredNetFormatted() }} FCFA</strong>
              <span class="jd-kpi__meta">Dépôts − retraits sur la sélection</span>
            </article>
          </div>
        }

        <div class="jd-footer-cta">
          <button
            type="button"
            class="jd-btn-primary"
            [disabled]="generatingPdf()"
            (click)="onGeneratePdf()"
          >
            {{ generatingPdf() ? 'Génération du rapport PDF…' : 'Générer le rapport PDF' }}
          </button>
        </div>
      </section>
    </section>
  `,
  styles: [`
    .jd-reports-page {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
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
      background: #f4f7fc;
      border: 1px solid #e3e8f0;
      font-size: 0.82rem;
      font-weight: 600;
      color: #0a2a66;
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

    .jd-btn-sm {
      padding: 0.4rem 0.75rem;
      font-size: 0.8rem;
    }

    .jd-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-top: 3px solid #0a2a66;
      border-radius: 12px;
      padding: 1.2rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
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
      font-size: 1.05rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .jd-muted-tag {
      font-size: 0.8rem;
      font-weight: 600;
      color: #1d4ed8;
    }

    .jd-filters-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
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
      padding: 0.5rem 0.68rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.86rem;
    }

    .jd-chips-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }

    .jd-chip {
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      color: #0a2a66;
      border-radius: 999px;
      padding: 0.25rem 0.7rem;
      font-size: 0.78rem;
    }

    .jd-kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.95rem;
    }

    .jd-kpi {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 0.95rem 1.05rem;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .jd-kpi--featured {
      background: #eff6ff;
      border-color: #93c5fd;
    }

    .jd-kpi__label {
      font-size: 0.73rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #64748b;
    }

    .jd-kpi__value {
      font-size: 1.22rem;
      font-weight: 800;
      color: #0a2a66;
    }

    .jd-kpi__meta {
      font-size: 0.76rem;
      color: #64748b;
    }

    .jd-text-in {
      color: #15803d !important;
    }

    .jd-text-out {
      color: #b91c1c !important;
    }

    .jd-alert-error {
      padding: 0.7rem 0.9rem;
      border-radius: 8px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      font-size: 0.84rem;
      font-weight: 600;
    }

    .jd-footer-cta {
      display: flex;
      justify-content: flex-end;
      padding-top: 0.25rem;
    }

    @media (max-width: 1024px) {
      .jd-kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .jd-filters-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 768px) {
      .jd-kpi-grid,
      .jd-filters-grid {
        grid-template-columns: 1fr;
      }

      .jd-field--span2 {
        grid-column: span 1;
      }
    }
  `],
})
export class BankingReportsComponent implements OnInit {
  private readonly bankingApi = inject(BankingApiService);
  private readonly toast = inject(ToastService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly formatDecimal = formatBankDecimal;

  protected readonly direction = signal<'' | BankTransactionDirection>('');
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');
  protected readonly createdBy = signal<string>('');
  protected readonly cancelled = signal<'' | 'true' | 'false'>('');
  protected readonly search = signal<string>('');

  protected readonly loadedTransactions = signal<BankTransaction[]>([]);
  protected readonly matchedTotalCount = signal<number>(0);
  protected readonly loadingPreview = signal<boolean>(false);
  protected readonly previewError = signal<string | null>(null);

  protected readonly generatingPdf = signal<boolean>(false);
  protected readonly pdfError = signal<string | null>(null);

  protected readonly activeFilterChips = computed<
    Array<{ label: string; value: string }>
  >(() => {
    const dirVal = this.direction();
    const dirLabel =
      dirVal === 'DEPOSIT'
        ? 'Dépôts'
        : dirVal === 'WITHDRAWAL'
          ? 'Retraits'
          : 'Toutes les opérations';

    const cancVal = this.cancelled();
    const cancLabel =
      cancVal === 'true'
        ? 'Annulées uniquement'
        : cancVal === 'false'
          ? 'Non annulées uniquement'
          : 'Tous statuts';

    return [
      { label: 'Type', value: dirLabel },
      { label: 'Début', value: this.dateFrom() || 'Non définie' },
      { label: 'Fin', value: this.dateTo() || 'Non définie' },
      {
        label: 'Utilisateur',
        value: this.createdBy().trim() ? `ID ${this.createdBy().trim()}` : 'Tous',
      },
      { label: 'Statut', value: cancLabel },
      {
        label: 'Recherche',
        value: this.search().trim() ? this.search().trim() : 'Aucune',
      },
    ];
  });

  protected readonly filteredDepositsCount = computed<number>(
    () =>
      this.loadedTransactions().filter((t) => t.direction === 'DEPOSIT').length,
  );

  protected readonly filteredWithdrawalsCount = computed<number>(
    () =>
      this.loadedTransactions().filter((t) => t.direction === 'WITHDRAWAL').length,
  );

  protected readonly filteredDepositsFormatted = computed<string>(() => {
    const amounts = this.loadedTransactions()
      .filter((t) => t.direction === 'DEPOSIT')
      .map((t) => t.amount);
    return formatCentsFromDecimalStrings(amounts);
  });

  protected readonly filteredWithdrawalsFormatted = computed<string>(() => {
    const amounts = this.loadedTransactions()
      .filter((t) => t.direction === 'WITHDRAWAL')
      .map((t) => t.amount);
    return formatCentsFromDecimalStrings(amounts);
  });

  protected readonly filteredNetFormatted = computed<string>(() => {
    const depNum = parseDecimalString(
      this.filteredDepositsFormatted().replace(/\s+/g, '').replace(',', '.'),
    );
    const witNum = parseDecimalString(
      this.filteredWithdrawalsFormatted().replace(/\s+/g, '').replace(',', '.'),
    );
    const diff = depNum - witNum;
    return formatCentsFromDecimalStrings([String(diff.toFixed(2))]);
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
        this.loadedTransactions.set([]);
        this.matchedTotalCount.set(0);
        this.loadingPreview.set(false);
        this.previewError.set(null);
        return;
      }
      this.refreshPreview();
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
      queryParams: { depot: valid },
      queryParamsHandling: 'merge',
    });
  }

  private currentQuery(): BankTransactionsQuery {
    return {
      direction: this.direction(),
      date_from: this.dateFrom(),
      date_to: this.dateTo(),
      created_by: this.createdBy().trim(),
      cancelled: this.cancelled(),
      search: this.search().trim(),
    };
  }

  protected onFilterChange(
    key: 'direction' | 'date_from' | 'date_to' | 'created_by' | 'cancelled' | 'search',
    value: string,
  ): void {
    if (key === 'direction') this.direction.set(value as '' | BankTransactionDirection);
    if (key === 'date_from') this.dateFrom.set(value);
    if (key === 'date_to') this.dateTo.set(value);
    if (key === 'created_by') this.createdBy.set(value);
    if (key === 'cancelled') this.cancelled.set(value as '' | 'true' | 'false');
    if (key === 'search') this.search.set(value);
    this.refreshPreview();
  }

  protected resetFilters(): void {
    this.direction.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.createdBy.set('');
    this.cancelled.set('');
    this.search.set('');
    this.refreshPreview();
  }

  protected refreshPreview(): void {
    if (this.needsDepot()) return;
    this.loadingPreview.set(true);
    this.previewError.set(null);

    this.bankingApi
      .listTransactions(
        {
          ...this.currentQuery(),
          page: 1,
          page_size: 100,
          ordering: '-created_at',
        },
        this.depotId(),
      )
      .subscribe({
        next: (res) => {
          this.loadedTransactions.set(res.results ?? []);
          this.matchedTotalCount.set(res.count ?? (res.results?.length ?? 0));
          this.loadingPreview.set(false);
        },
        error: (err: ApiError) => {
          this.loadingPreview.set(false);
          this.previewError.set(
            err?.message || 'Impossible de calculer les totaux pour ces filtres.',
          );
        },
      });
  }

  protected onGeneratePdf(): void {
    if (this.generatingPdf()) return;
    if (this.needsDepot()) return;
    this.generatingPdf.set(true);
    this.pdfError.set(null);

    this.bankingApi.downloadReportPdf(this.currentQuery(), this.depotId()).subscribe({
      next: (blob) => {
        this.generatingPdf.set(false);
        if (!blob || blob.size === 0) {
          this.pdfError.set('Le document PDF reçu est vide.');
          return;
        }
        const pdfBlob =
          blob.type && blob.type.includes('pdf')
            ? blob
            : new Blob([blob], { type: 'application/pdf' });

        if (typeof URL !== 'undefined' && URL.createObjectURL) {
          const url = URL.createObjectURL(pdfBlob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `rapport-bancaire-${new Date().toISOString().slice(0, 10)}.pdf`;
          link.rel = 'noopener noreferrer';
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        this.toast.success('Rapport PDF généré et téléchargé.');
      },
      error: (err: ApiError) => {
        this.generatingPdf.set(false);
        this.pdfError.set(
          err?.message || 'Échec de génération du rapport PDF.',
        );
      },
    });
  }
}
