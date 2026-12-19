import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import {
  CashApiService,
  CashMovement,
  formatCashDateTime,
  formatCashDecimal,
} from '../../core/cash/cash.api';
import { ApiError } from '../../core/orders/orders.api';
import { PageHeaderComponent } from '../../shared/page-header';

@Component({
  selector: 'app-cash-movement-detail',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="cash-detail-page">
      <app-page-header
        [title]="movement() ? 'Opération ' + movement()!.reference : 'Détail de l\\'opération'"
        subtitle="Consultation complète d'un mouvement du grand livre de caisse."
      >
        <div actions class="header-actions">
          <a routerLink="/caisse/operations" [queryParams]="{ depot: depotId() }" class="btn-secondary">
            Retour aux opérations
          </a>
          <a routerLink="/caisse" [queryParams]="{ depot: depotId() }" class="btn-secondary">
            Tableau de bord
          </a>
        </div>
      </app-page-header>

      @if (loading()) {
        <div class="state-card" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-title">Chargement de l'opération…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Opération introuvable ou inaccessible</p>
          <p class="state-desc">{{ err }}</p>
          <a routerLink="/caisse/operations" class="btn-secondary">
            Retourner à la liste
          </a>
        </div>
      } @else if (movement(); as mv) {
        <section class="detail-card">
          <div class="detail-top">
            <div>
              <span class="ref-label">Référence</span>
              <h2 class="ref-value">{{ mv.reference }}</h2>
            </div>

            <div class="status-group">
              <span
                class="dir-pill"
                [class.dir-pill--in]="mv.direction === 'IN'"
                [class.dir-pill--out]="mv.direction === 'OUT'"
              >
                {{ mv.direction_label }}
              </span>
              @if (mv.is_cancelled) {
                <span class="badge badge--cancelled">Annulée</span>
              } @else if (mv.is_counter_operation) {
                <span class="badge badge--counter">Contre-opération</span>
              } @else {
                <span class="badge badge--valid">Validée</span>
              }
            </div>
          </div>

          <dl class="meta-grid">
            <div class="meta-item">
              <dt>Montant</dt>
              <dd
                class="meta-amount"
                [class.amount-in]="mv.direction === 'IN'"
                [class.amount-out]="mv.direction === 'OUT'"
              >
                {{ mv.direction === 'IN' ? '+' : '-' }}{{ formatAmount(mv.amount) }} FCFA
              </dd>
            </div>

            <div class="meta-item">
              <dt>Date d'enregistrement</dt>
              <dd>{{ formatDate(mv.created_at) }}</dd>
            </div>

            <div class="meta-item">
              <dt>Origine</dt>
              <dd>
                {{ mv.origin_label }}
                @if (mv.order) {
                  · <a [routerLink]="['/commandes', mv.order.id]" class="inline-link">{{ mv.order.reference }}</a>
                }
              </dd>
            </div>

            <div class="meta-item">
              <dt>Moyen de paiement</dt>
              <dd>{{ mv.payment_method_label }}</dd>
            </div>

            <div class="meta-item">
              <dt>Catégorie</dt>
              <dd>{{ mv.expense_category_label || '—' }}</dd>
            </div>

            <div class="meta-item">
              <dt>Auteur / Responsable</dt>
              <dd>{{ mv.created_by?.username || '—' }}</dd>
            </div>

            <div class="meta-item meta-item--full">
              <dt>Motif / Description</dt>
              <dd>{{ mv.description || '—' }}</dd>
            </div>

            <div class="meta-item meta-item--full">
              <dt>Justificatif</dt>
              <dd>
                @if (mv.has_attachment) {
                  <a
                    [href]="attachmentUrl(mv.id)"
                    target="_blank"
                    rel="noopener noreferrer"
                    download
                    class="btn-secondary btn-sm"
                  >
                    Télécharger / ouvrir le justificatif
                  </a>
                } @else {
                  <span class="muted">Aucun justificatif joint</span>
                }
              </dd>
            </div>

            @if (mv.cancel_reason) {
              <div class="meta-item meta-item--full">
                <dt>Motif d'annulation</dt>
                <dd class="cancel-reason-text">{{ mv.cancel_reason }}</dd>
              </div>
            }

            @if (mv.reversed_by !== null) {
              <div class="meta-item meta-item--full">
                <dt>Contre-opération associée</dt>
                <dd>
                  <a [routerLink]="['/caisse/operations', mv.reversed_by]" class="inline-link">
                    Voir la contre-opération #{{ mv.reversed_by }}
                  </a>
                </dd>
              </div>
            }

            @if (mv.reverses !== null) {
              <div class="meta-item meta-item--full">
                <dt>Mouvement initial annulé</dt>
                <dd>
                  <a [routerLink]="['/caisse/operations', mv.reverses]" class="inline-link">
                    Voir le mouvement initial #{{ mv.reverses }}
                  </a>
                </dd>
              </div>
            }
          </dl>
        </section>
      }
    </section>
  `,
  styles: [`
    .cash-detail-page {
      display: flex;
      flex-direction: column;
      gap: 1.2rem;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.54rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.86rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-sm {
      padding: 0.4rem 0.78rem;
      font-size: 0.82rem;
    }

    .detail-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.3rem 1.4rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .detail-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding-bottom: 0.9rem;
      border-bottom: 1px solid #f1f5f9;
    }

    .ref-label {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      color: #64748b;
    }

    .ref-value {
      margin: 0.15rem 0 0;
      font-size: 1.25rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
    }

    .status-group {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      flex-wrap: wrap;
    }

    .dir-pill,
    .badge {
      display: inline-block;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
    }

    .dir-pill--in {
      background: #dcfce7;
      color: #166534;
    }

    .dir-pill--out {
      background: #fee2e2;
      color: #991b1b;
    }

    .badge--valid {
      background: #eff6ff;
      color: var(--jd-navy, #0a2a66);
    }

    .badge--cancelled {
      background: #fef2f2;
      color: #b91c1c;
    }

    .badge--counter {
      background: #fff7ed;
      color: #9a3412;
    }

    .meta-grid {
      margin: 0;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.9rem 1.25rem;
    }

    .meta-item {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .meta-item--full {
      grid-column: 1 / -1;
    }

    .meta-item dt {
      font-size: 0.76rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #64748b;
    }

    .meta-item dd {
      margin: 0;
      font-size: 0.9rem;
      color: #0f172a;
      font-weight: 500;
    }

    .meta-amount {
      font-size: 1.1rem !important;
      font-weight: 800 !important;
    }

    .amount-in {
      color: #15803d !important;
    }

    .amount-out {
      color: #b91c1c !important;
    }

    .cancel-reason-text {
      color: #991b1b !important;
      font-weight: 600 !important;
    }

    .inline-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 700;
      text-decoration: underline;
    }

    .muted {
      color: #64748b;
    }

    .state-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 2rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
    }

    .state-card--error {
      border-color: #fecaca;
      background: #fffafa;
    }

    .state-title {
      margin: 0;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .state-desc {
      margin: 0;
      max-width: 480px;
      font-size: 0.88rem;
      color: #64748b;
    }

    .spinner {
      width: 24px;
      height: 24px;
      border: 3px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    @media (max-width: 700px) {
      .meta-grid {
        grid-template-columns: 1fr;
      }
    }
  `],
})
export class CashMovementDetailComponent implements OnInit {
  readonly depotId = input<number | null>(null);
  private readonly cashApi = inject(CashApiService);
  private readonly route = inject(ActivatedRoute);

  protected readonly formatAmount = formatCashDecimal;
  protected readonly formatDate = formatCashDateTime;

  protected readonly movement = signal<CashMovement | null>(null);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly movementId = computed<number | null>(() => {
    const raw = this.route.snapshot.paramMap.get('id');
    const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((pm) => {
      const raw = pm.get('id');
      const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
      if (!Number.isFinite(parsed) || parsed <= 0) {
        this.movement.set(null);
        this.errorMsg.set('Identifiant d’opération invalide.');
        return;
      }
      this.loadMovement(parsed);
    });
  }

  protected attachmentUrl(id: number): string {
    return this.cashApi.getAttachmentUrl(id, this.depotId());
  }

  private loadMovement(id: number): void {
    this.loading.set(true);
    this.errorMsg.set(null);
    this.movement.set(null);

    this.cashApi.getMovementById(id, this.depotId()).subscribe({
      next: (mv) => {
        this.movement.set(mv);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.errorMsg.set(
          err?.message || 'Impossible de charger les détails de cette opération.',
        );
        this.loading.set(false);
      },
    });
  }
}




