import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Subject, startWith, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  OrderItem,
  OrderPaymentStatus,
  OrderPdfDocType,
  OrdersApiService,
  Payment,
  isDepotMissing,
} from '../../core/orders/orders.api';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

function formatDecimalAmount(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || String(raw).trim() === '') return '0';
  const normalized = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) return String(raw);
  const negative = normalized.startsWith('-');
  const unsigned = normalized.replace(/^[+-]/, '');
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.');
  const digits = intPartRaw.replace(/^0+(?=\d)/, '') || '0';
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fracClean = fracPartRaw.replace(/0+$/, '');
  const prefix = negative ? '-' : '';
  return fracClean ? `${prefix}${grouped},${fracClean}` : `${prefix}${grouped}`;
}

function paymentStatusLabel(status: string): string {
  switch (status) {
    case 'PAID': return 'PAYÉ';
    case 'PARTIAL': return 'PARTIELLEMENT PAYÉ';
    case 'UNPAID': return 'IMPAYÉ';
    case 'REFUNDED': return 'REMBOURSÉ';
    default: return status;
  }
}

function paymentStatusBadgeClass(status: string): string {
  switch (status) {
    case 'PAID': return 'badge--paid';
    case 'PARTIAL': return 'badge--partial';
    case 'UNPAID': return 'badge--unpaid';
    case 'REFUNDED': return 'badge--refunded';
    default: return 'badge--unpaid';
  }
}

function parsePositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

