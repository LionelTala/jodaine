import { Component, computed, effect, inject, input, output, signal } from '@angular/core';

import {
  CASH_EXPENSE_CATEGORY_OPTIONS,
  CASH_PAYMENT_METHOD_OPTIONS,
  CashApiService,
  CashDirection,
  CashExpenseCategory,
  CashMovement,
  CashMovementsQuery,
  CashOrigin,
  CashPaymentMethod,
  formatCashDecimal,
} from '../../core/cash/cash.api';
import { ApiError } from '../../core/orders/orders.api';
import { ToastService } from '../../core/toast/toast';

function parseScaled(raw: string | number | null | undefined, scale = 2): bigint {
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
  selector: 'app-cash-report-section',
  template: `
    <section class="report-card" aria-labelledby="cash-report-title">
      <div class="report-head">
        <div>
          <span class="report-eyebrow">Export PDF · GET /api/v1/cash/report/pdf/</span>
          <h2 id="cash-report-title" class="report-title">Rapports de caisse</h2>
          <p class="report-subtitle">
            Génère un fichier PDF couvrant toutes les opérations correspondant aux filtres sélectionnés.
          </p>
        </div>
        <button
          type="button"
          class="btn-ghost"
          (click)="close.emit()"
          [disabled]="downloadingPdf()"
        >
          Fermer
        </button>
      </div>

      @if (downloadError(); as dErr) {
        <div class="alert-error" role="alert">{{ dErr }}</div>
      }

      <div class="report-filters-grid">
        <div class="field">
          <label class="label" for="rep-direction">Type d'opérations</label>
          <select
            id="rep-direction"
            class="select"
            [value]="direction()"
            (change)="onSelect('direction', $event)"
          >
            <option value="">Toutes les opérations</option>
            <option value="IN">Entrées uniquement</option>
            <option value="OUT">Sorties uniquement</option>
          </select>
        </div>

        <div class="field">
          <label class="label" for="rep-from">Date de début</label>
          <input
            id="rep-from"
            type="date"
            class="input"
            [value]="dateFrom()"
            (change)="onInput('date_from', $event)"
          />
        </div>

        <div class="field">
          <label class="label" for="rep-to">Date de fin</label>
          <input
            id="rep-to"
            type="date"
            class="input"
            [value]="dateTo()"
            (change)="onInput('date_to', $event)"
          />
        </div>

        <div class="field">
          <label class="label" for="rep-category">Catégorie</label>
          <select
            id="rep-category"
            class="select"
            [value]="expenseCategory()"
            (change)="onSelect('expense_category', $event)"
          >
            <option value="">Toutes catégories</option>
            @for (c of expenseCategories; track c.value) {
              <option [value]="c.value">{{ c.label }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label class="label" for="rep-method">Moyen de paiement</label>
          <select
            id="rep-method"
            class="select"
            [value]="paymentMethod()"
            (change)="onSelect('payment_method', $event)"
          >
            <option value="">Tous les moyens</option>
            @for (m of paymentMethods; track m.value) {
              <option [value]="m.value">{{ m.label }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label class="label" for="rep-author">Employé responsable (ID)</label>
          <input
            id="rep-author"
            type="number"
            min="1"
            class="input"
            placeholder="ID utilisateur"
            [value]="createdBy()"
            (input)="onInput('created_by', $event)"
          />
        </div>

        <div class="field">
          <label class="label" for="rep-origin">Origine de l'opération</label>
          <select
            id="rep-origin"
            class="select"
            [value]="origin()"
            (change)="onSelect('origin', $event)"
          >
            <option value="">Toutes origines</option>
            <option value="ORDER">Commande</option>
            <option value="MANUAL">Opération manuelle</option>
          </select>
        </div>

        <div class="field">
          <label class="label" for="rep-search">Recherche</label>
          <input
            id="rep-search"
            type="search"
            class="input"
            placeholder="Référence ou description..."
            [value]="search()"
            (input)="onInput('search', $event)"
          />
        </div>
      </div>

      <div class="applied-summary-box">
        <div class="applied-tags">
          <span class="applied-label">Filtres sélectionnés :</span>
          @for (chip of activeFilterChips(); track chip) {
            <span class="filter-chip">{{ chip }}</span>
          }
        </div>

        @if (previewLoading()) {
          <p class="preview-status">Calcul de l'aperçu des totaux…</p>
        } @else if (previewError(); as pErr) {
          <p class="preview-error">{{ pErr }}</p>
        } @else {
          <div class="preview-totals">
            <div class="mini-kpi">
              <span>Opérations</span>
              <strong>{{ previewCount() }}</strong>
            </div>
            <div class="mini-kpi">
              <span>Total entrées</span>
              <strong class="amount-in">{{ previewTotalIn() }} FCFA</strong>
            </div>
            <div class="mini-kpi">
              <span>Total sorties</span>
              <strong class="amount-out">{{ previewTotalOut() }} FCFA</strong>
            </div>
            <div class="mini-kpi">
              <span>Solde net</span>
              <strong>{{ previewNet() }} FCFA</strong>
            </div>
          </div>
          @if (previewTruncated()) {
            <p class="preview-note">
              Aperçu calculé sur les 100 premières opérations correspondantes ; le PDF backend inclut l'intégralité des {{ previewCount() }} opérations.
            </p>
          }
        }
      </div>

      <div class="report-actions">
        <button
          type="button"
          class="btn-primary-orange"
          (click)="onGeneratePdf()"
          [disabled]="downloadingPdf()"
        >
          @if (downloadingPdf()) {
            Génération du PDF…
          } @else {
            Générer le rapport PDF
          }
        </button>
      </div>
    </section>
  `,
  styles: [`
    .report-card {
      background: #ffffff;
      border: 1px solid #d8e1ee;
      border-top: 3px solid #0a2a66;
      border-radius: 12px;
      padding: 1.25rem 1.4rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
      box-shadow: 0 2px 10px rgba(10, 42, 102, 0.05);
    }

    .report-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 1rem;
    }

    .report-eyebrow {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1d4ed8;
      margin-bottom: 0.2rem;
    }

    .report-title {
      margin: 0;
      font-size: 1.08rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .report-subtitle {
      margin: 0.25rem 0 0;
      font-size: 0.83rem;
      color: #475569;
    }

    .btn-ghost {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0a2a66;
      border-radius: 8px;
      padding: 0.4rem 0.75rem;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
    }

    .alert-error {
      padding: 0.7rem 0.9rem;
      border-radius: 8px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.84rem;
      font-weight: 600;
    }

    .report-filters-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.75rem 0.9rem;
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
      color: #0a2a66;
    }

    .input,
    .select {
      width: 100%;
      box-sizing: border-box;
      padding: 0.5rem 0.68rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.85rem;
    }

    .applied-summary-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 0.85rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
    }

    .applied-tags {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
    }

    .applied-label {
      font-size: 0.78rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .filter-chip {
      font-size: 0.76rem;
      font-weight: 600;
      color: #0a2a66;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      padding: 0.16rem 0.58rem;
    }

    .preview-totals {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.65rem;
    }

    .mini-kpi {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 0.55rem 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      font-size: 0.78rem;
      color: #64748b;
    }

    .mini-kpi strong {
      font-size: 0.98rem;
      color: #0a2a66;
    }

    .amount-in {
      color: #15803d !important;
    }

    .amount-out {
      color: #b91c1c !important;
    }

    .preview-status,
    .preview-note {
      margin: 0;
      font-size: 0.78rem;
      color: #64748b;
    }

    .preview-error {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 600;
      color: #b91c1c;
    }

    .report-actions {
      display: flex;
      justify-content: flex-end;
    }

    .btn-primary-orange {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.62rem 1.25rem;
      border-radius: 8px;
      border: 1px solid #ea580c;
      background: #ea580c;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.9rem;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(234, 88, 12, 0.2);
    }

    .btn-primary-orange:hover:not(:disabled) {
      background: #c2410c;
      border-color: #c2410c;
    }

    .btn-primary-orange:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    @media (max-width: 960px) {
      .report-filters-grid,
      .preview-totals {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 600px) {
      .report-filters-grid,
      .preview-totals {
        grid-template-columns: 1fr;
      }

      .report-actions .btn-primary-orange {
        width: 100%;
      }
    }
  `],
})
export class CashReportSectionComponent {
  private readonly cashApi = inject(CashApiService);
  private readonly toast = inject(ToastService);

