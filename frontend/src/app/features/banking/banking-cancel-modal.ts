import { Component, computed, inject, input, output, signal } from '@angular/core';

import {
  BankTransaction,
  BankingApiService,
  formatBankDateTime,
  formatBankDecimal,
} from '../../core/banking/banking.api';
import { ApiError } from '../../core/orders/orders.api';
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
  selector: 'app-banking-cancel-modal',
  template: `
    <div
      class="jd-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bank-cancel-modal-title"
      (click)="onBackdropClick($event)"
    >
      <div class="jd-modal-card">
        <div class="jd-modal-head">
          <div>
            <span class="jd-eyebrow">Contre-opération · Grand livre immuable</span>
            <h2 id="bank-cancel-modal-title" class="jd-modal-title">
              Annuler l’opération {{ transaction().reference }}
            </h2>
          </div>
          <button
            type="button"
            class="jd-btn-close"
            (click)="cancelledModal.emit()"
            [disabled]="submitting()"
          >
            Fermer
          </button>
        </div>

        <div class="jd-summary-box">
          <div class="jd-summary-row">
            <span>Opération initiale</span>
            <strong>{{ transaction().reference }} ({{ transaction().direction_label }})</strong>
          </div>
          <div class="jd-summary-row">
            <span>Date</span>
            <span>{{ formatDate(transaction().created_at) }}</span>
          </div>
          <div class="jd-summary-row">
            <span>Montant</span>
            <strong
              [class.jd-text-in]="transaction().direction === 'DEPOSIT'"
              [class.jd-text-out]="transaction().direction === 'WITHDRAWAL'"
            >
              {{ formatAmount(transaction().amount) }} FCFA
            </strong>
          </div>
          <div class="jd-summary-row jd-summary-row--highlight">
            <span>Mouvement inverse créé</span>
            <strong>{{ counterOperationLabel() }} de {{ formatAmount(transaction().amount) }} FCFA</strong>
          </div>
        </div>

        @if (globalError(); as gErr) {
          <div class="jd-alert-error" role="alert">{{ gErr }}</div>
        }

        <form class="jd-form-body" (ngSubmit)="onSubmit()" novalidate>
          <div class="jd-field">
            <label class="jd-label" for="bcm-reason">
              Motif d’annulation <span class="jd-req">*</span>
            </label>
            <textarea
              id="bcm-reason"
              rows="3"
              class="jd-control"
              placeholder="Précisez le motif obligatoire de cette annulation…"
              [value]="reason()"
              (input)="reason.set($any($event.target).value); reasonError.set(null)"
              [disabled]="submitting()"
            ></textarea>
            @if (reasonError(); as rErr) {
              <span class="jd-field-error">{{ rErr }}</span>
            }
          </div>

          <div class="jd-field">
            <label class="jd-label" for="bcm-attachment">
              Justificatif de contre-opération (PDF, JPG, JPEG, PNG — 5 Mo max)
              <span class="jd-req">*</span>
            </label>
            <input
              id="bcm-attachment"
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

          <div class="jd-modal-actions">
            <button
              type="button"
              class="jd-btn-secondary"
              (click)="cancelledModal.emit()"
              [disabled]="submitting()"
            >
              Conserver l’opération
            </button>
            <button
              type="submit"
              class="jd-btn-danger"
              [disabled]="submitting()"
            >
              {{ submitting() ? 'Annulation en cours…' : 'Confirmer l’annulation' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  `,
  styles: [`
    .jd-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(10, 42, 102, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 60;
    }

    .jd-modal-card {
      width: 100%;
      max-width: 540px;
      max-height: 90vh;
      overflow-y: auto;
      background: #ffffff;
      border-radius: 12px;
      border: 1px solid #cbd5e1;
      border-top: 3px solid #ea580c;
      padding: 1.2rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 0.95rem;
      box-shadow: 0 12px 32px rgba(10, 42, 102, 0.18);
    }

    .jd-modal-head {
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

    .jd-modal-title {
      margin: 0.15rem 0 0;
      font-size: 1.06rem;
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

    .jd-summary-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 0.75rem 0.9rem;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      font-size: 0.84rem;
    }

    .jd-summary-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      color: #334155;
    }

    .jd-summary-row--highlight {
      margin-top: 0.25rem;
      padding-top: 0.5rem;
      border-top: 1px dashed #cbd5e1;
      color: #0a2a66;
    }

    .jd-text-in {
      color: #15803d;
    }

    .jd-text-out {
      color: #b91c1c;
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
      gap: 0.9rem;
    }

    .jd-field {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
    }

    .jd-label {
      font-size: 0.8rem;
      font-weight: 600;
      color: #0a2a66;
    }

    .jd-req {
      color: #ea580c;
    }

    .jd-control,
    .jd-file-input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.5rem 0.7rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 0.86rem;
      color: #0f172a;
      background: #ffffff;
      font-family: inherit;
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

    .jd-modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.65rem;
      flex-wrap: wrap;
      padding-top: 0.25rem;
    }

    .jd-btn-secondary {
      padding: 0.52rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0a2a66;
      font-weight: 600;
      font-size: 0.84rem;
      cursor: pointer;
    }

    .jd-btn-danger {
      padding: 0.54rem 1rem;
      border-radius: 8px;
      border: 1px solid #ea580c;
      background: #ea580c;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.84rem;
      cursor: pointer;
    }

    .jd-btn-danger:hover:not(:disabled) {
      background: #c2410c;
      border-color: #c2410c;
    }
  `],
})
export class BankingCancelModalComponent {
  private readonly bankingApi = inject(BankingApiService);
  private readonly toast = inject(ToastService);