@Component({
  selector: 'app-order-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent, ModalComponent, ReactiveFormsModule],
  template: `
    <section class="order-detail-page">
      <app-page-header
        [title]="order() ? 'Commande ' + order()!.reference : 'Fiche de commande'"
        [subtitle]="
          order()
            ? 'Commande, paiements et historique.'
            : 'Consultation détaillée d’une commande Jodaine Africa.'
        "
      >
        <div actions class="header-actions">
          <a [routerLink]="['/commandes']" [queryParams]="{ depot: depotId() ?? null }" class="btn-secondary">
            Retour aux commandes
          </a>

        </div>
      </app-page-header>

      @if (loading()) {
        <div class="state-card" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-title">Chargement de la commande…</p>
        </div>
      } @else if (errorMsg(); as err) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Impossible d'afficher la commande</p>
          <p class="state-desc">{{ err }}</p>
          <div class="state-actions">
            <button type="button" class="btn-secondary" (click)="reload()">Réessayer</button>
            <a routerLink="/commandes" class="btn-secondary">Retour aux commandes</a>
          </div>
        </div>
      } @else if (order(); as ord) {
        <div class="top-status-bar">
          <div class="badges-group">
            <span class="badge" [class]="statusBadge(ord.status)">
              {{ ord.status === 'CANCELLED' ? 'ANNULÉE' : 'VALIDÉE' }}
            </span>
            <span class="badge" [class]="paymentBadge(ord.payment_status)">
              {{ paymentLabel(ord.payment_status) }}
            </span>
          </div>

          <div class="pdf-actions" aria-label="Documents PDF de la commande">
            <a
              [href]="pdfUrl(ord.id, 'invoice')"
              target="_blank"
              rel="noopener noreferrer"
              download
              class="btn-pdf btn-pdf--accent"
            >
              Facture PDF
            </a>

            @if (ord.status === 'VALIDATED' && canCancel()) {
              <button type="button" class="btn-danger" (click)="openCancelModal()">
                Annuler la commande
              </button>
            }
          </div>
        </div>

        <div class="summary-grid">
          <article class="info-card">
            <h2 class="card-title">Informations générales</h2>
            <dl class="meta-list">
              <div class="meta-row">
                <dt>Référence</dt>
                <dd class="meta-strong">{{ ord.reference }}</dd>
              </div>
              <div class="meta-row">
                <dt>Date de création</dt>
                <dd>{{ formatDate(ord.created_at) }}</dd>
              </div>
              <div class="meta-row">
                <dt>Client</dt>
                <dd>
                  <a [routerLink]="['/clients', ord.customer.id]" [queryParams]="{ depot: depotId() ?? null }" class="customer-link">
                    {{ ord.customer.name }}
                  </a>
                </dd>
              </div>
              <div class="meta-row">
                <dt>Employé ayant enregistré</dt>
                <dd>{{ ord.created_by?.username || '—' }}</dd>
              </div>
              <div class="meta-row">
                <dt>État commande</dt>
                <dd>
                  <span class="badge" [class]="statusBadge(ord.status)">
                    {{ ord.status === 'CANCELLED' ? 'ANNULÉE' : 'VALIDÉE' }}
                  </span>
                </dd>
              </div>
              <div class="meta-row">
                <dt>État paiement</dt>
                <dd>
                  <span class="badge" [class]="paymentBadge(ord.payment_status)">
                    {{ paymentLabel(ord.payment_status) }}
                  </span>
                </dd>
              </div>
              <div class="meta-row">
                <dt>Paiement enregistré le</dt>
                <dd>{{ formatDate(ord.payment_recorded_at) }}</dd>
              </div>
              <div class="meta-row">
                <dt>Paiement enregistré par</dt>
                <dd>{{ ord.payment_recorded_by?.username || ord.created_by?.username || '—' }}</dd>
              </div>
            </dl>
          </article>

          <article class="info-card">
            <h2 class="card-title">Montants et totaux</h2>
            <dl class="meta-list">
              <div class="meta-row">
                <dt>Total catalogue</dt>
                <dd>{{ formatAmount(ord.total_catalogue) }} FCFA</dd>
              </div>
              <div class="meta-row">
                <dt>Réduction totale</dt>
                <dd>{{ formatAmount(ord.total_discount) }} FCFA</dd>
              </div>
              <div class="meta-row meta-row--total">
                <dt>Total de la commande</dt>
                <dd>{{ formatAmount(ord.total_paid) }} FCFA</dd>
              </div>
              <div class="meta-row">
                <dt>Total déjà encaissé</dt>
                <dd>{{ formatAmount(ord.total_paid_amount) }} FCFA</dd>
              </div>
              <div class="meta-row" [class.meta-row--balance-positive]="hasBalance(ord)" [class.meta-row--balance-clear]="!hasBalance(ord)">
                <dt>Reste à payer</dt>
                <dd>{{ formatAmount(ord.balance_due) }} FCFA</dd>
              </div>
            </dl>

            @if (hasBalance(ord) && canPay()) {
              <button
                type="button"
                class="btn-primary-orange btn-block"
                (click)="openPaymentModal()"
              >
                Enregistrer un paiement
              </button>
            }

            <div class="notes-block">
              <h3 class="sub-label">Notes</h3>
              <p class="notes-text">{{ ord.notes || 'Aucune note enregistrée.' }}</p>
            </div>
          </article>
        </div>

        <section class="lines-card" aria-labelledby="order-lines-title">
          <h2 id="order-lines-title" class="card-title">Produits et conditions appliquées</h2>

          @if (!ord.lines || ord.lines.length === 0) {
            <p class="muted-text">Aucune ligne détaillée retournée pour cette commande.</p>
          } @else {
            <div class="table-wrap">
              <table class="lines-table">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Conditionnement</th>
                    <th class="col-num">Quantité</th>
                    <th class="col-num">Prix catalogue</th>
                    <th class="col-num">Prix appliqué</th>
                    <th class="col-num">Réduction</th>
                    <th class="col-num">Total ligne</th>
                    <th>Retours d'emballages</th>
                  </tr>
                </thead>
                <tbody>
                  @for (line of ord.lines; track line.id) {
                    <tr>
                      <td>
                        <div class="prod-name">{{ line.product.name }}</div>
                        <div class="prod-meta">
                          Réf. {{ line.product.reference }} · {{ line.packaging_type_snapshot }} ({{ line.units_per_pack_snapshot }} u./pack)
                        </div>
                      </td>
                      <td>{{ line.format_label || line.format }}</td>
                      <td class="col-num">{{ line.quantity }}</td>
                      <td class="col-num cell-nowrap">
                        {{ formatAmount(line.catalogue_unit_price) }} FCFA
                      </td>
                      <td class="col-num cell-nowrap">
                        {{ formatAmount(line.applied_unit_price) }} FCFA
                      </td>
                      <td class="col-num cell-nowrap">
                        {{ formatAmount(line.line_discount_total || line.unit_discount) }} FCFA
                      </td>
                      <td class="col-num cell-nowrap cell-bold">
                        {{ formatAmount(line.line_total) }} FCFA
                      </td>
                      <td>
                        @if (line.empty_returns && line.empty_returns.length > 0) {
                          <ul class="returns-list">
                            @for (ret of line.empty_returns; track ret.brand.id) {
                              <li>
                                {{ ret.bottles_returned }} × {{ ret.brand.name }}
                              </li>
                            }
                          </ul>
                        } @else {
                          <span class="muted-text">Aucun retour</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>

        <section class="payments-card" aria-labelledby="order-payments-title">
          <div class="payments-head">
            <h2 id="order-payments-title" class="card-title">Paiements enregistrés</h2>
            <span class="payments-count">
              {{ payments().length }} {{ payments().length > 1 ? 'paiements' : 'paiement' }}
            </span>
          </div>

          @if (loadingPayments()) {
            <div class="inline-state" role="status" aria-live="polite">
              <div class="spinner spinner--sm" aria-hidden="true"></div>
              <span>Chargement des paiements…</span>
            </div>
          } @else if (paymentsError(); as pErr) {
            <div class="inline-error" role="alert">
              <span>{{ pErr }}</span>
              <button type="button" class="btn-link" (click)="loadPayments()">Réessayer</button>
            </div>
          } @else if (payments().length === 0) {
            <p class="muted-text">Aucun paiement enregistré pour cette commande.</p>
          } @else {
            <div class="table-wrap">
              <table class="payments-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th class="col-num">Montant</th>
                    <th>Mode</th>
                    <th>Note</th>
                    <th>Enregistré par</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of payments(); track p.id) {
                    <tr>
                      <td class="cell-nowrap">{{ formatDate(p.created_at) }}</td>
                      <td class="col-num cell-nowrap cell-bold">{{ formatAmount(p.amount) }} FCFA</td>
                      <td>{{ p.method || '—' }}</td>
                      <td>{{ p.note || '—' }}</td>
                      <td>{{ p.created_by?.username || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      }

      <!-- MODAL ANNULATION -->
      <app-modal
        [open]="cancelModalOpen()"
        title="Annuler la commande"
        (closed)="closeCancelModal()"
      >
        <form [formGroup]="cancelForm" (ngSubmit)="submitCancel()" novalidate>
          <div class="form-field">
            <label for="cancel-reason" class="field-label">Motif de l'annulation (obligatoire)</label>
            <textarea
              id="cancel-reason"
              class="field-input"
              formControlName="reason"
              rows="4"
              maxlength="255"
              placeholder="Expliquez pourquoi vous annulez cette commande..."
            ></textarea>
            @if (reasonError()) {
              <p class="field-error" role="alert">{{ reasonError() }}</p>
            }
          </div>

          <div footer class="modal-actions">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="submitting()"
              (click)="closeCancelModal()"
            >
              Annuler
            </button>
            <button
              type="submit"
              class="btn-danger"
              [disabled]="submitting()"
            >
              @if (submitting()) { Annulation… } @else { Confirmer l'annulation }
            </button>
          </div>
        </form>
      </app-modal>

      <!-- MODAL PAIEMENT -->
      <app-modal
        [open]="paymentModalOpen()"
        title="Enregistrer un paiement"
        (closed)="closePaymentModal()"
      >
        <form [formGroup]="paymentForm" (ngSubmit)="submitPayment()" novalidate>
          @if (order(); as ord) {
            <p class="payment-info">
              Reste à payer : <strong>{{ formatAmount(ord.balance_due) }} FCFA</strong>
            </p>
          }

          <div class="form-field">
            <label for="payment-amount" class="field-label">Montant (FCFA) *</label>
            <input
              id="payment-amount"
              type="text"
              inputmode="decimal"
              class="field-input"
              formControlName="amount"
              placeholder="Ex. 50 000"
            />
            @if (paymentAmountError()) {
              <p class="field-error" role="alert">{{ paymentAmountError() }}</p>
            }
          </div>

          <div class="form-field">
            <label for="payment-method" class="field-label">Mode de paiement</label>
            <input
              id="payment-method"
              type="text"
              class="field-input"
              formControlName="method"
              placeholder="Ex. Espèces, Mobile Money..."
            />
          </div>

          <div class="form-field">
            <label for="payment-note" class="field-label">Note</label>
            <input
              id="payment-note"
              type="text"
              class="field-input"
              formControlName="note"
              placeholder="Ex. Reçu n°123"
            />
          </div>

          <div footer class="modal-actions">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="submittingPayment()"
              (click)="closePaymentModal()"
            >
              Annuler
            </button>
            <button
              type="submit"
              class="btn-primary-orange"
              [disabled]="submittingPayment()"
            >
              @if (submittingPayment()) { Enregistrement… } @else { Enregistrer }
            </button>
          </div>
        </form>
      </app-modal>
    </section>
  `,
  styles: [`
    .order-detail-page { display: flex; flex-direction: column; gap: 1.2rem; }

    .header-actions { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }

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

    .btn-primary-orange {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.6rem 1.05rem;
      border-radius: 8px;
      border: 1px solid var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
      font-weight: 600;
      font-size: 0.9rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-primary-orange:hover:not(:disabled) { filter: brightness(0.95); }
    .btn-primary-orange:disabled { opacity: 0.55; cursor: not-allowed; }

    .btn-block { width: 100%; }

    .top-status-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
      flex-wrap: wrap;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.9rem 1.15rem;
    }

    .badges-group, .pdf-actions {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
    }

    .badge {
      display: inline-block;
      padding: 0.24rem 0.65rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
      letter-spacing: 0.03em;
    }

    .badge--validated {
      background: #eff6ff;
      color: var(--jd-navy, #0a2a66);
      border: 1px solid #bfdbfe;
    }

    .badge--paid { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
    .badge--partial { background: #fff7ed; color: #9a3412; border: 1px solid #fed7aa; }
    .badge--unpaid { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
    .badge--cancelled { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
    .badge--refunded { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }

    .btn-pdf {
      display: inline-flex;
      align-items: center;
      padding: 0.45rem 0.8rem;
      border-radius: 8px;
      border: 1px solid var(--jd-navy, #0a2a66);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.82rem;
      font-weight: 600;
      text-decoration: none;
    }

    .btn-pdf:hover { background: #f1f5f9; }

    .btn-pdf--accent {
      border-color: var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
    }

    .btn-pdf--accent:hover { filter: brightness(0.95); }

    .btn-danger {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.45rem 0.8rem;
      border-radius: 8px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #b91c1c;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-danger:hover:not(:disabled) { background: #fee2e2; }
    .btn-danger:disabled { opacity: 0.55; cursor: not-allowed; }

    .form-field { display: flex; flex-direction: column; gap: 0.35rem; margin-bottom: 0.85rem; }

    .field-label { font-size: 0.85rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }

    .field-input {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 0.55rem 0.75rem;
      font-family: inherit;
      font-size: 0.9rem;
      resize: vertical;
    }

    .field-input:focus {
      outline: none;
      border-color: var(--jd-navy, #0a2a66);
      box-shadow: 0 0 0 3px rgba(10, 42, 102, 0.14);
    }

    .field-error { margin: 0; font-size: 0.8rem; color: #b91c1c; }

    .modal-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.65rem;
      flex-wrap: wrap;
      margin-top: 1rem;
    }

    .summary-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.1rem;
    }

    .info-card, .lines-card, .payments-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.15rem 1.3rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .payments-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .payments-count {
      font-size: 0.82rem;
      color: #64748b;
      font-weight: 600;
    }

    .card-title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .meta-list { margin: 0; display: flex; flex-direction: column; gap: 0.55rem; }

    .meta-row {
      display: grid;
      grid-template-columns: 12rem minmax(0, 1fr);
      gap: 0.5rem 0.85rem;
      padding-bottom: 0.5rem;
      border-bottom: 1px solid #f1f5f9;
      font-size: 0.88rem;
    }

    .meta-row:last-child { border-bottom: none; padding-bottom: 0; }

    .meta-row dt { color: #64748b; font-weight: 600; }
    .meta-row dd { margin: 0; color: #0f172a; font-weight: 500; }

    .meta-strong {
      font-weight: 700 !important;
      color: var(--jd-navy, #0a2a66) !important;
    }

    .meta-row--total dt, .meta-row--total dd {
      font-weight: 700 !important;
      font-size: 0.96rem;
      color: var(--jd-navy, #0a2a66) !important;
    }

    .meta-row--balance-positive dt, .meta-row--balance-positive dd {
      font-weight: 700;
      color: #9a3412;
    }

    .meta-row--balance-clear dt, .meta-row--balance-clear dd {
      font-weight: 600;
      color: #166534;
    }

    .customer-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      text-decoration: none;
    }

    .customer-link:hover { text-decoration: underline; }

    .notes-block {
      padding-top: 0.5rem;
      border-top: 1px solid #f1f5f9;
    }

    .sub-label {
      margin: 0 0 0.25rem;
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .notes-text {
      margin: 0;
      font-size: 0.86rem;
      color: #334155;
      white-space: pre-line;
    }

    .table-wrap { overflow-x: auto; }

    .lines-table, .payments-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.86rem;
    }

    .lines-table th, .payments-table th {
      padding: 0.7rem 0.75rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.76rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }

    .lines-table td, .payments-table td {
      padding: 0.72rem 0.75rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: top;
    }

    .col-num { text-align: right; }
    .cell-nowrap { white-space: nowrap; }
    .cell-bold { font-weight: 700; color: var(--jd-navy, #0a2a66); }

    .prod-name { font-weight: 700; color: #0f172a; }

    .prod-meta {
      font-size: 0.78rem;
      color: #64748b;
      margin-top: 0.12rem;
    }

    .returns-list {
      margin: 0;
      padding-left: 1rem;
      font-size: 0.8rem;
      color: #9a3412;
      font-weight: 600;
    }

    .muted-text { margin: 0; font-size: 0.84rem; color: #64748b; }

    .payment-info {
      margin: 0 0 0.6rem;
      font-size: 0.88rem;
      color: #1e293b;
    }

    .inline-state, .inline-error {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.8rem 0.95rem;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      font-size: 0.85rem;
      color: #475569;
    }

    .inline-error {
      border-color: #fecaca;
      background: #fef2f2;
      color: #991b1b;
      justify-content: space-between;
    }

    .btn-link {
      border: none;
      background: transparent;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.85rem;
      text-decoration: underline;
      cursor: pointer;
      padding: 0;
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

    .state-card--error { border-color: #fecaca; background: #fffafa; }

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

    .state-actions { display: flex; gap: 0.6rem; flex-wrap: wrap; justify-content: center; }

    .spinner {
      width: 24px;
      height: 24px;
      border: 3px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }

    .spinner--sm { width: 16px; height: 16px; border-width: 2px; }

    @keyframes spin { to { transform: rotate(360deg); } }

    @media (max-width: 820px) {
      .summary-grid { grid-template-columns: 1fr; }
      .meta-row { grid-template-columns: 1fr; gap: 0.2rem; }
    }
  `],
})
export class OrderDetailComponent implements OnInit, OnDestroy {
  private readonly ordersApi = inject(OrdersApiService);
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(NonNullableFormBuilder);

