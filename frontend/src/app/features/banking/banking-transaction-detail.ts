import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  BankTransaction,
  BankingApiService,
  formatBankDateTime,
  formatBankDecimal,
} from '../../core/banking/banking.api';
import { ApiError } from '../../core/orders/orders.api';
import { PageHeaderComponent } from '../../shared/page-header';
import { BankingAttachmentViewerComponent } from './banking-attachment-viewer';
import { BankingCancelModalComponent } from './banking-cancel-modal';

@Component({
  selector: 'app-banking-transaction-detail',
  imports: [
    RouterLink,
    PageHeaderComponent,
    BankingAttachmentViewerComponent,
    BankingCancelModalComponent,
  ],
  template: `
    <section class="jd-detail-page">
      <app-page-header
        title="Fiche opération bancaire"
        subtitle="Consultation complète de l’opération, du justificatif et de la contre-opération éventuelle."
      >
        <div actions class="jd-header-actions">
          <a
            routerLink="/banque/operations"
            [queryParams]="{ depot: effectiveDepotId() }"
            class="jd-btn-secondary"
          >
            ← Retour aux opérations
          </a>
          @if (transaction(); as tx) {
            @if (canCancelTransaction(tx)) {
              <button
                type="button"
                class="jd-btn-primary"
                (click)="cancelTarget.set(tx)"
              >
                Annuler l’opération
              </button>
            }
          }
        </div>
      </app-page-header>

      @if (loading()) {
        <div class="jd-state-box" role="status" aria-live="polite">
          <div class="jd-spinner" aria-hidden="true"></div>
          <p class="jd-state-title">Chargement de la fiche opération…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="jd-state-box jd-state-box--error" role="alert">
          <p class="jd-state-title">Opération introuvable ou inaccessible</p>
          <p class="jd-state-desc">{{ err }}</p>
          <a
            routerLink="/banque/operations"
            [queryParams]="{ depot: effectiveDepotId() }"
            class="jd-btn-secondary"
          >
            Retour à la liste
          </a>
        </div>
      } @else if (transaction(); as tx) {
        <article class="jd-detail-card">
          <div class="jd-detail-top">
            <div>
              <span class="jd-eyebrow">Référence bancaire</span>
              <h2 class="jd-detail-ref">{{ tx.reference }}</h2>
            </div>
            <div class="jd-detail-badges">
              <span
                class="jd-pill"
                [class.jd-pill--in]="tx.direction === 'DEPOSIT'"
                [class.jd-pill--out]="tx.direction === 'WITHDRAWAL'"
              >
                {{ tx.direction_label }}
              </span>
              @if (tx.is_cancelled) {
                <span class="jd-badge jd-badge--cancel">Annulée</span>
              } @else if (tx.is_counter_operation) {
                <span class="jd-badge jd-badge--counter">Contre-opération</span>
              } @else {
                <span class="jd-badge jd-badge--valid">Validée</span>
              }
            </div>
          </div>

          <dl class="jd-dl-grid">
            <div class="jd-dl-item">
              <dt>Montant</dt>
              <dd
                class="jd-dl-amount"
                [class.jd-text-in]="tx.direction === 'DEPOSIT'"
                [class.jd-text-out]="tx.direction === 'WITHDRAWAL'"
              >
                {{ tx.direction === 'DEPOSIT' ? '+' : '-' }}{{ formatAmount(tx.amount) }} FCFA
              </dd>
            </div>

            <div class="jd-dl-item">
              <dt>Date d’enregistrement</dt>
              <dd>{{ formatDate(tx.created_at) }}</dd>
            </div>

            <div class="jd-dl-item">
              <dt>Utilisateur</dt>
              <dd>{{ tx.created_by?.username || '—' }}</dd>
            </div>

            <div class="jd-dl-item">
              <dt>Référence externe</dt>
              <dd>{{ tx.external_reference || '—' }}</dd>
            </div>

            <div class="jd-dl-item jd-dl-item--span2">
              <dt>Motif</dt>
              <dd>{{ tx.description || '—' }}</dd>
            </div>

            <div class="jd-dl-item">
              <dt>Justificatif</dt>
              <dd>
                @if (tx.has_attachment) {
                  <button
                    type="button"
                    class="jd-link-action"
                    (click)="viewerTarget.set(tx)"
                  >
                    Consulter / télécharger le justificatif
                  </button>
                } @else {
                  <span>Aucun justificatif joint</span>
                }
              </dd>
            </div>

            <div class="jd-dl-item">
              <dt>Opération inverse associée</dt>
              <dd>
                @if (tx.reversed_by) {
                  <a
                    [routerLink]="['/banque/operations', tx.reversed_by]"
                    [queryParams]="{ depot: effectiveDepotId() }"
                    class="jd-link-action"
                  >
                    Contre-opération #{{ tx.reversed_by }} →
                  </a>
                } @else if (tx.reverses) {
                  <a
                    [routerLink]="['/banque/operations', tx.reverses]"
                    [queryParams]="{ depot: effectiveDepotId() }"
                    class="jd-link-action"
                  >
                    Opération annulée #{{ tx.reverses }} →
                  </a>
                } @else {
                  <span>—</span>
                }
              </dd>
            </div>

            @if (tx.cancel_reason || tx.is_counter_operation) {
              <div class="jd-dl-item jd-dl-item--span2">
                <dt>Motif d’annulation</dt>
                <dd>{{ tx.cancel_reason || '—' }}</dd>
              </div>
            }
          </dl>
        </article>
      }

      @if (viewerTarget(); as vTx) {
        <app-banking-attachment-viewer
          [transaction]="vTx"
          [depotId]="effectiveDepotId()"
          (closed)="viewerTarget.set(null)"
        />
      }

      @if (cancelTarget(); as cTx) {
        <app-banking-cancel-modal
          [transaction]="cTx"
          [depotId]="effectiveDepotId()"
          (cancelledDone)="onCancelledDone($event)"
          (cancelledModal)="cancelTarget.set(null)"
        />
      }
    </section>
  `,
  styles: [`
    .jd-detail-page {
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

    .jd-detail-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-top: 3px solid #0a2a66;
      border-radius: 12px;
      padding: 1.25rem 1.4rem;
      display: flex;
      flex-direction: column;
      gap: 1.1rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .jd-detail-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding-bottom: 0.85rem;
      border-bottom: 1px solid #f1f5f9;
    }

    .jd-eyebrow {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1d4ed8;
    }

    .jd-detail-ref {
      margin: 0.15rem 0 0;
      font-size: 1.25rem;
      font-weight: 800;
      color: #0a2a66;
    }

    .jd-detail-badges {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .jd-dl-grid {
      margin: 0;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.9rem 1.2rem;
    }

    .jd-dl-item {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      padding: 0.65rem 0.8rem;
      border-radius: 8px;
      background: #f8fafc;
    }

    .jd-dl-item--span2 {
      grid-column: span 2;
    }

    .jd-dl-item dt {
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #64748b;
    }

    .jd-dl-item dd {
      margin: 0;
      font-size: 0.9rem;
      color: #0f172a;
      font-weight: 600;
    }

    .jd-dl-amount {
      font-size: 1.1rem !important;
      font-weight: 800 !important;
    }

    .jd-text-in {
      color: #15803d !important;
    }

    .jd-text-out {
      color: #b91c1c !important;
    }

    .jd-pill,
    .jd-badge {
      display: inline-block;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.75rem;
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

    .jd-link-action {
      border: none;
      background: transparent;
      padding: 0;
      color: #1d4ed8;
      font-weight: 700;
      font-size: 0.88rem;
      text-decoration: underline;
      cursor: pointer;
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

    @media (max-width: 768px) {
      .jd-dl-grid {
        grid-template-columns: 1fr;
      }

      .jd-dl-item--span2 {
        grid-column: span 1;
      }
    }
  `],
})
export class BankingTransactionDetailComponent implements OnInit, OnDestroy {
  readonly depotId = input<number | null>(null);

