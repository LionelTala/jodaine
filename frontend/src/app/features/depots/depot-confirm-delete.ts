import { Component, EventEmitter, Input, Output } from '@angular/core';

import { Depot } from '../../core/models/depot.model';

@Component({
  selector: 'app-depot-confirm-delete',
  template: `
    @if (open && depot) {
      <div
        class="modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-depot-title"
        (click)="onBackdropClick($event)"
      >
        <div class="modal-card">
          <div class="modal-header">
            <h2 id="delete-depot-title">Confirmer la suppression</h2>
            <button type="button" class="close-btn" aria-label="Fermer" (click)="cancel.emit()">
              ×
            </button>
          </div>

          <p class="confirm-text">
            Supprimer le dépôt « <strong>{{ depot.name }}</strong> » ? Cette action est irréversible.
          </p>

          @if (conflictError) {
            <div class="conflict-alert" role="alert">
              Impossible de supprimer : ce dépôt contient des données (utilisateurs, produits, etc.)
            </div>
          } @else if (errorMessage) {
            <div class="conflict-alert" role="alert">{{ errorMessage }}</div>
          }

          <div class="modal-actions">
            <button
              type="button"
              class="btn-danger"
              [disabled]="deleting"
              (click)="confirm.emit(depot)"
            >
              {{ deleting ? 'Suppression…' : 'Supprimer' }}
            </button>
            <button type="button" class="btn-secondary" [disabled]="deleting" (click)="cancel.emit()">
              Annuler
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(10, 42, 102, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 400;
    }

    .modal-card {
      width: 100%;
      max-width: 28rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.4rem;
      box-shadow: 0 18px 40px rgba(10, 42, 102, 0.2);
    }

    .modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 0.9rem;
    }

    .modal-header h2 {
      margin: 0;
      font-size: 1.15rem;
      color: var(--jd-navy);
    }

    .close-btn {
      border: 1px solid var(--jd-border);
      border-radius: 0.45rem;
      background: var(--jd-card);
      width: 2rem;
      height: 2rem;
      cursor: pointer;
    }

    .confirm-text {
      margin: 0 0 1rem;
      font-size: 0.92rem;
      color: var(--jd-text);
      line-height: 1.45;
    }

    .conflict-alert {
      background: #fff5f5;
      border: 1px solid var(--jd-danger);
      color: var(--jd-danger);
      border-radius: 0.55rem;
      padding: 0.7rem 0.85rem;
      font-size: 0.85rem;
      font-weight: 600;
      margin-bottom: 1rem;
    }

    .modal-actions {
      display: flex;
      gap: 0.65rem;
      justify-content: flex-end;
    }

    .btn-danger {
      border: 0;
      border-radius: 0.5rem;
      background: var(--jd-danger);
      color: #ffffff;
      font-weight: 700;
      padding: 0.55rem 0.95rem;
      cursor: pointer;
    }

    .btn-danger:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .btn-secondary {
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-weight: 600;
      padding: 0.55rem 0.9rem;
      cursor: pointer;
    }
  `],
})
export class DepotConfirmDeleteComponent {
  @Input() depot: Depot | null = null;
  @Input() open = false;
  @Input() deleting = false;
  @Input() conflictError = false;
  @Input() errorMessage: string | null = null;

  @Output() readonly confirm = new EventEmitter<Depot>();
  @Output() readonly cancel = new EventEmitter<void>();

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget && !this.deleting) {
      this.cancel.emit();
    }
  }
}