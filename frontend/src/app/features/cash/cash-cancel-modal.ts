import { Component, computed, inject, input, output, signal } from '@angular/core';

import {
  CashApiService,
  CashMovement,
  formatCashDateTime,
  formatCashDecimal,
} from '../../core/cash/cash.api';
import { ApiError } from '../../core/orders/orders.api';
import { ToastService } from '../../core/toast/toast';

@Component({
  selector: 'app-cash-cancel-modal',
  template: `
    <div
      class="cancel-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-modal-title"
    >
      <div class="cancel-card">
        <div class="cancel-head">
          <div>
            <span class="cancel-eyebrow">Contre-opération · POST cash/movements/{{ movement().id }}/cancel/</span>
            <h2 id="cancel-modal-title" class="cancel-title">
              Annuler l'opération {{ movement().reference }}
            </h2>
            <p class="cancel-subtitle">
              L'opération initiale reste conservée dans l'historique et une contre-opération inverse est créée.
            </p>
          </div>
          <button
            type="button"
            class="btn-close"
            (click)="close.emit()"
            [disabled]="submitting()"
            aria-label="Fermer"
          >
            ✕
          </button>
        </div>

        <div class="preview-box">
          <div class="preview-col">
            <span class="preview-tag">Opération initiale</span>
            <strong>{{ movement().reference }}</strong>
            <span class="preview-meta">
              {{ movement().direction_label }} · {{ formatDate(movement().created_at) }}
            </span>
            <span
              class="preview-amount"
              [class.amount-in]="movement().direction === 'IN'"
              [class.amount-out]="movement().direction === 'OUT'"
            >
              {{ movement().direction === 'IN' ? '+' : '-' }}{{ formatAmount(movement().amount) }} FCFA
            </span>
          </div>

          <div class="preview-arrow" aria-hidden="true">⇄</div>

          <div class="preview-col preview-col--counter">
            <span class="preview-tag">Mouvement inverse généré</span>
            <strong>{{ counterDirectionLabel() }}</strong>
            <span class="preview-meta">
              Moyen : {{ movement().payment_method_label }}
            </span>
            <span
              class="preview-amount"
              [class.amount-in]="counterDirection() === 'IN'"
              [class.amount-out]="counterDirection() === 'OUT'"
            >
              {{ counterDirection() === 'IN' ? '+' : '-' }}{{ formatAmount(movement().amount) }} FCFA
            </span>
          </div>
        </div>

        @if (errorMsg(); as err) {
          <div class="alert-box" role="alert">{{ err }}</div>
        }

        <form class="cancel-form" (ngSubmit)="onConfirm()" novalidate>
          <div class="field">
            <label class="label" for="cancel-reason-input">
              Motif d'annulation <span class="req">*</span>
            </label>
            <textarea
              id="cancel-reason-input"
              rows="3"
              class="textarea"
              [class.textarea--invalid]="!!reasonError()"
              placeholder="Indiquez obligatoirement le motif de cette annulation..."
              [value]="reason()"
              (input)="onReasonInput($event)"
              [disabled]="submitting()"
            ></textarea>
            @if (reasonError(); as rErr) {
              <span class="field-error">{{ rErr }}</span>
            }
          </div>

          <div class="modal-actions">
            <button
              type="button"
              class="btn-secondary"
              (click)="close.emit()"
              [disabled]="submitting()"
            >
              Fermer
            </button>
            <button
              type="button"
              class="btn-danger-confirm"
              (click)="triggerConfirm()"
              [disabled]="submitting()"
            >
              @if (submitting()) {
                Annulation en cours…
              } @else {
                Confirmer l'annulation
              }
            </button>
          </div>
        </form>
      </div>
    </div>
  `,
  styles: [`
    .cancel-backdrop {
      position: fixed;
      inset: 0;
      z-index: 60;
      background: rgba(15, 23, 42, 0.55);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }

    .cancel-card {
      width: 100%;
      max-width: 600px;
      background: #ffffff;
      border-radius: 14px;
      border: 1px solid #d8e1ee;
      border-top: 3px solid #ea580c;
      padding: 1.35rem 1.45rem;
      box-shadow: 0 20px 44px rgba(10, 42, 102, 0.22);
      display: flex;
      flex-direction: column;
      gap: 1rem;
      max-height: 92vh;
      overflow-y: auto;
    }

    .cancel-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .cancel-eyebrow {
      display: inline-block;
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1d4ed8;
      margin-bottom: 0.2rem;
    }

    .cancel-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .cancel-subtitle {
      margin: 0.25rem 0 0;
      font-size: 0.83rem;
      color: #475569;
    }

    .btn-close {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0a2a66;
      border-radius: 8px;
      width: 32px;
      height: 32px;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
    }

    .preview-box {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      gap: 0.75rem;
      align-items: center;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 0.9rem;
    }

    .preview-col {
      display: flex;
      flex-direction: column;
      gap: 0.22rem;
      min-width: 0;
    }

    .preview-col--counter {
      text-align: right;
    }

    .preview-tag {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      color: #64748b;
    }

    .preview-meta {
      font-size: 0.78rem;
      color: #475569;
    }

    .preview-amount {
      font-size: 0.98rem;
      font-weight: 800;
    }

    .preview-arrow {
      font-size: 1.25rem;
      font-weight: 700;
      color: #0a2a66;
    }

    .amount-in {
      color: #15803d;
    }

    .amount-out {
      color: #b91c1c;
    }

    .alert-box {
      padding: 0.7rem 0.9rem;
      border-radius: 8px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.84rem;
      font-weight: 600;
    }

    .cancel-form {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .label {
      font-size: 0.82rem;
      font-weight: 600;
      color: #0a2a66;
    }

    .req {
      color: #ea580c;
      font-weight: 700;
    }

    .textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.58rem 0.75rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-family: inherit;
      font-size: 0.88rem;
      color: #0f172a;
      resize: vertical;
    }

    .textarea--invalid {
      border-color: #dc2626;
    }

    .field-error {
      font-size: 0.79rem;
      font-weight: 600;
      color: #dc2626;
    }

    .modal-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.65rem;
      flex-wrap: wrap;
    }

    .btn-secondary {
      padding: 0.56rem 1rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0a2a66;
      font-weight: 600;
      font-size: 0.86rem;
      cursor: pointer;
    }

    .btn-danger-confirm {
      padding: 0.58rem 1.15rem;
      border-radius: 8px;
      border: 1px solid #ea580c;
      background: #ea580c;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.88rem;
      cursor: pointer;
    }

    .btn-secondary:disabled,
    .btn-danger-confirm:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    @media (max-width: 600px) {
      .preview-box {
        grid-template-columns: 1fr;
      }

      .preview-col--counter {
        text-align: left;
      }

      .preview-arrow {
        text-align: center;
      }
    }
  `],
})
export class CashCancelModalComponent {
  private readonly cashApi = inject(CashApiService);
  private readonly toast = inject(ToastService);