  private readonly bankingApi = inject(BankingApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  private paramSub?: Subscription;
  private currentId: number | null = null;

  protected readonly formatAmount = formatBankDecimal;
  protected readonly formatDate = formatBankDateTime;

  protected readonly transaction = signal<BankTransaction | null>(null);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly viewerTarget = signal<BankTransaction | null>(null);
  protected readonly cancelTarget = signal<BankTransaction | null>(null);

  protected readonly isAdminOrSuper = computed<boolean>(() => {
    const u = this.auth.user() as
      | { role?: string; is_superuser?: boolean }
      | null;
    if (!u) return false;
    const roleUpper = String(u.role ?? '').toUpperCase();
    return Boolean(u.is_superuser) || roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN';
  });

  private readonly _queryDepotId = signal<number | null>(null);

  ngOnInit(): void {
    // Lecture de ?depot=ID dans l'URL (fallback si l'input n'est pas fourni)
    this.route.queryParamMap.subscribe((qp) => {
      const raw = qp.get('depot');
      const parsed = raw ? Number.parseInt(raw, 10) : NaN;
      const next = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      this._queryDepotId.set(next);
      if (this.currentId !== null) {
        this.loadTransaction(this.currentId);
      }
    });

    this.paramSub = this.route.paramMap.subscribe((pm) => {
      const rawId = pm.get('id') ?? '';
      const parsedId = Number.parseInt(rawId, 10);
      if (!Number.isFinite(parsedId) || parsedId <= 0) {
        this.errorMsg.set('Identifiant d’opération invalide.');
        this.transaction.set(null);
        return;
      }
      this.currentId = parsedId;
      this.loadTransaction(parsedId);
    });
  }

  protected effectiveDepotId(): number | null {
    return this.depotId() ?? this._queryDepotId();
  }

  ngOnDestroy(): void {
    this.paramSub?.unsubscribe();
  }

  protected canCancelTransaction(tx: BankTransaction): boolean {
    if (!this.auth.hasPermission('banking.cancel')) return false;
    if (tx.is_cancelled || tx.is_counter_operation) return false;
    if (this.isAdminOrSuper()) return true;

    const currentUser = this.auth.user() as { id?: number | string } | null;
    const authorId = tx.created_by?.id;
    return (
      currentUser?.id !== undefined &&
      authorId !== undefined &&
      String(authorId) === String(currentUser.id)
    );
  }

  protected onCancelledDone(_counterOp: BankTransaction): void {
    this.cancelTarget.set(null);
    if (this.currentId) {
      this.loadTransaction(this.currentId);
    }
  }

  private loadTransaction(id: number): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.bankingApi.getTransactionById(id, this.effectiveDepotId()).subscribe({
      next: (tx) => {
        this.transaction.set(tx);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.transaction.set(null);
        this.loading.set(false);
        this.errorMsg.set(
          err?.message || 'Impossible de charger le détail de cette opération.',
        );
      },
    });
  }
}