  readonly transaction = input.required<BankTransaction>();
  readonly depotId = input<number | null>(null);
  readonly cancelledDone = output<BankTransaction>();
  readonly cancelledModal = output<void>();

  protected readonly formatAmount = formatBankDecimal;
  protected readonly formatDate = formatBankDateTime;

  protected readonly counterOperationLabel = computed<string>(() =>
    this.transaction().direction === 'DEPOSIT'
      ? 'Retrait (contre-opération)'
      : 'Dépôt (contre-opération)',
  );

  protected readonly reason = signal<string>('');
  protected readonly selectedFile = signal<File | null>(null);
  protected readonly submitting = signal<boolean>(false);

  protected readonly globalError = signal<string | null>(null);
  protected readonly reasonError = signal<string | null>(null);
  protected readonly attachmentError = signal<string | null>(null);

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget && !this.submitting()) {
      this.cancelledModal.emit();
    }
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
    const el = document.getElementById('bcm-attachment') as HTMLInputElement | null;
    if (el) el.value = '';
  }

  protected onSubmit(): void {
    if (this.submitting()) return;

    this.globalError.set(null);
    this.reasonError.set(null);
    this.attachmentError.set(null);

    const trimmedReason = this.reason().trim();
    const file = this.selectedFile();
    let hasErr = false;

    if (!trimmedReason) {
      this.reasonError.set('Le motif d’annulation est obligatoire.');
      hasErr = true;
    }

    if (!file) {
      this.attachmentError.set('Le justificatif de la contre-opération est obligatoire.');
      hasErr = true;
    }

    if (hasErr || !file) return;

    this.submitting.set(true);
    this.bankingApi
      .cancelTransaction(
        this.transaction().id,
        {
          reason: trimmedReason,
          attachment: file,
        },
        this.depotId(),
      )
      .subscribe({
        next: (counterOp) => {
          this.submitting.set(false);
          this.toast.success(
            `Opération annulée. Contre-opération ${counterOp.reference} créée.`,
          );
          this.cancelledDone.emit(counterOp);
        },
        error: (err: ApiError) => {
          this.submitting.set(false);
          const errs = err?.errors ?? {};
          if (errs['reason']?.length) {
            this.reasonError.set(errs['reason'].join(' '));
          }
          if (errs['attachment']?.length) {
            this.attachmentError.set(errs['attachment'].join(' '));
          }
          if (errs['depot']?.length || errs['depot_id']?.length) {
            this.globalError.set(
              'Veuillez sélectionner un dépôt pour annuler cette opération.',
            );
          }
          if (errs['detail']?.length) {
            this.globalError.set(errs['detail'].join(' '));
          } else if (err?.message && !errs['depot']?.length && !errs['depot_id']?.length) {
            this.globalError.set(err.message);
          }
        },
      });
  }
}
