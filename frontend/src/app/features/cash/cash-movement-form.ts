import { Component, HostListener, computed, effect, inject, input, output, signal } from '@angular/core';

import {
  CASH_EXPENSE_CATEGORY_OPTIONS,
  CASH_PAYMENT_METHOD_OPTIONS,
  CashApiService,
  CashDirection,
  CashExpenseCategory,
  CashMovement,
  CashPaymentMethod,
} from '../../core/cash/cash.api';
import { ApiError } from '../../core/orders/orders.api';
import { ToastService } from '../../core/toast/toast';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);
const ALLOWED_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png']);

function todayDateInputValue(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeDecimalAmountInput(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return cleaned;
}

@Component({
  selector: 'app-cash-movement-form',
  template: `
    <div
      class="cash-form-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-form-title"
      (click)="onBackdropClick()"
    >
      <section class="jd-form-panel" (click)="$event.stopPropagation()">
        <div class="jd-form-panel__header">
          <div>
            <span class="jd-form-panel__eyebrow">
              {{
                isExpense()
                  ? 'Sortie de caisse · POST cash/movements/out/'
                  : 'Entrée manuelle · POST cash/movements/in/'
              }}
            </span>
            <h2 id="cash-form-title" class="jd-form-panel__title">
              {{ isExpense() ? 'Nouvelle dépense' : 'Nouvelle entrée' }}
            </h2>
            <p class="jd-form-panel__subtitle">
              @if (isExpense()) {
                Valide directement une dépense et met à jour le grand livre de caisse.
              } @else {
                Enregistre une entrée manuelle. Les encaissements de commandes sont créés automatiquement.
              }
            </p>
          </div>
          <button
            type="button"
            class="jd-btn-close"
            (click)="close.emit()"
            [disabled]="submitting()"
            aria-label="Fermer le formulaire"
          >
            ✕
          </button>
        </div>

        @if (globalError(); as gErr) {
          <div class="jd-alert-error" role="alert">{{ gErr }}</div>
        }

        <form class="jd-form-grid" (ngSubmit)="onSubmit()" novalidate>
          <div class="jd-field">
            <label class="jd-label" for="cm-amount">
              Montant (FCFA) <span class="req">*</span>
            </label>
            <input
              id="cm-amount"
              type="text"
              inputmode="decimal"
              class="jd-control"
              [class.jd-control--invalid]="!!amountError()"
              placeholder="Ex. 25000"
              [value]="amount()"
              (input)="onAmountInput($event)"
              [disabled]="submitting()"
            />
            @if (amountError(); as err) {
              <span class="jd-field-error">{{ err }}</span>
            }
          </div>

          <div class="jd-field">
            <label class="jd-label" for="cm-method">
              Moyen de paiement <span class="req">*</span>
            </label>
            <select
              id="cm-method"
              class="jd-control"
              [class.jd-control--invalid]="!!methodError()"
              [value]="paymentMethod()"
              (change)="onMethodChange($event)"
              [disabled]="submitting()"
            >
              @for (m of paymentMethods; track m.value) {
                <option [value]="m.value">{{ m.label }}</option>
              }
            </select>
            @if (methodError(); as err) {
              <span class="jd-field-error">{{ err }}</span>
            }
          </div>

          @if (isExpense()) {
            <div class="jd-field">
              <label class="jd-label" for="cm-category">
                Catégorie <span class="req">*</span>
              </label>
              <select
                id="cm-category"
                class="jd-control"
                [class.jd-control--invalid]="!!categoryError()"
                [value]="expenseCategory()"
                (change)="onCategoryChange($event)"
                [disabled]="submitting()"
              >
                @for (c of expenseCategories; track c.value) {
                  <option [value]="c.value">{{ c.label }}</option>
                }
              </select>
              @if (categoryError(); as err) {
                <span class="jd-field-error">{{ err }}</span>
              }
            </div>
          }

          <div class="jd-field">
            <label class="jd-label" for="cm-date">Date</label>
            <input
              id="cm-date"
              type="date"
              class="jd-control"
              [value]="date()"
              (change)="onDateChange($event)"
              [disabled]="submitting()"
            />
          </div>

          <div class="jd-field jd-field--span2">
            <label class="jd-label" for="cm-description">
              {{ isExpense() ? 'Description' : 'Motif' }}
              @if (isExpense()) {
                <span class="req">*</span>
              } @else {
                <span class="opt">(facultatif)</span>
              }
            </label>
            <input
              id="cm-description"
              type="text"
              class="jd-control"
              [class.jd-control--invalid]="!!descriptionError()"
              [placeholder]="
                isExpense()
                  ? 'Précisez la nature de la dépense...'
                  : 'Précisez le motif de l’entrée...'
              "
              [value]="description()"
              (input)="onDescriptionInput($event)"
              [disabled]="submitting()"
            />
            @if (descriptionError(); as err) {
              <span class="jd-field-error">{{ err }}</span>
            }
          </div>

          <div class="jd-field jd-field--span2">
            <label class="jd-label" for="cm-attachment">
              Justificatif <span class="opt">(facultatif · PDF, JPG, JPEG, PNG · max 5 Mo)</span>
            </label>
            <div class="jd-upload-row">
              <input
                id="cm-attachment"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                class="jd-file"
                (change)="onFileSelected($event)"
                [disabled]="submitting()"
              />
              @if (attachment(); as file) {
                <span class="jd-file-badge">
                  {{ file.name }} · {{ formatFileSize(file.size) }}
                  <button
                    type="button"
                    class="jd-file-remove"
                    (click)="clearAttachment()"
                    [disabled]="submitting()"
                  >
                    Retirer
                  </button>
                </span>
              }
            </div>
            @if (attachmentError(); as err) {
              <span class="jd-field-error">{{ err }}</span>
            }
          </div>

          <div class="jd-form-footer jd-field--span2">
            <button
              type="button"
              class="jd-btn-outline"
              (click)="close.emit()"
              [disabled]="submitting()"
            >
              Annuler
            </button>
            <button
              type="submit"
              class="jd-btn-orange"
              [disabled]="submitting()"
            >
              @if (submitting()) {
                Enregistrement en cours…
              } @else {
                Enregistrer
              }
            </button>
          </div>
        </form>
      </section>
    </div>
  `,
  styles: [`
    .cash-form-backdrop {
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

    .jd-form-panel {
      width: min(100%, 40rem);
      max-height: 92dvh;
      overflow-y: auto;
      background: #ffffff;
      border: 1px solid #d8e1ee;
      border-top: 3px solid #ea580c;
      border-radius: 12px;
      padding: 1.35rem 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1.1rem;
      box-shadow: 0 24px 48px rgba(10, 42, 102, 0.22);
    }

    .jd-form-panel__header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 1rem;
    }

    .jd-form-panel__eyebrow {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #1d4ed8;
      margin-bottom: 0.2rem;
    }

    .jd-form-panel__title {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .jd-form-panel__subtitle {
      margin: 0.25rem 0 0;
      font-size: 0.85rem;
      color: #475569;
    }

    .jd-btn-close {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0a2a66;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
    }

    .jd-alert-error {
      padding: 0.75rem 1rem;
      border-radius: 8px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.86rem;
      font-weight: 600;
    }

    .jd-form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.95rem 1.15rem;
    }

    .jd-field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 0;
    }

    .jd-field--span2 {
      grid-column: span 2;
    }

    .jd-label {
      font-size: 0.82rem;
      font-weight: 600;
      color: #0a2a66;
    }

    .req {
      color: #ea580c;
      font-weight: 700;
    }

    .opt {
      color: #64748b;
      font-weight: 500;
    }

    .jd-control {
      width: 100%;
      box-sizing: border-box;
      padding: 0.56rem 0.75rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.9rem;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }

    .jd-control:focus {
      outline: none;
      border-color: #1d4ed8;
      box-shadow: 0 0 0 3px rgba(29, 78, 216, 0.12);
    }

    .jd-control--invalid {
      border-color: #dc2626;
    }

    .jd-upload-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .jd-file {
      font-size: 0.84rem;
      color: #334155;
    }

    .jd-file-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.25rem 0.65rem;
      border-radius: 999px;
      background: #eff6ff;
      color: #0a2a66;
      font-size: 0.8rem;
      font-weight: 600;
    }

    .jd-file-remove {
      border: none;
      background: transparent;
      color: #b91c1c;
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
      padding: 0;
    }

    .jd-field-error {
      font-size: 0.79rem;
      font-weight: 600;
      color: #dc2626;
    }

    .jd-form-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.75rem;
      padding-top: 0.35rem;
      border-top: 1px solid #f1f5f9;
    }

    .jd-btn-outline {
      padding: 0.58rem 1.05rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0a2a66;
      font-weight: 600;
      font-size: 0.88rem;
      cursor: pointer;
    }

    .jd-btn-orange {
      padding: 0.6rem 1.3rem;
      border-radius: 8px;
      border: 1px solid #ea580c;
      background: #ea580c;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.9rem;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(234, 88, 12, 0.22);
    }

    .jd-btn-orange:hover:not(:disabled) {
      background: #c2410c;
      border-color: #c2410c;
    }

    .jd-btn-orange:disabled,
    .jd-btn-outline:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    @media (max-width: 768px) {
      .jd-form-panel {
        padding: 1.05rem;
      }

      .jd-form-grid {
        grid-template-columns: 1fr;
      }

      .jd-field--span2 {
        grid-column: span 1;
      }

      .jd-form-footer {
        flex-direction: column-reverse;
        align-items: stretch;
      }
    }
  `],
})
export class CashMovementFormComponent {
  private readonly cashApi = inject(CashApiService);
  private readonly toast = inject(ToastService);

  readonly direction = input<CashDirection>('IN');
  readonly created = output<CashMovement>();
  readonly close = output<void>();

  protected readonly paymentMethods = CASH_PAYMENT_METHOD_OPTIONS;
  protected readonly expenseCategories = CASH_EXPENSE_CATEGORY_OPTIONS;
  protected readonly isExpense = computed<boolean>(() => this.direction() === 'OUT');

  protected readonly amount = signal<string>('');
  protected readonly paymentMethod = signal<CashPaymentMethod>('CASH');
  protected readonly expenseCategory = signal<CashExpenseCategory>('TRANSPORT');
  protected readonly date = signal<string>(todayDateInputValue());
  protected readonly description = signal<string>('');
  protected readonly attachment = signal<File | null>(null);

  protected readonly submitting = signal<boolean>(false);
  protected readonly globalError = signal<string | null>(null);
  protected readonly amountError = signal<string | null>(null);
  protected readonly methodError = signal<string | null>(null);
  protected readonly categoryError = signal<string | null>(null);
  protected readonly descriptionError = signal<string | null>(null);
  protected readonly attachmentError = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.direction();
      this.resetFormState();
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscapeKey(): void {
    if (!this.submitting()) {
      this.close.emit();
    }
  }

  protected onBackdropClick(): void {
    if (!this.submitting()) {
      this.close.emit();
    }
  }

  private resetFormState(): void {
    this.amount.set('');
    this.paymentMethod.set('CASH');
    this.expenseCategory.set('TRANSPORT');
    this.date.set(todayDateInputValue());
    this.description.set('');
    this.attachment.set(null);
    this.clearErrors();
  }

  private clearErrors(): void {
    this.globalError.set(null);
    this.amountError.set(null);
    this.methodError.set(null);
    this.categoryError.set(null);
    this.descriptionError.set(null);
    this.attachmentError.set(null);
  }

  protected onAmountInput(event: Event): void {
    this.amount.set((event.target as HTMLInputElement).value);
    this.amountError.set(null);
    this.globalError.set(null);
  }

  protected onMethodChange(event: Event): void {
    this.paymentMethod.set((event.target as HTMLSelectElement).value as CashPaymentMethod);
    this.methodError.set(null);
  }

  protected onCategoryChange(event: Event): void {
    this.expenseCategory.set(
      (event.target as HTMLSelectElement).value as CashExpenseCategory,
    );
    this.categoryError.set(null);
  }

  protected onDateChange(event: Event): void {
    this.date.set((event.target as HTMLInputElement).value);
  }

  protected onDescriptionInput(event: Event): void {
    this.description.set((event.target as HTMLInputElement).value);
    this.descriptionError.set(null);
    this.globalError.set(null);
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files && input.files.length > 0 ? input.files[0] : null;
    this.attachmentError.set(null);

    if (!file) {
      this.attachment.set(null);
      return;
    }

    const ext = file.name.includes('.')
      ? file.name.split('.').pop()!.toLowerCase()
      : '';
    const mimeOk = ALLOWED_MIME_TYPES.has(file.type.toLowerCase());
    const extOk = ALLOWED_EXTENSIONS.has(ext);

    if (!mimeOk && !extOk) {
      input.value = '';
      this.attachment.set(null);
      this.attachmentError.set('Formats acceptés : PDF, JPG, JPEG ou PNG.');
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      input.value = '';
      this.attachment.set(null);
      this.attachmentError.set('Le justificatif ne doit pas dépasser 5 Mo.');
      return;
    }

    this.attachment.set(file);
  }

  protected clearAttachment(): void {
    this.attachment.set(null);
    this.attachmentError.set(null);
  }

  protected formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} o`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} Ko`;
    return `${(kb / 1024).toFixed(2)} Mo`;
  }

  protected onSubmit(): void {
    if (this.submitting()) return;
    this.clearErrors();

    const normalizedAmount = normalizeDecimalAmountInput(this.amount());
    let hasClientError = false;

    if (!normalizedAmount) {
      this.amountError.set('Saisissez un montant valide supérieur à 0.');
      hasClientError = true;
    }

    if (!this.paymentMethod()) {
      this.methodError.set('Sélectionnez un moyen de paiement.');
      hasClientError = true;
    }

    if (this.isExpense() && !this.description().trim()) {
      this.descriptionError.set('La description est obligatoire pour une dépense.');
      hasClientError = true;
    }

    if (hasClientError || !normalizedAmount) {
      this.globalError.set('Veuillez corriger les champs signalés avant d’enregistrer.');
      return;
    }

    this.submitting.set(true);

    if (this.isExpense()) {
      this.cashApi
        .createCashOut({
          amount: normalizedAmount,
          payment_method: this.paymentMethod(),
          expense_category: this.expenseCategory(),
          description: this.description().trim(),
          date: this.date() || undefined,
          attachment: this.attachment(),
        })
        .subscribe({
          next: (createdMv) => {
            this.submitting.set(false);
            this.toast.success(`Dépense enregistrée (${createdMv.reference}).`);
            this.created.emit(createdMv);
          },
          error: (err: ApiError) => this.handleApiError(err),
        });
    } else {
      this.cashApi
        .createCashIn({
          amount: normalizedAmount,
          payment_method: this.paymentMethod(),
          description: this.description().trim() || undefined,
          date: this.date() || undefined,
          attachment: this.attachment(),
        })
        .subscribe({
          next: (createdMv) => {
            this.submitting.set(false);
            this.toast.success(`Entrée enregistrée (${createdMv.reference}).`);
            this.created.emit(createdMv);
          },
          error: (err: ApiError) => this.handleApiError(err),
        });
    }
  }

  private handleApiError(err: ApiError): void {
    this.submitting.set(false);
    const fieldErrors = err?.errors ?? {};

    if (Array.isArray(fieldErrors['amount']) && fieldErrors['amount'].length > 0) {
      this.amountError.set(fieldErrors['amount'].join(' '));
    }
    if (
      Array.isArray(fieldErrors['payment_method']) &&
      fieldErrors['payment_method'].length > 0
    ) {
      this.methodError.set(fieldErrors['payment_method'].join(' '));
    }
    if (
      Array.isArray(fieldErrors['expense_category']) &&
      fieldErrors['expense_category'].length > 0
    ) {
      this.categoryError.set(fieldErrors['expense_category'].join(' '));
    }
    if (
      Array.isArray(fieldErrors['description']) &&
      fieldErrors['description'].length > 0
    ) {
      this.descriptionError.set(fieldErrors['description'].join(' '));
    }
    if (
      Array.isArray(fieldErrors['attachment']) &&
      fieldErrors['attachment'].length > 0
    ) {
      this.attachmentError.set(fieldErrors['attachment'].join(' '));
    }

    this.globalError.set(
      err?.message ||
        "Impossible d'enregistrer l'opération de caisse. Vérifiez les champs saisis.",
    );
  }
}
