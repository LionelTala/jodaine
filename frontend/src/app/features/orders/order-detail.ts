import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { startWith } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  OrderItem,
  OrderPdfDocType,
  OrdersApiService,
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
            ? 'Commande enregistrée, validée et payée intégralement.'
            : 'Consultation détaillée d’une commande Jodaine Africa.'
        "
      >
        <div actions class="header-actions">
          <a routerLink="/commandes" class="btn-secondary">Retour aux commandes</a>
          @if (order(); as ord) {
            <a
              [routerLink]="['/commandes', ord.id, 'historique']"
              class="btn-secondary"
            >
              Historique
            </a>
          }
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
            @if (ord.status === 'CANCELLED') {
              <span class="badge badge--cancelled">ANNULÉE</span>
              <span class="badge badge--refunded">REMBOURSÉ</span>
            } @else {
              <span class="badge badge--validated">VALIDÉ</span>
              <span class="badge badge--paid">PAYÉ</span>
            }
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

            <!-- BOUTON ANNULER -->
            @if (ord.status === 'VALIDATED' && canCancel()) {
              <button
                type="button"
                class="btn-danger"
                (click)="openCancelModal()"
              >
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
                  <a [routerLink]="['/clients', ord.customer.id]" class="customer-link">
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
                  @if (ord.status === 'CANCELLED') {
                    <span class="badge badge--cancelled">ANNULÉE</span>
                  } @else {
                    <span class="badge badge--validated">VALIDÉ</span>
                  }
                </dd>
              </div>
              <div class="meta-row">
                <dt>État paiement</dt>
                <dd>
                  @if (ord.payment_status === 'REFUNDED') {
                    <span class="badge badge--refunded">REMBOURSÉ</span>
                  } @else {
                    <span class="badge badge--paid">PAYÉ</span>
                  }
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
                <dt>Montant total payé</dt>
                <dd>{{ formatAmount(ord.total_paid) }} FCFA</dd>
              </div>
            </dl>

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
                            @for (ret of line.empty_returns; track ret.container_type.id) {
                              <li>
                                {{ ret.bottles_returned }} × {{ ret.container_type.name }}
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
      }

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
            <!-- CORRECTION DU TEXTE BRUT ICI -->
            <button
              type="submit"
              class="btn-danger"
              [disabled]="submitting()"
            >
              @if (submitting()) {
                Annulation…
              } @else {
                Confirmer l'annulation
              }
            </button>
          </div>
        </form>
      </app-modal>
    </section>
  `,
  styles: [`
    .order-detail-page {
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

    .badges-group,
    .pdf-actions {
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

    .badge--paid {
      background: #dcfce7;
      color: #166534;
      border: 1px solid #86efac;
    }

    .badge--cancelled {
      background: #fef2f2;
      color: #b91c1c;
      border: 1px solid #fecaca;
    }

    .badge--refunded {
      background: #fffbeb;
      color: #92400e;
      border: 1px solid #fde68a;
    }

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

    .btn-pdf:hover {
      background: #f1f5f9;
    }

    .btn-pdf--accent {
      border-color: var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
    }

    .btn-pdf--accent:hover {
      filter: brightness(0.95);
    }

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

    .btn-danger:hover:not(:disabled) {
      background: #fee2e2;
    }

    .btn-danger:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .form-field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .field-label {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
    }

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

    .field-error {
      margin: 0;
      font-size: 0.8rem;
      color: #b91c1c;
    }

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

    .info-card,
    .lines-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.15rem 1.3rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .card-title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .meta-list {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
    }

    .meta-row {
      display: grid;
      grid-template-columns: 12rem minmax(0, 1fr);
      gap: 0.5rem 0.85rem;
      padding-bottom: 0.5rem;
      border-bottom: 1px solid #f1f5f9;
      font-size: 0.88rem;
    }

    .meta-row:last-child {
      border-bottom: none;
      padding-bottom: 0;
    }

    .meta-row dt {
      color: #64748b;
      font-weight: 600;
    }

    .meta-row dd {
      margin: 0;
      color: #0f172a;
      font-weight: 500;
    }

    .meta-strong {
      font-weight: 700 !important;
      color: var(--jd-navy, #0a2a66) !important;
    }

    .meta-row--total dt,
    .meta-row--total dd {
      font-weight: 700 !important;
      font-size: 0.96rem;
      color: var(--jd-navy, #0a2a66) !important;
    }

    .customer-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      text-decoration: none;
    }

    .customer-link:hover {
      text-decoration: underline;
    }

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

    .table-wrap {
      overflow-x: auto;
    }

    .lines-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.86rem;
    }

    .lines-table th {
      padding: 0.7rem 0.75rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.76rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }

    .lines-table td {
      padding: 0.72rem 0.75rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: top;
    }

    .col-num {
      text-align: right;
    }

    .cell-nowrap {
      white-space: nowrap;
    }

    .cell-bold {
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .prod-name {
      font-weight: 700;
      color: #0f172a;
    }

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

    .muted-text {
      margin: 0;
      font-size: 0.84rem;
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

    .state-actions {
      display: flex;
      gap: 0.6rem;
      flex-wrap: wrap;
      justify-content: center;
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

    @media (max-width: 820px) {
      .summary-grid {
        grid-template-columns: 1fr;
      }

      .meta-row {
        grid-template-columns: 1fr;
        gap: 0.2rem;
      }
    }
  `],
})
export class OrderDetailComponent implements OnInit {
  private readonly ordersApi = inject(OrdersApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly formatDate = formatDateTime;
  protected readonly formatAmount = formatDecimalAmount;

  private readonly orderId = signal<number | null>(null);
  protected readonly order = signal<OrderItem | null>(null);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly canCancel = computed(() => this.auth.hasPermission('orders.cancel'));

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
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'Le motif d\'annulation est obligatoire.';
    }
    if (ctrl.touched && ctrl.hasError('maxlength')) {
      return 'Le motif ne peut pas dépasser 255 caractères.';
    }
    return null;
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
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
    });

    this.cancelForm.statusChanges.subscribe(() => this.formTouched.set(this.cancelForm.controls.reason.touched));
  }

  protected reload(): void {
    const id = this.orderId();
    if (id !== null) {
      this.fetchOrder(id);
    }
  }

  protected pdfUrl(id: number, docType: OrderPdfDocType): string {
    return this.ordersApi.getPdfUrl(id, docType);
  }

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

  private fetchOrder(id: number): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.ordersApi.getById(id).subscribe({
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
}