  private readonly destroy$ = new Subject<void>();

  protected readonly formatDate = formatDateTime;
  protected readonly formatAmount = formatDecimalAmount;
  protected readonly paymentLabel = paymentStatusLabel;
  protected readonly paymentBadge = paymentStatusBadgeClass;

  protected readonly canCancel = computed(() => this.auth.hasPermission('orders.cancel'));
  protected readonly canPay = computed(() => this.auth.hasPermission('orders.pay'));

  protected readonly depotId = signal<number | null>(null);

  private readonly orderId = signal<number | null>(null);
  protected readonly order = signal<OrderItem | null>(null);
  protected readonly payments = signal<Payment[]>([]);
  protected readonly loading = signal<boolean>(false);
  protected readonly loadingPayments = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly paymentsError = signal<string | null>(null);

  // --- Annulation ---
  protected readonly cancelModalOpen = signal<boolean>(false);
  protected readonly submitting = signal<boolean>(false);
  private readonly serverReasonError = signal<string | null>(null);

  protected readonly cancelForm = this.fb.group({
    reason: ['', [Validators.required, Validators.maxLength(255)]],
  });

  private readonly formStatus = toSignal(
    this.cancelForm.statusChanges.pipe(startWith(this.cancelForm.status)),
    { initialValue: this.cancelForm.status },
  );

