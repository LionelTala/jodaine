import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  CustomerHistoryEntry,
  CustomerItem,
  CustomersApiService,
} from '../../core/customers/customers.api';
import { ToastService } from '../../core/toast/toast';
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

function summarizeDetails(details: Record<string, unknown> | null | undefined): string[] {
  if (!details || typeof details !== 'object') return [];
  const lines: string[] = [];

  if (Array.isArray(details['changed']) && details['changed'].length > 0) {
    lines.push(`Champs modifiés : ${details['changed'].map(String).join(', ')}`);
  }
  if (typeof details['is_active'] === 'boolean') {
    lines.push(`Statut : ${details['is_active'] ? 'Actif' : 'Inactif'}`);
  }
  if (typeof details['name'] === 'string' && details['name'].trim()) {
    lines.push(`Nom : ${details['name']}`);
  }
  if (typeof details['phone'] === 'string' && details['phone'].trim()) {
    lines.push(`Téléphone : ${details['phone']}`);
  }

  if (lines.length === 0) {
    for (const [key, val] of Object.entries(details)) {
      if (key === 'customer_id' || val === null || val === undefined) continue;
      if (typeof val === 'object') {
        lines.push(`${key} : ${JSON.stringify(val)}`);
      } else {
        lines.push(`${key} : ${String(val)}`);
      }
    }
  }

  return lines;
}