  readonly initialFilters = input<CashMovementsQuery>({});
  readonly depotId = input<number | null>(null);
  readonly close = output<void>();

  protected readonly paymentMethods = CASH_PAYMENT_METHOD_OPTIONS;
  protected readonly expenseCategories = CASH_EXPENSE_CATEGORY_OPTIONS;
  protected readonly formatAmount = formatCashDecimal;

  protected readonly direction = signal<'' | CashDirection>('');
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');
  protected readonly expenseCategory = signal<'' | CashExpenseCategory>('');
  protected readonly paymentMethod = signal<'' | CashPaymentMethod>('');
  protected readonly createdBy = signal<string>('');
  protected readonly origin = signal<'' | CashOrigin>('');
  protected readonly search = signal<string>('');

  protected readonly previewLoading = signal<boolean>(false);
  protected readonly previewError = signal<string | null>(null);
  protected readonly previewCount = signal<number>(0);
  protected readonly previewItems = signal<CashMovement[]>([]);

  protected readonly downloadingPdf = signal<boolean>(false);
  protected readonly downloadError = signal<string | null>(null);

  protected readonly previewTruncated = computed<boolean>(
    () => this.previewCount() > this.previewItems().length,
  );

  protected readonly previewTotalIn = computed<string>(() => {
    let sum = 0n;
    for (const mv of this.previewItems()) {
      if (mv.direction === 'IN') sum += parseScaled(mv.amount, 2);
    }
    return formatScaled(sum, 2);
  });

  protected readonly previewTotalOut = computed<string>(() => {
    let sum = 0n;
    for (const mv of this.previewItems()) {
      if (mv.direction === 'OUT') sum += parseScaled(mv.amount, 2);
    }
    return formatScaled(sum, 2);
  });

