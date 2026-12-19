import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';

import {
  BankAccountHistoryEntry,
  BankingApiService,
} from '../../core/banking/banking.api';
import { ApiError } from '../../core/orders/orders.api';
import { isDepotMissing } from '../../core/banking/banking.api';

@Component({
  selector: 'app-banking-account-history',
  template: `
    <div
      class="jd-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bah-title"
      (click)="onBackdropClick($event)"
    >
      <div class="jd-modal-card">
        <div class="jd-modal-head">
          <div>
            <span class="jd-eyebrow">Historique du compte bancaire</span>
            <h2 id="bah-title" class="jd-modal-title">Modifications du compte</h2>
          </div>
          <button type="button" class="jd-btn-close" (click)="closed.emit()">
            Fermer
          </button>
        </div>

        @if (loading()) {
          <div class="jd-state-box" role="status">
            <div class="jd-spinner" aria-hidden="true"></div>
            <p class="jd-state-title">Chargement de l’historique…</p>
          </div>
        } @else if (notAvailable()) {
          <div class="jd-state-box">
            <p class="jd-state-title">Historique disponible prochainement</p>
            <p class="jd-state-desc">
              Le backend n’expose pas encore l’historique des modifications du compte bancaire.
            </p>
          </div>
        } @else if (errorMsg(); as err) {
          <div class="jd-alert-error" role="alert">{{ err }}</div>
        } @else if (entries().length === 0) {
          <div class="jd-state-box">
            <p class="jd-state-title">Aucune modification enregistrée</p>
            <p class="jd-state-desc">
              Le compte bancaire n’a pas été modifié depuis sa création.
            </p>
          </div>
        } @else {
          <div class="jd-history-list">
            @for (entry of entries(); track entry.id) {
              <article class="jd-history-item">
                <div class="jd-history-head">
                  <strong>{{ entry.actor?.username || 'Utilisateur inconnu' }}</strong>
                  <span class="jd-history-date">{{ formatDate(entry.created_at) }}</span>
                </div>
                <ul class="jd-history-fields">
                  @for (field of entry.changed_fields; track field) {
                    <li>
                      <span class="jd-field-name">{{ field }}</span>
                      <span class="jd-field-before">{{ formatValue(entry, field, 'before') }}</span>
                      <span class="jd-field-arrow">→</span>
                      <span class="jd-field-after">{{ formatValue(entry, field, 'after') }}</span>
                    </li>
                  }
                </ul>
              </article>
            }
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .jd-modal-backdrop {
      position: fixed; inset: 0; z-index: 60;
      display: flex; align-items: center; justify-content: center;
      padding: 1rem; background: rgba(10, 42, 102, 0.45);
    }
    .jd-modal-card {
      width: min(100%, 44rem); max-height: 90vh; overflow-y: auto;
      background: #fff; border-radius: 12px; border: 1px solid #cbd5e1;
      border-top: 3px solid #0a2a66; padding: 1.2rem 1.35rem;
      display: flex; flex-direction: column; gap: 0.95rem;
      box-shadow: 0 12px 32px rgba(10, 42, 102, 0.18);
    }
    .jd-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.75rem; }
    .jd-eyebrow { font-size: 0.72rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #1d4ed8; }
    .jd-modal-title { margin: 0.15rem 0 0; font-size: 1.08rem; font-weight: 700; color: #0a2a66; }
    .jd-btn-close {
      border: 1px solid #cbd5e1; background: #f8fafc; color: #0a2a66;
      border-radius: 8px; padding: 0.35rem 0.7rem; font-size: 0.8rem;
      font-weight: 600; cursor: pointer;
    }
    .jd-alert-error {
      padding: 0.65rem 0.85rem; border-radius: 8px; background: #fef2f2;
      border: 1px solid #fecaca; color: #991b1b; font-size: 0.84rem; font-weight: 600;
    }
    .jd-state-box {
      padding: 1.8rem 1rem; text-align: center; display: flex;
      flex-direction: column; align-items: center; gap: 0.5rem;
    }
    .jd-state-title { margin: 0; font-weight: 700; color: #0a2a66; font-size: 0.95rem; }
    .jd-state-desc { margin: 0; color: #64748b; font-size: 0.85rem; }
    .jd-spinner {
      width: 24px; height: 24px; border: 3px solid #e2e8f0;
      border-top-color: #ea580c; border-radius: 999px;
      animation: jd-spin 0.75s linear infinite;
    }
    @keyframes jd-spin { to { transform: rotate(360deg); } }
    .jd-history-list { display: flex; flex-direction: column; gap: 0.75rem; }
    .jd-history-item {
      border: 1px solid #e2e8f0; border-radius: 10px;
      padding: 0.75rem 0.9rem; background: #f8fafc;
    }
    .jd-history-head {
      display: flex; justify-content: space-between;
      gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.45rem;
    }
    .jd-history-head strong { color: #0a2a66; font-size: 0.88rem; }
    .jd-history-date { color: #64748b; font-size: 0.78rem; }
    .jd-history-fields { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.25rem; }
    .jd-history-fields li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; font-size: 0.82rem; }
    .jd-field-name { font-weight: 700; color: #334155; }
    .jd-field-before { color: #b91c1c; text-decoration: line-through; }
    .jd-field-arrow { color: #64748b; }
    .jd-field-after { color: #15803d; font-weight: 700; }
  `],
})
export class BankingAccountHistoryComponent implements OnInit {
  private readonly bankingApi = inject(BankingApiService);

  readonly depotId = input<number | null>(null);
  readonly closed = output<void>();

  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly notAvailable = signal<boolean>(false);
  protected readonly entries = signal<BankAccountHistoryEntry[]>([]);

  protected readonly formatDate = (iso: string): string => {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch { return iso; }
  };

  protected readonly formatValue = (
    entry: BankAccountHistoryEntry,
    field: string,
    side: 'before' | 'after',
  ): string => {
    const bag = side === 'before' ? entry.before : entry.after;
    if (!bag || !(field in bag)) return '—';
    const v = (bag as Record<string, unknown>)[field];
    if (v === null || v === undefined || v === '') return '—';
    if (typeof v === 'boolean') return v ? 'Oui' : 'Non';
    return String(v);
  };

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.errorMsg.set(null);
    this.notAvailable.set(false);

    this.bankingApi.getAccountHistory(this.depotId(), { page: 1, page_size: 50 }).subscribe({
      next: (res) => {
        this.entries.set(res?.results ?? []);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        if (err?.status === 404 || err?.status === 501) {
          this.notAvailable.set(true);
          return;
        }
        if (isDepotMissing(err)) {
          this.errorMsg.set('Veuillez sélectionner un dépôt.');
          return;
        }
        this.errorMsg.set(err?.message || 'Impossible de charger l’historique.');
      },
    });
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closed.emit();
    }
  }
}
