import { Component, HostListener, OnInit, computed, effect, inject, input, output, signal } from '@angular/core';

import { AuthService } from '../../core/auth/auth.service';
import {
  BankSummary,
  BankTransaction,
  BankTransactionDirection,
  BankingApiService,
  formatBankDecimal,
} from '../../core/banking/banking.api';
import { Depot } from '../../core/models/depot.model';
import { ApiError } from '../../core/orders/orders.api';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png'];
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

@Component({
  selector: 'app-banking-operation-form',
  template: `
    <section class="jd-form-card" aria-labelledby="bank-op-form-title">
      <div class="jd-form-card__head">
        <div>
          <span class="jd-eyebrow">
            {{ isDeposit() ? 'Nouveau dépôt bancaire' : 'Nouveau retrait bancaire' }}
          </span>
          <h2 id="bank-op-form-title" class="jd-form-card__title">
            {{
              isDeposit()
                ? 'Enregistrer un dépôt'
                : 'Enregistrer un retrait'
            }}
          </h2>
        </div>
        <button
          type="button"
          class="jd-btn-close"
          (click)="cancelledForm.emit()"
          [disabled]="submitting()"
        >
          Fermer
        </button>
      </div>

      @if (!isDeposit()) {
        <div class="jd-balance-banner" role="status">
          <span class="jd-balance-banner__label">Solde disponible :</span>
          @if (loadingSummary()) {
            <strong class="jd-balance-banner__value">Chargement…</strong>
          } @else {
            <strong class="jd-balance-banner__value">
              {{ formatAmount(summary()?.balance) }} FCFA
            </strong>
          }
        </div>
      }

      @if (globalError(); as gErr) {
        <div class="jd-alert-error" role="alert">{{ gErr }}</div>
      }

      <form class="jd-form-body" (submit)="onSubmit($event)" novalidate>
        <div class="jd-form-grid">
          @if (isAdmin()) {
            <div class="jd-field jd-field--span2">
              <label class="jd-label" for="bof-depot">
                Dépôt <span class="jd-req">*</span>
              </label>
              <select
                id="bof-depot"
                class="jd-control"
                [class.jd-control--invalid]="!!depotError()"
                [value]="selectedDepotId() ?? ''"
                (change)="onDepotChange($event)"
                [disabled]="submitting()"
              >
                <option value="">— Sélectionner un dépôt —</option>
                @for (d of depots(); track d.id) {
                  <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
                }
              </select>
              @if (depotError(); as dErr) {
                <span class="jd-field-error">{{ dErr }}</span>
              }
            </div>
          }

          <div class="jd-field">
            <label class="jd-label" for="bof-amount">
              Montant (FCFA) <span class="jd-req">*</span>
            </label>
            <input
              id="bof-amount"
              type="text"
              inputmode="decimal"
              class="jd-control"
              placeholder="Ex. 50000"
              [value]="amount()"
              (input)="amount.set($any($event.target).value); amountError.set(null)"
              [disabled]="submitting()"
            />
            @if (amountError(); as aErr) {
              <span class="jd-field-error">{{ aErr }}</span>
            }
          </div>

          <div class="jd-field">
            <label class="jd-label" for="bof-date">Date</label>
            <input
              id="bof-date"
              type="date"
              class="jd-control"
              [value]="operationDate()"
              (change)="operationDate.set($any($event.target).value)"
              [disabled]="submitting()"
            />
          </div>


          <div class="jd-field">
            <div class="jd-label-row">
              <label class="jd-label" for="bof-desc">Motif</label>
              @if (isDeposit()) {
                <button
                  type="button"
                  class="jd-preset-btn"
                  (click)="applyInitialDepositMotif()"
                  [disabled]="submitting()"
                >
                  Dépôt initial — Mise en service
                </button>
              }
            </div>
            <input
              id="bof-desc"
              type="text"
              class="jd-control"
              placeholder="Motif de l’opération"
              [value]="description()"
              (input)="description.set($any($event.target).value); descriptionError.set(null)"
              [disabled]="submitting()"
            />
            @if (descriptionError(); as dErr) {
              <span class="jd-field-error">{{ dErr }}</span>
            }
          </div>

          <div class="jd-field jd-field--span2">
            <label class="jd-label" for="bof-attachment">
              Justificatif (facultatif — PDF, JPG, JPEG, PNG, 5 Mo max)
            </label>
            <input
              id="bof-attachment"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              class="jd-file-input"
              (change)="onFileSelected($event)"
              [disabled]="submitting()"
            />
            @if (selectedFile(); as f) {
              <div class="jd-file-meta">
                <span>Fichier : <strong>{{ f.name }}</strong></span>
                <button
                  type="button"
                  class="jd-link-btn"
                  (click)="clearFile()"
                  [disabled]="submitting()"
                >
                  Retirer
                </button>
              </div>
            }
            @if (attachmentError(); as fErr) {
              <span class="jd-field-error">{{ fErr }}</span>
            }
          </div>
        </div>

        <div class="jd-form-actions">
          <button
            type="button"
            class="jd-btn-secondary"
            (click)="cancelledForm.emit()"
            [disabled]="submitting()"
          >
            Annuler
          </button>
          <button
            type="submit"
            class="jd-btn-primary"
            [disabled]="submitting()"
          >
            {{
              submitting()
                ? 'Validation en cours…'
                : isDeposit()
                  ? 'Valider le dépôt'
                  : 'Valider le retrait'
            }}
          </button>
        </div>
      </form>
    </section>
  `,
  styles: [`
    .jd-form-card {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-top: 3px solid #ea580c;
      border-radius: 12px;
      padding: 1.2rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 0.95rem;
      box-shadow: 0 2px 6px rgba(10, 42, 102, 0.06);
    }

    .jd-form-card__head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .jd-eyebrow {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1d4ed8;
    }

    .jd-form-card__title {
      margin: 0.15rem 0 0;
      font-size: 1.08rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .jd-btn-close {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0a2a66;
      border-radius: 8px;
      padding: 0.35rem 0.7rem;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .jd-balance-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.65rem 0.9rem;
      border-radius: 8px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      color: #0a2a66;
      font-size: 0.88rem;
    }

    .jd-balance-banner__value {
      font-size: 0.98rem;
      font-weight: 800;
      color: #0a2a66;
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

    .jd-form-body {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .jd-form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.85rem 1rem;
    }

    .jd-field {
      display: flex;
      flex-direction: column;
      gap: 0.32rem;
      min-width: 0;
    }

    .jd-field--span2 {
      grid-column: span 2;
    }

    .jd-label-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .jd-label {
      font-size: 0.8rem;
      font-weight: 600;
      color: #0a2a66;
    }

    .jd-req {
      color: #ea580c;
    }

    .jd-preset-btn {
      border: 1px solid #fed7aa;
      background: #fff7ed;
      color: #c2410c;
      border-radius: 6px;
      padding: 0.16rem 0.5rem;
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;
    }

    .jd-control,
    .jd-file-input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.5rem 0.7rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 0.88rem;
      color: #0f172a;
      background: #ffffff;
    }

    .jd-control--invalid {
      border-color: #dc2626;
    }

    .jd-file-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.8rem;
      color: #334155;
      background: #f8fafc;
      padding: 0.4rem 0.65rem;
      border-radius: 6px;
    }

    .jd-link-btn {
      border: none;
      background: transparent;
      color: #b91c1c;
      font-size: 0.78rem;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }

    .jd-field-error {
      font-size: 0.78rem;
      font-weight: 600;
      color: #b91c1c;
    }

    .jd-form-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.65rem;
      flex-wrap: wrap;
    }

    .jd-btn-primary {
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
      padding: 0.54rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0a2a66;
      font-weight: 600;
      font-size: 0.86rem;
      cursor: pointer;
    }

    @media (max-width: 768px) {
      .jd-form-grid {
        grid-template-columns: 1fr;
      }

      .jd-field--span2 {
        grid-column: span 1;
      }
    }
  `],
})
export class BankingOperationFormComponent implements OnInit {
  private readonly bankingApi = inject(BankingApiService);
  private readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);

  readonly direction = input.required<BankTransactionDirection>();
  readonly depotId = input<number | null>(null);
  readonly created = output<BankTransaction>();
  readonly cancelledForm = output<void>();

  protected readonly formatAmount = formatBankDecimal;
  protected readonly isDeposit = computed<boolean>(() => this.direction() === 'DEPOSIT');

  protected readonly isAdmin = computed<boolean>(() => {
    const u = this.auth.user();
    if (!u) return false;
    return u.role === 'ADMIN' || u.role === 'SUPER_ADMIN';
  });

  protected readonly depots = signal<Depot[]>([]);
  protected readonly selectedDepotId = signal<number | null>(null);
  protected readonly depotError = signal<string | null>(null);

  protected readonly summary = signal<BankSummary | null>(null);
  protected readonly loadingSummary = signal<boolean>(false);
  protected readonly submitting = signal<boolean>(false);

  protected readonly amount = signal<string>('');
  protected readonly operationDate = signal<string>(this.todayIso());
  protected readonly description = signal<string>('');
  protected readonly selectedFile = signal<File | null>(null);

  protected readonly globalError = signal<string | null>(null);
  protected readonly amountError = signal<string | null>(null);
  protected readonly descriptionError = signal<string | null>(null);
  protected readonly attachmentError = signal<string | null>(null);

  ngOnInit(): void {
    if (this.isAdmin()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => {
          const list = res.results ?? [];
          this.depots.set(list);
          const fromInput = this.depotId();
          if (fromInput !== null && list.some((d) => d.id === fromInput)) {
            this.selectedDepotId.set(fromInput);
          }
        },
        error: () => {
          this.depots.set([]);
        },
      });
    }

    if (!this.isDeposit()) {
      this.loadSummary();
    }
  }

  protected onDepotChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    const parsed = val ? Number.parseInt(val, 10) : null;
    const valid = parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    this.selectedDepotId.set(valid);
    this.depotError.set(null);
  }

  @HostListener('document:keydown.escape')
  protected onEscapeKey(): void {
    if (!this.submitting()) {
      this.cancelledForm.emit();
    }
  }

  private todayIso(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  private loadSummary(): void {
    this.loadingSummary.set(true);
    this.bankingApi.getSummary({}, this.isAdmin() ? this.selectedDepotId() : this.depotId()).subscribe({
      next: (s) => {
        this.summary.set(s);
        this.loadingSummary.set(false);
      },
      error: () => {
        this.loadingSummary.set(false);
      },
    });
  }

  protected applyInitialDepositMotif(): void {
    this.description.set('Dépôt initial — Mise en service');
    this.descriptionError.set(null);
  }

  protected onFileSelected(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    const file = inputEl?.files && inputEl.files.length > 0 ? inputEl.files[0] : null;
    this.attachmentError.set(null);

    if (!file) {
      this.selectedFile.set(null);
      return;
    }

    const lowerName = file.name.toLowerCase();
    const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    const hasAllowedMime =
      !file.type || ALLOWED_MIME_TYPES.has(file.type.toLowerCase());

    if (!hasAllowedExt || !hasAllowedMime) {
      this.selectedFile.set(null);
      this.attachmentError.set(
        'Format non autorisé. Formats acceptés : PDF, JPG, JPEG, PNG.',
      );
      if (inputEl) inputEl.value = '';
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      this.selectedFile.set(null);
      this.attachmentError.set('La taille du justificatif dépasse la limite de 5 Mo.');
      if (inputEl) inputEl.value = '';
      return;
    }

    this.selectedFile.set(file);
  }

  protected clearFile(): void {
    this.selectedFile.set(null);
    this.attachmentError.set(null);
    const fileEl = document.getElementById('bof-attachment') as HTMLInputElement | null;
    if (fileEl) fileEl.value = '';
  }

  private normalizeDecimal(raw: string): string | null {
    const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
    const num = Number.parseFloat(cleaned);
    if (!Number.isFinite(num) || num <= 0) return null;
    return cleaned;
  }

  protected onSubmit(event?: Event): void {
    event?.preventDefault();

    this.globalError.set(null);
    this.amountError.set(null);
    this.descriptionError.set(null);
    this.attachmentError.set(null);
    this.depotError.set(null);

    const normalizedAmount = this.normalizeDecimal(this.amount());
    const file = this.selectedFile();

    let hasClientError = false;

    if (!normalizedAmount) {
      this.amountError.set('Saisissez un montant strictement supérieur à 0.');
      hasClientError = true;
    }

    if (this.isAdmin() && this.selectedDepotId() === null) {
      this.depotError.set('Veuillez sélectionner un dépôt.');
      hasClientError = true;
    }

    if (hasClientError || !normalizedAmount) {
      return;
    }

    this.submitting.set(true);

    const payload: {
      amount: string;
      description: string;
      date: string;
      attachment?: File;
    } = {
      amount: normalizedAmount,
      description: this.description().trim(),
      date: this.operationDate(),
    };
    if (file) {
      payload.attachment = file;
    }

    const payloadDepotId = this.isAdmin() ? this.selectedDepotId() : null;

    const request$ = this.isDeposit()
      ? this.bankingApi.createDeposit(payload, payloadDepotId)
      : this.bankingApi.createWithdrawal(payload, payloadDepotId);

    request$.subscribe({
      next: (createdTx) => {
        this.submitting.set(false);
        this.toast.success(
          this.isDeposit()
            ? `Dépôt ${createdTx.reference} enregistré.`
            : `Retrait ${createdTx.reference} enregistré.`,
        );
        this.amount.set('');
        this.description.set('');
        this.clearFile();
        this.created.emit(createdTx);
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        const fieldErrs = err?.errors ?? {};
        if (fieldErrs['amount']?.length) {
          this.amountError.set(fieldErrs['amount'].join(' '));
        }
        if (fieldErrs['depot']?.length) {
          this.depotError.set(fieldErrs['depot'].join(' '));
        }
        if (fieldErrs['depot_id']?.length) {
          this.depotError.set(fieldErrs['depot_id'].join(' '));
        }
        if (fieldErrs['attachment']?.length) {
          this.attachmentError.set(fieldErrs['attachment'].join(' '));
        }
        if (fieldErrs['description']?.length) {
          this.descriptionError.set(fieldErrs['description'].join(' '));
        }
        if (err?.message) {
          this.globalError.set(err.message);
        }
        if (!this.isDeposit() && err?.status === 400) {
          this.loadSummary();
        }
      },
    });
  }
}