  protected readonly previewNet = computed<string>(() => {
    const net =
      parseScaled(this.previewTotalIn(), 2) - parseScaled(this.previewTotalOut(), 2);
    return formatScaled(net, 2);
  });

  protected readonly currentQuery = computed<CashMovementsQuery>(() => ({
    direction: this.direction(),
    date_from: this.dateFrom(),
    date_to: this.dateTo(),
    expense_category: this.expenseCategory(),
    payment_method: this.paymentMethod(),
    created_by: this.createdBy().trim(),
    origin: this.origin(),
    search: this.search().trim(),
  }));

  protected readonly activeFilterChips = computed<string[]>(() => {
    const chips: string[] = [];
    const d = this.direction();
    if (d === 'IN') chips.push('Type : Entrées');
    else if (d === 'OUT') chips.push('Type : Sorties');
    else chips.push('Type : Toutes les opérations');

    if (this.dateFrom()) chips.push(`Du ${this.dateFrom()}`);
    if (this.dateTo()) chips.push(`Au ${this.dateTo()}`);

    const ec = this.expenseCategory();
    if (ec) {
      const lbl =
        this.expenseCategories.find((x) => x.value === ec)?.label ?? ec;
      chips.push(`Catégorie : ${lbl}`);
    }

    const pm = this.paymentMethod();
    if (pm) {
      const lbl =
        this.paymentMethods.find((x) => x.value === pm)?.label ?? pm;
      chips.push(`Moyen : ${lbl}`);
    }

    if (this.createdBy().trim()) {
      chips.push(`Responsable ID : ${this.createdBy().trim()}`);
    }

    const orig = this.origin();
    if (orig === 'ORDER') chips.push('Origine : Commande');
    else if (orig === 'MANUAL') chips.push('Origine : Opération manuelle');

    if (this.search().trim()) {
      chips.push(`Recherche : "${this.search().trim()}"`);
    }

    return chips;
  });

  constructor() {
    effect(() => {
      const init = this.initialFilters();
      this.direction.set(init.direction ?? '');
      this.dateFrom.set(init.date_from ?? '');
      this.dateTo.set(init.date_to ?? '');
      this.expenseCategory.set(init.expense_category ?? '');
      this.paymentMethod.set(init.payment_method ?? '');
      this.createdBy.set(init.created_by !== undefined ? String(init.created_by) : '');
      this.origin.set(init.origin ?? '');
      this.search.set(init.search ?? '');
    });

    effect(() => {
      const q = this.currentQuery();
      this.refreshPreview(q);
    });
  }

  protected onSelect(
    field: 'direction' | 'expense_category' | 'payment_method' | 'origin',
    event: Event,
  ): void {
    const val = (event.target as HTMLSelectElement).value;
    if (field === 'direction') this.direction.set(val as '' | CashDirection);
    if (field === 'expense_category') {
      this.expenseCategory.set(val as '' | CashExpenseCategory);
    }
    if (field === 'payment_method') {
      this.paymentMethod.set(val as '' | CashPaymentMethod);
    }
    if (field === 'origin') this.origin.set(val as '' | CashOrigin);
  }

  protected onInput(
    field: 'date_from' | 'date_to' | 'created_by' | 'search',
    event: Event,
  ): void {
    const val = (event.target as HTMLInputElement).value;
    if (field === 'date_from') this.dateFrom.set(val);
    if (field === 'date_to') this.dateTo.set(val);
    if (field === 'created_by') this.createdBy.set(val);
    if (field === 'search') this.search.set(val);
  }

  protected onGeneratePdf(): void {
    if (this.downloadingPdf()) return;
    this.downloadingPdf.set(true);
    this.downloadError.set(null);

    this.cashApi.downloadReportPdf(this.currentQuery(), this.depotId()).subscribe({
      next: (blob: Blob) => {
        this.downloadingPdf.set(false);
        const pdfBlob =
          blob.type && blob.type.includes('pdf')
            ? blob
            : new Blob([blob], { type: 'application/pdf' });
        const objectUrl = window.URL.createObjectURL(pdfBlob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = 'rapport_caisse.pdf';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1500);
        this.toast.success('Rapport PDF généré (rapport_caisse.pdf).');
      },
      error: (err: ApiError) => {
        this.downloadingPdf.set(false);
        this.downloadError.set(
          err?.message || 'Impossible de générer le rapport PDF.',
        );
      },
    });
  }

  private refreshPreview(query: CashMovementsQuery): void {
    this.previewLoading.set(true);
    this.previewError.set(null);

    this.cashApi
      .listMovements({
        ...query,
        page: 1,
        page_size: 100,
      }, this.depotId())
      .subscribe({
        next: (res) => {
          this.previewItems.set(res.results ?? []);
          this.previewCount.set(res.count ?? (res.results?.length ?? 0));
          this.previewLoading.set(false);
        },
        error: (err: ApiError) => {
          this.previewError.set(
            err?.message || "Impossible de calculer l'aperçu des totaux.",
          );
          this.previewLoading.set(false);
        },
      });
  }
}