@Component({
  selector: 'app-customer-detail',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="customer-detail-page">
      <app-page-header
        [title]="customer()?.name || 'Fiche client'"
        [subtitle]="
          customer()
            ? 'Consultation de la fiche, du statut et de l’historique client.'
            : 'Détails du client Jodaine Africa.'
        "
      >
        <div actions class="header-actions">
          <a routerLink="/clients" class="btn-secondary">Retour à la liste</a>
          @if (customer(); as item) {
            @if (canManage()) {
              <a [routerLink]="['/clients', item.id, 'modifier']" class="btn-primary-orange">
                Modifier
              </a>
              @if (item.is_active) {
                <button
                  type="button"
                  class="btn-danger-outline"
                  [disabled]="togglingStatus()"
                  (click)="openDeactivateConfirm()"
                >
                  Désactiver
                </button>
              } @else {
                <button
                  type="button"
                  class="btn-success-outline"
                  [disabled]="togglingStatus()"
                  (click)="activateCustomer()"
                >
                  Activer
                </button>
              }
            }
          }
        </div>
      </app-page-header>

      @if (loadingCustomer()) {
        <div class="state-card" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-title">Chargement de la fiche client…</p>
        </div>
      } @else if (customerError(); as cErr) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Impossible d'afficher le client</p>
          <p class="state-desc">{{ cErr }}</p>
          <div class="state-actions">
            <button type="button" class="btn-secondary" (click)="reloadAll()">
              Réessayer
            </button>
            <a routerLink="/clients" class="btn-secondary">Retour à la liste</a>
          </div>
        </div>
      } @else if (customer(); as item) {
        @if (!item.is_active) {
          <div class="inactive-banner" role="status">
            <strong>Client désactivé :</strong> ce client ne pourra pas être sélectionné pour de nouvelles opérations lors de l'activation du module commandes, mais sa fiche et son historique restent consultables.
          </div>
        }

        <div class="detail-grid">
          <article class="info-card">
            <div class="info-card__head">
              <h2 class="card-title">Identité et statut</h2>
              <span
                class="status-badge"
                [class.status-badge--active]="item.is_active"
                [class.status-badge--inactive]="!item.is_active"
              >
                {{ item.is_active ? 'Actif' : 'Inactif' }}
              </span>
            </div>

            <dl class="meta-list">
              <div class="meta-row">
                <dt>Nom / Établissement</dt>
                <dd>{{ item.name }}</dd>
              </div>
              <div class="meta-row">
                <dt>Type de clientèle</dt>
                <dd>
                  <span class="type-badge">{{ item.customer_type_label }}</span>
                </dd>
              </div>
              <div class="meta-row">
                <dt>Contact</dt>
                <dd>{{ item.contact_name || '—' }}</dd>
              </div>
              <div class="meta-row">
                <dt>Créé par</dt>
                <dd>{{ item.created_by?.username || '—' }}</dd>
              </div>
              <div class="meta-row">
                <dt>Date de création</dt>
                <dd>{{ formatDate(item.created_at) }}</dd>
              </div>
              <div class="meta-row">
                <dt>Dernière modification</dt>
                <dd>{{ formatDate(item.updated_at) }}</dd>
              </div>
            </dl>
          </article>

          <article class="info-card">
            <h2 class="card-title">Coordonnées et localisation</h2>
            <dl class="meta-list">
              <div class="meta-row">
                <dt>Téléphone principal</dt>
                <dd>{{ item.phone }}</dd>
              </div>
              <div class="meta-row">
                <dt>Téléphone secondaire</dt>
                <dd>{{ item.phone_secondary || '—' }}</dd>
              </div>
              <div class="meta-row">
                <dt>Ville</dt>
                <dd>{{ item.city }}</dd>
              </div>
              <div class="meta-row">
                <dt>Quartier / localisation</dt>
                <dd>{{ item.district || '—' }}</dd>
              </div>
              <div class="meta-row">
                <dt>Adresse / indications</dt>
                <dd class="text-pre">{{ item.address || '—' }}</dd>
              </div>
            </dl>
          </article>

          <article class="info-card info-card--span-2">
            <h2 class="card-title">Notes internes</h2>
            <p class="notes-body">{{ item.notes || 'Aucune note interne enregistrée.' }}</p>
          </article>

          <article class="info-card info-card--span-2" data-section="commercial-extension">
            <h2 class="card-title">Suivi commercial</h2>
            <p class="commercial-placeholder">
              Les informations commerciales (commandes, montants d'achat et historique des commandes) seront intégrées avec le module commandes. Aucune statistique fictive n'est affichée.
            </p>
          </article>
        </div>

        <section class="history-card" aria-labelledby="customer-history-title">
          <div class="history-head">
            <h2 id="customer-history-title" class="card-title">Historique des actions</h2>
            <span class="history-count">
              {{ historyTotal() }} {{ historyTotal() > 1 ? 'entrées' : 'entrée' }}
            </span>
          </div>

          @if (loadingHistory()) {
            <div class="state-card state-card--compact" role="status" aria-live="polite">
              <div class="spinner" aria-hidden="true"></div>
              <p class="state-desc">Chargement de l'historique…</p>
            </div>
          } @else if (historyError(); as hErr) {
            <div class="state-card state-card--error state-card--compact" role="alert">
              <p class="state-title">Impossible de charger l'historique</p>
              <p class="state-desc">{{ hErr }}</p>
              <button type="button" class="btn-secondary btn-sm" (click)="fetchHistory(historyPage())">
                Réessayer
              </button>
            </div>
          } @else if (historyItems().length === 0) {
            <div class="state-card state-card--compact">
              <p class="state-desc">Aucun événement enregistré dans l'historique de ce client.</p>
            </div>
          } @else {
            <ul class="history-list">
              @for (entry of historyItems(); track entry.id) {
                <li class="history-item">
                  <div class="history-item__top">
                    <span class="history-action">{{ entry.action_label || entry.action }}</span>
                    <span class="history-date">{{ formatDate(entry.created_at) }}</span>
                  </div>
                  <div class="history-actor">
                    Par <strong>{{ entry.actor_label || entry.actor?.username || 'Système' }}</strong>
                  </div>
                  @if (detailSummary(entry.details).length > 0) {
                    <ul class="history-details">
                      @for (line of detailSummary(entry.details); track line) {
                        <li>{{ line }}</li>
                      }
                    </ul>
                  }
                </li>
              }
            </ul>

            @if (historyTotalPages() > 1) {
              <nav class="pagination-bar" aria-label="Pagination de l'historique client">
                <div class="pagination-info">
                  Page <strong>{{ historyPage() }}</strong> sur <strong>{{ historyTotalPages() }}</strong>
                </div>
                <div class="pagination-buttons">
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    [disabled]="historyPage() <= 1 || loadingHistory()"
                    (click)="fetchHistory(historyPage() - 1)"
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    [disabled]="historyPage() >= historyTotalPages() || loadingHistory()"
                    (click)="fetchHistory(historyPage() + 1)"
                  >
                    Suivant
                  </button>
                </div>
              </nav>
            }
          }
        </section>
      }

      @if (confirmDeactivateOpen() && customer(); as target) {
        <div
          class="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="deactivate-modal-title"
        >
          <div class="modal-card">
            <h2 id="deactivate-modal-title" class="modal-title">
              Désactiver le client « {{ target.name }} » ?
            </h2>
            <p class="modal-desc">
              Cette action marque le client comme inactif via une mise à jour partielle (aucune suppression définitive). Il restera consultable dans la liste et l'historique, mais ne pourra plus être sélectionné pour de nouvelles opérations lorsque le module commandes sera disponible.
            </p>
            <div class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                [disabled]="togglingStatus()"
                (click)="closeDeactivateConfirm()"
              >
                Annuler
              </button>
              <button
                type="button"
                class="btn-danger"
                [disabled]="togglingStatus()"
                (click)="confirmDeactivate()"
              >
                {{ togglingStatus() ? 'Désactivation…' : 'Confirmer la désactivation' }}
              </button>
            </div>
          </div>
        </div>
      }
    </section>
  `,
  styles: [`
    .customer-detail-page {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
      max-width: 1040px;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .btn-primary-orange {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.56rem 1.05rem;
      border-radius: 8px;
      border: 1px solid var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
      font-weight: 600;
      font-size: 0.88rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.56rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.88rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-secondary:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .btn-sm {
      padding: 0.4rem 0.75rem;
      font-size: 0.82rem;
    }

    .btn-danger-outline {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.56rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #fca5a5;
      background: #fff5f5;
      color: #b91c1c;
      font-weight: 600;
      font-size: 0.88rem;
      cursor: pointer;
    }

    .btn-danger-outline:hover:not(:disabled) {
      background: #fee2e2;
    }

    .btn-danger {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.56rem 1rem;
      border-radius: 8px;
      border: 1px solid #b91c1c;
      background: #b91c1c;
      color: #ffffff;
      font-weight: 600;
      font-size: 0.88rem;
      cursor: pointer;
    }

    .btn-success-outline {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.56rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #86efac;
      background: #f0fdf4;
      color: #166534;
      font-weight: 600;
      font-size: 0.88rem;
      cursor: pointer;
    }

    .btn-success-outline:hover:not(:disabled) {
      background: #dcfce7;
    }

    .inactive-banner {
      padding: 0.85rem 1.05rem;
      border-radius: 10px;
      border: 1px solid #fed7aa;
      background: #fff7ed;
      color: #9a3412;
      font-size: 0.88rem;
      line-height: 1.45;
    }

    .detail-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.1rem;
    }

    .info-card,
    .history-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.15rem 1.3rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .info-card--span-2 {
      grid-column: span 2;
    }

    .info-card__head,
    .history-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .card-title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .history-count {
      font-size: 0.82rem;
      color: #64748b;
      font-weight: 600;
    }

    .meta-list {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }

    .meta-row {
      display: grid;
      grid-template-columns: 11rem minmax(0, 1fr);
      gap: 0.5rem 0.9rem;
      padding-bottom: 0.55rem;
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
      word-break: break-word;
    }

    .text-pre {
      white-space: pre-line;
    }

    .notes-body {
      margin: 0;
      font-size: 0.9rem;
      color: #334155;
      line-height: 1.55;
      white-space: pre-line;
    }

    .commercial-placeholder {
      margin: 0;
      font-size: 0.86rem;
      color: #64748b;
      line-height: 1.5;
    }

    .type-badge {
      display: inline-block;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      background: #eff6ff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.78rem;
      font-weight: 600;
    }

    .status-badge {
      display: inline-block;
      padding: 0.22rem 0.62rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 600;
    }

    .status-badge--active {
      background: #dcfce7;
      color: #166534;
    }

    .status-badge--inactive {
      background: #f1f5f9;
      color: #475569;
    }

    .history-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .history-item {
      padding: 0.85rem 1rem;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      background: #f8fafc;
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
    }

    .history-item__top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .history-action {
      font-weight: 700;
      font-size: 0.9rem;
      color: var(--jd-navy, #0a2a66);
    }

    .history-date {
      font-size: 0.8rem;
      color: #64748b;
    }

    .history-actor {
      font-size: 0.83rem;
      color: #475569;
    }

    .history-details {
      margin: 0.2rem 0 0;
      padding-left: 1.15rem;
      font-size: 0.82rem;
      color: #334155;
    }

    .pagination-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding-top: 0.4rem;
    }

    .pagination-info {
      font-size: 0.84rem;
      color: #475569;
    }

    .pagination-buttons {
      display: flex;
      gap: 0.5rem;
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
      gap: 0.6rem;
    }

    .state-card--compact {
      padding: 1.25rem 1rem;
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

    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 9500;
      background: rgba(15, 23, 42, 0.48);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }

    .modal-card {
      width: min(100%, 460px);
      background: #ffffff;
      border-radius: 12px;
      padding: 1.35rem 1.5rem;
      box-shadow: 0 20px 35px rgba(15, 23, 42, 0.22);
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .modal-title {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .modal-desc {
      margin: 0;
      font-size: 0.88rem;
      color: #475569;
      line-height: 1.5;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.65rem;
      padding-top: 0.4rem;
      flex-wrap: wrap;
    }

    @media (max-width: 767px) {
      .detail-grid {
        grid-template-columns: 1fr;
      }

      .info-card--span-2 {
        grid-column: span 1;
      }

      .meta-row {
        grid-template-columns: 1fr;
        gap: 0.2rem;
      }
    }
  `],
})
export class CustomerDetailComponent implements OnInit {
  private readonly customersApi = inject(CustomersApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  protected readonly formatDate = formatDateTime;
  protected readonly detailSummary = summarizeDetails;

  protected readonly canManage = computed<boolean>(() =>
    this.auth.hasPermission('customers.manage'),
  );

  private readonly customerId = signal<number | null>(null);
  protected readonly customer = signal<CustomerItem | null>(null);
  protected readonly loadingCustomer = signal<boolean>(false);
  protected readonly customerError = signal<string | null>(null);

  protected readonly historyItems = signal<CustomerHistoryEntry[]>([]);
  protected readonly historyTotal = signal<number>(0);
  protected readonly historyPage = signal<number>(1);
  protected readonly historyPageSize = signal<number>(20);
  protected readonly loadingHistory = signal<boolean>(false);
  protected readonly historyError = signal<string | null>(null);

  protected readonly confirmDeactivateOpen = signal<boolean>(false);
  protected readonly togglingStatus = signal<boolean>(false);

  protected readonly historyTotalPages = computed<number>(() => {
    const size = Math.max(1, this.historyPageSize());
    return Math.max(1, Math.ceil(this.historyTotal() / size));
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const rawId = params.get('id');
      const parsed = rawId ? Number.parseInt(rawId, 10) : Number.NaN;
      if (!Number.isFinite(parsed) || parsed <= 0) {
        this.customerId.set(null);
        this.customer.set(null);
        this.customerError.set('Identifiant de client invalide.');
        return;
      }
      this.customerId.set(parsed);
      this.reloadAll();
    });
  }

  protected reloadAll(): void {
    const id = this.customerId();
    if (id === null) return;
    this.fetchCustomer(id);
    this.fetchHistory(1);
  }

  private fetchCustomer(id: number): void {
    this.loadingCustomer.set(true);
    this.customerError.set(null);

    this.customersApi.getById(id).subscribe({
      next: (data) => {
        this.customer.set(data);
        this.loadingCustomer.set(false);
      },
      error: (err: ApiError) => {
        this.customerError.set(err?.message || 'Erreur lors du chargement de la fiche client.');
        this.loadingCustomer.set(false);
      },
    });
  }

  protected fetchHistory(page: number): void {
    const id = this.customerId();
    if (id === null) return;

    const targetPage = Math.max(1, page);
    this.loadingHistory.set(true);
    this.historyError.set(null);

    this.customersApi
      .getHistory(id, { page: targetPage, page_size: this.historyPageSize() })
      .subscribe({
        next: (res) => {
          this.historyItems.set(res.results ?? []);
          this.historyTotal.set(typeof res.count === 'number' ? res.count : 0);
          this.historyPage.set(typeof res.page === 'number' && res.page > 0 ? res.page : targetPage);
          if (typeof res.page_size === 'number' && res.page_size > 0) {
            this.historyPageSize.set(res.page_size);
          }
          this.loadingHistory.set(false);
        },
        error: (err: ApiError) => {
          this.historyError.set(err?.message || 'Erreur lors du chargement de l’historique.');
          this.loadingHistory.set(false);
        },
      });
  }

  protected openDeactivateConfirm(): void {
    if (!this.canManage() || !this.customer()?.is_active) return;
    this.confirmDeactivateOpen.set(true);
  }

  protected closeDeactivateConfirm(): void {
    if (this.togglingStatus()) return;
    this.confirmDeactivateOpen.set(false);
  }

  protected confirmDeactivate(): void {
    const current = this.customer();
    if (!current || !this.canManage() || this.togglingStatus()) return;

    this.togglingStatus.set(true);
    this.customersApi.patch(current.id, { is_active: false }).subscribe({
      next: (updated) => {
        this.customer.set(updated);
        this.togglingStatus.set(false);
        this.confirmDeactivateOpen.set(false);
        this.toast.success('Le client a bien été désactivé.');
        this.fetchHistory(1);
      },
      error: (err: ApiError) => {
        this.togglingStatus.set(false);
        this.toast.error(err?.message || 'Impossible de désactiver ce client.');
      },
    });
  }

  protected activateCustomer(): void {
    const current = this.customer();
    if (!current || !this.canManage() || current.is_active || this.togglingStatus()) return;

    this.togglingStatus.set(true);
    this.customersApi.patch(current.id, { is_active: true }).subscribe({
      next: (updated) => {
        this.customer.set(updated);
        this.togglingStatus.set(false);
        this.toast.success('Le client a bien été activé.');
        this.fetchHistory(1);
      },
      error: (err: ApiError) => {
        this.togglingStatus.set(false);
        this.toast.error(err?.message || 'Impossible d’activer ce client.');
      },
    });
  }
}