  private readonly formTouched = signal<boolean>(false);

  protected readonly reasonError = computed<string | null>(() => {
    this.formStatus();
    this.formTouched();
    const srv = this.serverReasonError();
    if (srv) return srv;
    const ctrl = this.cancelForm.controls.reason;
    if (ctrl.touched && ctrl.hasError('required')) return 'Le motif d\'annulation est obligatoire.';
    if (ctrl.touched && ctrl.hasError('maxlength')) return 'Le motif ne peut pas dépasser 255 caractères.';
    return null;
  });

  // --- Paiement ---
  protected readonly paymentModalOpen = signal<boolean>(false);
  protected readonly submittingPayment = signal<boolean>(false);
  private readonly serverPaymentError = signal<string | null>(null);
  private readonly paymentAmountClientError = signal<string | null>(null);

  protected readonly paymentForm = this.fb.group({
    amount: ['', [Validators.required]],
    method: [''],
    note: [''],
  });

  protected readonly paymentAmountError = computed<string | null>(() => {
    const client = this.paymentAmountClientError();
    if (client) return client;
    const srv = this.serverPaymentError();
    if (srv) return srv;
    const ctrl = this.paymentForm.controls.amount;
    if (ctrl.touched && ctrl.hasError('required')) return 'Le montant est obligatoire.';
    return null;
  });

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);
    });

    this.route.paramMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const rawId = params.get('id');
      const parsed = rawId ? Number.parseInt(rawId, 10) : Number.NaN;
      if (!Number.isFinite(parsed) || parsed <= 0) {
        this.orderId.set(null);
        this.order.set(null);
        this.errorMsg.set('Identifiant de commande invalide.');
        return;
      }
      this.orderId.set(parsed);
      this.fetchOrder(parsed);
      this.loadPayments();
    });

    this.cancelForm.statusChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.formTouched.set(this.cancelForm.controls.reason.touched));
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected reload(): void {
    const id = this.orderId();
    if (id !== null) {
      this.fetchOrder(id);
      this.loadPayments();
    }
  }

  protected statusBadge(status: string): string {
    return status === 'CANCELLED' ? 'badge--cancelled' : 'badge--validated';
  }

  protected hasBalance(ord: OrderItem): boolean {
    const n = Number(ord.balance_due);
    return Number.isFinite(n) && n > 0;
  }

  protected pdfUrl(id: number, docType: OrderPdfDocType): string {
    return this.ordersApi.getPdfUrl(id, docType);
  }

  // --- Annulation ---

  protected openCancelModal(): void {
    if (!this.canCancel()) return;
    this.cancelForm.reset({ reason: '' });
    this.serverReasonError.set(null);
    this.formTouched.set(false);
    this.submitting.set(false);
    this.cancelModalOpen.set(true);
  }

  protected closeCancelModal(): void {
    if (this.submitting()) return;
    this.cancelModalOpen.set(false);
  }

  protected submitCancel(): void {
    if (this.submitting()) return;
    this.serverReasonError.set(null);

    if (this.cancelForm.invalid) {
      this.cancelForm.markAllAsTouched();
      this.formTouched.set(true);
      return;
    }

    const id = this.orderId();
    if (id === null) return;

    this.submitting.set(true);
    const reason = this.cancelForm.controls.reason.value.trim();

    this.ordersApi.cancel(id, { reason }).subscribe({
      next: (updatedOrder) => {
        this.order.set(updatedOrder);
        this.submitting.set(false);
        this.cancelModalOpen.set(false);
        this.toast.success('La commande a été annulée avec succès.');
        this.loadPayments();
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        if (err.errors?.['reason']) {
          this.serverReasonError.set(err.errors['reason'][0]);
        } else if (err.errors?.['detail']) {
          this.serverReasonError.set(err.errors['detail'][0]);
        } else {
          this.serverReasonError.set(err.message || 'Une erreur est survenue lors de l\'annulation.');
        }
      },
    });
  }

  // --- Paiement ---

  protected openPaymentModal(): void {
    if (!this.canPay()) return;
    const ord = this.order();
    if (!ord || !this.hasBalance(ord)) return;
    this.paymentForm.reset({ amount: '', method: '', note: '' });
    this.serverPaymentError.set(null);
    this.paymentAmountClientError.set(null);
    this.submittingPayment.set(false);
    this.paymentModalOpen.set(true);
  }

  protected closePaymentModal(): void {
    if (this.submittingPayment()) return;
    this.paymentModalOpen.set(false);
  }

  protected submitPayment(): void {
    if (this.submittingPayment()) return;
    this.serverPaymentError.set(null);
    this.paymentAmountClientError.set(null);

    const ord = this.order();
    if (!ord) return;

    const rawAmount = this.paymentForm.controls.amount.value.trim();
    const amount = parsePositiveNumber(rawAmount);
    if (amount === null) {
      this.paymentAmountClientError.set('Le montant doit être un nombre strictement positif.');
      return;
    }
    const balance = Number(ord.balance_due);
    if (Number.isFinite(balance) && amount > balance) {
      this.paymentAmountClientError.set(
        `Le montant ne peut pas dépasser le reste à payer (${formatDecimalAmount(balance)} FCFA).`,
      );
      return;
    }

    const id = this.orderId();
    if (id === null) return;

    this.submittingPayment.set(true);
    const method = this.paymentForm.controls.method.value.trim();
    const note = this.paymentForm.controls.note.value.trim();

    this.ordersApi
      .createPayment(id, {
        amount,
        ...(method ? { method } : {}),
        ...(note ? { note } : {}),
      })
      .subscribe({
        next: (updatedOrder) => {
          this.order.set(updatedOrder);
          this.submittingPayment.set(false);
          this.paymentModalOpen.set(false);
          this.toast.success('Paiement enregistré.');
          this.loadPayments();
        },
        error: (err: ApiError) => {
          this.submittingPayment.set(false);
          if (isDepotMissing(err)) {
            this.serverPaymentError.set('Veuillez sélectionner un dépôt pour cette opération.');
            return;
          }
          if (err.errors?.['amount']) {
            this.serverPaymentError.set(err.errors['amount'][0]);
          } else if (err.errors?.['detail']) {
            this.serverPaymentError.set(err.errors['detail'][0]);
          } else {
            this.serverPaymentError.set(err.message || 'Impossible d\'enregistrer le paiement.');
          }
        },
      });
  }

  // --- Chargements ---

  private fetchOrder(id: number): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.ordersApi.getById(id, null).subscribe({
      next: (data) => {
        this.order.set(data);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.errorMsg.set(err?.message || 'Erreur lors du chargement de la commande.');
        this.loading.set(false);
      },
    });
  }

  protected loadPayments(): void {
    const id = this.orderId();
    if (id === null) return;

    this.loadingPayments.set(true);
    this.paymentsError.set(null);

    this.ordersApi.listPayments(id, null).subscribe({
      next: (list) => {
        this.payments.set(list ?? []);
        this.loadingPayments.set(false);
      },
      error: (err: ApiError) => {
        this.payments.set([]);
        this.paymentsError.set(err?.message || 'Impossible de charger les paiements.');
        this.loadingPayments.set(false);
      },
    });
  }
}