  readonly movement = input.required<CashMovement>();
  readonly depotId = input<number | null>(null);
  readonly cancelled = output<CashMovement>();
  readonly close = output<void>();

  protected readonly formatAmount = formatCashDecimal;
  protected readonly formatDate = formatCashDateTime;

  protected readonly counterDirection = computed<'IN' | 'OUT'>(() =>
    this.movement().direction === 'IN' ? 'OUT' : 'IN',
  );

  protected readonly counterDirectionLabel = computed<string>(() =>
    this.counterDirection() === 'IN'
      ? 'Contre-opération (Entrée)'
      : 'Contre-opération (Sortie)',
  );

  protected readonly reason = signal<string>('');
  protected readonly reasonError = signal<string | null>(null);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly submitting = signal<boolean>(false);

  protected onReasonInput(event: Event): void {
    this.reason.set((event.target as HTMLTextAreaElement).value);
    this.reasonError.set(null);
    this.errorMsg.set(null);
  }

  protected triggerConfirm(): void {
    this.onConfirm();
  }

  protected onConfirm(): void {
    if (this.submitting()) return;
    const trimmed = this.reason().trim();
    if (!trimmed) {
      this.reasonError.set("Le motif d'annulation est obligatoire.");
      this.errorMsg.set('Veuillez saisir un motif avant de confirmer.');
      return;
    }

    this.submitting.set(true);
    this.errorMsg.set(null);
    this.reasonError.set(null);

    this.cashApi.cancelMovement(this.movement().id, { reason: trimmed }, this.depotId()).subscribe({
      next: (counterOp) => {
        this.submitting.set(false);
        this.toast.success(
          `Opération annulée : contre-opération ${counterOp.reference} créée.`,
        );
        this.cancelled.emit(counterOp);
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        const errs = err?.errors ?? {};
        if (Array.isArray(errs['reason']) && errs['reason'].length > 0) {
          this.reasonError.set(errs['reason'].join(' '));
        }
        const detailErr =
          Array.isArray(errs['detail']) && errs['detail'].length > 0
            ? errs['detail'].join(' ')
            : null;
        this.errorMsg.set(
          detailErr || err?.message || "Impossible d'annuler cette opération.",
        );
      },
    });
  }
}

