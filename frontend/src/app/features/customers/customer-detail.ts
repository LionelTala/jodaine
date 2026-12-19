import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  CustomerBalance,
  CustomerHistoryEntry,
  CustomerItem,
  CustomersApiService,
} from '../../core/customers/customers.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';
import { CustomerOrdersHistoryComponent } from './customer-orders-history';
import {
  CUSTOMER_PERIOD_OPTIONS,
  formatDoualaDateTime,
  formatFcfaAmount,
  resolvePeriodDates,
} from './customer-statistics-dates';
import {
  CustomerOrderHistoryItem,
  CustomerOrderOrdering,
  CustomerPeriodPreset,
  CustomerStatisticsSummary,
  CustomerTopProduct,
} from './customer-statistics.model';
import { CustomerStatisticsService } from './customer-statistics.service';
import { CustomerTopProductsComponent } from './customer-top-products';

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
  imports: [
    RouterLink,
    PageHeaderComponent,
    CustomerTopProductsComponent,
    CustomerOrdersHistoryComponent,
  ],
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
          <a [routerLink]="['/clients']" [queryParams]="{ depot: depotId() ?? null }" class="btn-secondary">
            Retour à la liste
          </a>
          @if (customer(); as item) {
            @if (canManage()) {
              <a
                [routerLink]="['/clients', item.id, 'modifier']"
                [queryParams]="{ depot: depotId() ?? null }"
                class="btn-primary-orange"
              >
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
              <div class="info-card__badges">
                @if (resolvedDepot(); as dep) {
                  <span class="depot-badge" title="Dépôt du client">
                    {{ dep.code }} — {{ dep.name }}
                  </span>
                }
                <span
                  class="status-badge"
                  [class.status-badge--active]="item.is_active"
                  [class.status-badge--inactive]="!item.is_active"
                >
                  {{ item.is_active ? 'Actif' : 'Inactif' }}
                </span>
              </div>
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
        </div>

        <hr class="section-divider" />

        @if (!balanceForbidden()) {
          <section
            class="balance-section"
            aria-labelledby="customer-balance-title"
            data-section="financial-situation"
          >
            <div class="stats-section__head">
              <div>
                <h2 id="customer-balance-title" class="section-heading">
                  Situation financière
                </h2>
                <p class="section-subtitle">
                  Synthèse des montants dus, des paiements reçus et de la dette actuelle.
                </p>
              </div>
            </div>

            @if (balanceLoading()) {
              <div class="state-card state-card--compact" role="status" aria-live="polite">
                <div class="spinner" aria-hidden="true"></div>
                <p class="state-desc">Chargement de la situation financière…</p>
              </div>
            } @else if (balanceError(); as bErr) {
              <div class="state-card state-card--error state-card--compact" role="alert">
                <p class="state-title">Erreur lors du chargement</p>
                <p class="state-desc">{{ bErr }}</p>
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  (click)="fetchBalance(customerId()!)"
                >
                  Réessayer
                </button>
              </div>
            } @else if (balance(); as bal) {
              <div class="kpi-grid" role="region" aria-label="Situation financière">
                <article class="kpi-card">
                  <span class="kpi-card__label">Total dû</span>
                  <strong class="kpi-card__value">
                    {{ formatFcfa(bal.total_due) }}
                  </strong>
                  <span class="kpi-card__meta">Somme des commandes validées</span>
                </article>

                <article class="kpi-card kpi-card--accent-green">
                  <span class="kpi-card__label">Déjà payé</span>
                  <strong class="kpi-card__value kpi-card__value--green">
                    {{ formatFcfa(bal.total_paid) }}
                  </strong>
                  <span class="kpi-card__meta">Paiements reçus</span>
                </article>

                <article
                  class="kpi-card"
                  [class.kpi-card--accent-red]="hasDebt()"
                  [class.kpi-card--accent-green]="!hasDebt()"
                >
                  <span class="kpi-card__label">Solde dû</span>
                  <strong
                    class="kpi-card__value"
                    [class.kpi-card__value--red]="hasDebt()"
                    [class.kpi-card__value--green]="!hasDebt()"
                  >
                    {{ formatFcfa(bal.balance) }}
                  </strong>
                  @if (hasDebt()) {
                    <span class="kpi-card__meta">Dette actuelle</span>
                  } @else {
                    <span class="kpi-card__meta">Aucune dette</span>
                  }
                </article>

                @if (hasCreditLimit()) {
                  <article class="kpi-card kpi-card--wide">
                    <span class="kpi-card__label">Limite de crédit</span>
                    <strong class="kpi-card__value">
                      {{ formatFcfa(bal.credit_limit) }}
                    </strong>
                    <div class="credit-gauge" role="progressbar" [attr.aria-valuenow]="creditUsagePercent()" aria-valuemin="0" aria-valuemax="100">
                      <div class="credit-gauge__track">
                        <div
                          class="credit-gauge__fill"
                          [class.credit-gauge__fill--danger]="creditUsagePercent() >= 80"
                          [class.credit-gauge__fill--warn]="creditUsagePercent() >= 50 && creditUsagePercent() < 80"
                          [style.width.%]="creditUsagePercent()"
                        ></div>
                      </div>
                      <span class="credit-gauge__label">
                        {{ creditUsagePercent() }}% utilisé ({{ formatFcfa(bal.balance) }} / {{ formatFcfa(bal.credit_limit) }})
                      </span>
                    </div>
                    <span class="kpi-card__meta">Dette actuelle / limite</span>
                  </article>
                }
              </div>

              @if (!hasDebt()) {
                <div class="empty-stats-banner" role="status">
                  <p class="empty-stats-banner__title">Aucune dette</p>
                  <p class="empty-stats-banner__desc">
                    Ce client n'a pas de dette en cours. Solde : {{ formatFcfa(bal.balance) }}.
                  </p>
                </div>
              }
            }
          </section>
        }

        <section
          class="stats-section"
          aria-labelledby="customer-stats-title"
          data-section="commercial-statistics"
        >
          <div class="stats-section__head">
            <div>
              <h2 id="customer-stats-title" class="section-heading">
                Statistiques et activité commerciale
              </h2>
              <p class="section-subtitle">
                Indicateurs issus des commandes enregistrées (fuseau Africa/Douala).
              </p>
            </div>

            <div class="period-filter-box">
              <label class="period-label" for="stats-period-select">Période</label>
              <select
                id="stats-period-select"
                class="period-select"
                [value]="selectedPeriod()"
                [disabled]="!canViewStats() || loadingStats()"
                (change)="onPeriodChange($any($event.target).value)"
              >
                @for (opt of periodOptions; track opt.value) {
                  <option [value]="opt.value">{{ opt.label }}</option>
                }
              </select>
            </div>
          </div>

          @if (selectedPeriod() === 'CUSTOM') {
            <div class="custom-dates-bar" role="group" aria-label="Période personnalisée">
              <div class="date-field">
                <label class="date-label" for="stats-date-from">Date de début</label>
                <input
                  id="stats-date-from"
                  type="date"
                  class="date-input"
                  [value]="customDateFrom()"
                  [disabled]="!canViewStats() || loadingStats()"
                  (change)="onCustomDateChange('from', $any($event.target).value)"
                />
              </div>
              <div class="date-field">
                <label class="date-label" for="stats-date-to">Date de fin</label>
                <input
                  id="stats-date-to"
                  type="date"
                  class="date-input"
                  [value]="customDateTo()"
                  [disabled]="!canViewStats() || loadingStats()"
                  (change)="onCustomDateChange('to', $any($event.target).value)"
                />
              </div>
              @if (customDateError(); as dErr) {
                <p class="date-validation-error" role="alert">{{ dErr }}</p>
              }
            </div>
          }

          @if (!canViewStats()) {
            <div class="state-card state-card--compact" role="status">
              <p class="state-title">Consultation commerciale non autorisée</p>
              <p class="state-desc">
                L’accès aux statistiques commerciales requiert les permissions clients et commandes.
              </p>
            </div>
          } @else if (statsForbidden()) {
            <div class="state-card state-card--error state-card--compact" role="alert">
              <p class="state-title">Accès refusé (403)</p>
              <p class="state-desc">
                {{ statsError() || 'Vous ne disposez pas des droits nécessaires pour consulter ces statistiques.' }}
              </p>
            </div>
          } @else if (loadingStats()) {
            <div class="state-card state-card--compact" role="status" aria-live="polite">
              <div class="spinner" aria-hidden="true"></div>
              <p class="state-desc">Chargement des statistiques commerciales…</p>
            </div>
          } @else if (statsError(); as sErr) {
            <div class="state-card state-card--error state-card--compact" role="alert">
              <p class="state-title">Erreur lors du chargement des statistiques</p>
              <p class="state-desc">{{ sErr }}</p>
              <button
                type="button"
                class="btn-secondary btn-sm"
                (click)="fetchStatistics()"
              >
                Réessayer
              </button>
            </div>
          } @else {
            @if (summary(); as sum) {
              <div class="kpi-grid" role="region" aria-label="Indicateurs commerciaux">
                <article class="kpi-card">
                  <span class="kpi-card__label">Nombre de commandes</span>
                  <strong class="kpi-card__value">{{ sum.total_orders }}</strong>
                  <span class="kpi-card__meta">
                    {{ sum.distinct_products_count }} {{ sum.distinct_products_count > 1 ? 'produits distincts' : 'produit distinct' }}
                  </span>
                </article>

                <article class="kpi-card kpi-card--accent-blue">
                  <span class="kpi-card__label">Montant total des achats</span>
                  <strong class="kpi-card__value kpi-card__value--blue">
                    {{ formatFcfa(sum.total_amount_fcfa) }}
                  </strong>
                  <span class="kpi-card__meta">Montants nets appliqués</span>
                </article>

                <article class="kpi-card">
                  <span class="kpi-card__label">Panier moyen</span>
                  <strong class="kpi-card__value">
                    {{ formatFcfa(sum.average_order_amount_fcfa) }}
                  </strong>
                  <span class="kpi-card__meta">Moyenne par commande</span>
                </article>

                <article class="kpi-card kpi-card--accent-orange">
                  <span class="kpi-card__label">Total des réductions accordées</span>
                  <strong class="kpi-card__value kpi-card__value--orange">
                    {{ formatFcfa(sum.total_discount_fcfa) }}
                  </strong>
                  <span class="kpi-card__meta">Réductions déduites</span>
                </article>

                <article class="kpi-card kpi-card--wide">
                  <span class="kpi-card__label">Dernière commande</span>
                  <strong class="kpi-card__value kpi-card__value--sm">
                    {{ sum.last_order_at ? formatDoualaDate(sum.last_order_at) : 'Aucune commande' }}
                  </strong>
                  <span class="kpi-card__meta">Horodatage Africa/Douala</span>
                </article>
              </div>

              @if (sum.total_orders === 0) {
                <div class="empty-stats-banner" role="status">
                  <p class="empty-stats-banner__title">Aucune commande enregistrée sur cette période</p>
                  <p class="empty-stats-banner__desc">
                    Les indicateurs affichent zéro. Revenez consulter cette section pour suivre l’activité future du client.
                  </p>
                </div>
              }
            }

            <hr class="sub-divider" />

            <app-customer-top-products
              [items]="topProducts()"
              [loading]="loadingStats()"
              [hiddenForPermission]="!canViewStats() || statsForbidden()"
            />

            <hr class="sub-divider" />

            <app-customer-orders-history
              [orders]="customerOrders()"
              [totalCount]="ordersTotalCount()"
              [page]="ordersPage()"
              [pageSize]="ordersPageSize()"
              [ordering]="ordersOrdering()"
              [loading]="loadingOrders()"
              [errorMsg]="ordersError()"
              [hiddenForPermission]="!canViewStats() || statsForbidden()"
              (pageChange)="onOrdersPageChange($event)"
              (orderingChange)="onOrdersOrderingChange($event)"
              (retry)="fetchCustomerOrders(ordersPage())"
            />
          }
        </section>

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
    .history-card,
    .stats-section {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.15rem 1.3rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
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

    .info-card__badges {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      flex-wrap: wrap;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.3rem 0.6rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }

    .card-title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .section-divider {
      border: none;
      border-top: 1px solid #cbd5e1;
      margin: 0.15rem 0;
    }

    .sub-divider {
      border: none;
      border-top: 1px solid #e2e8f0;
      margin: 0.25rem 0;
    }

    .stats-section__head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }

    .section-heading {
      margin: 0;
      font-size: 1.12rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .section-subtitle {
      margin: 0.2rem 0 0;
      font-size: 0.84rem;
      color: #64748b;
    }

    .period-filter-box {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
    }

    .period-label,
    .date-label {
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
    }

    .period-select,
    .date-input {
      padding: 0.48rem 0.72rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      color: #0f172a;
      font-size: 0.86rem;
      font-weight: 500;
    }

    .period-select:focus,
    .date-input:focus {
      outline: 2px solid rgba(29, 78, 216, 0.22);
      border-color: #1d4ed8;
      background: #ffffff;
    }

    .custom-dates-bar {
      display: flex;
      align-items: flex-end;
      gap: 0.85rem;
      flex-wrap: wrap;
      padding: 0.8rem 0.95rem;
      border-radius: 10px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
    }

    .date-field {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      min-width: 11rem;
    }

    .date-validation-error {
      margin: 0;
      font-size: 0.82rem;
      font-weight: 600;
      color: #b91c1c;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.9rem;
    }

    .kpi-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-top: 3px solid var(--jd-navy, #0a2a66);
      border-radius: 10px;
      padding: 0.95rem 1.05rem;
      display: flex;
      flex-direction: column;
      gap: 0.32rem;
    }

    .kpi-card--accent-blue {
      border-top-color: #1d4ed8;
    }

    .kpi-card--accent-orange {
      border-top-color: var(--jd-orange, #f97316);
    }

    .kpi-card--accent-green {
      border-top-color: #16a34a;
    }

    .kpi-card--accent-red {
      border-top-color: #b91c1c;
    }

    .kpi-card__value--green {
      color: #16a34a;
    }

    .kpi-card__value--red {
      color: #b91c1c;
    }

    .balance-section {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.15rem 1.3rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .credit-gauge {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      margin-top: 0.4rem;
    }

    .credit-gauge__track {
      width: 100%;
      height: 8px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }

    .credit-gauge__fill {
      height: 100%;
      background: #16a34a;
      border-radius: 999px;
      transition: width 250ms ease;
    }

    .credit-gauge__fill--warn {
      background: #ea580c;
    }

    .credit-gauge__fill--danger {
      background: #b91c1c;
    }

    .credit-gauge__label {
      font-size: 0.78rem;
      color: #64748b;
    }

    .kpi-card--wide {
      grid-column: span 2;
    }

    .kpi-card__label {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #475569;
    }

    .kpi-card__value {
      font-size: 1.3rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
      line-height: 1.25;
      word-break: break-word;
    }

    .kpi-card__value--blue {
      color: #1d4ed8;
    }

    .kpi-card__value--orange {
      color: #ea580c;
    }

    .kpi-card__value--sm {
      font-size: 1.05rem;
    }

    .kpi-card__meta {
      font-size: 0.78rem;
      color: #64748b;
    }

    .empty-stats-banner {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      background: #f8fafc;
      border: 1px dashed #cbd5e1;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .empty-stats-banner__title {
      margin: 0;
      font-size: 0.88rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .empty-stats-banner__desc {
      margin: 0;
      font-size: 0.83rem;
      color: #64748b;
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
      background: rgba(15, 23, 42, 0.55);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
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

    @media (max-width: 900px) {
      .kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .kpi-card--wide {
        grid-column: span 2;
      }
    }

    @media (max-width: 767px) {
      .detail-grid,
      .kpi-grid {
        grid-template-columns: 1fr;
      }

      .info-card--span-2,
      .kpi-card--wide {
        grid-column: span 1;
      }

      .meta-row {
        grid-template-columns: 1fr;
        gap: 0.2rem;
      }

      .period-filter-box,
      .period-select,
      .date-field,
      .date-input {
        width: 100%;
      }
    }
  `],
})
export class CustomerDetailComponent implements OnInit, OnDestroy {
  private readonly customersApi = inject(CustomersApiService);
  private readonly statsApi = inject(CustomerStatisticsService);
  private readonly depotService = inject(DepotService);
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  private readonly destroy$ = new Subject<void>();

  protected readonly formatDate = formatDateTime;
  protected readonly formatDoualaDate = formatDoualaDateTime;
  protected readonly formatFcfa = formatFcfaAmount;
  protected readonly detailSummary = summarizeDetails;
  protected readonly periodOptions = CUSTOMER_PERIOD_OPTIONS;

  protected readonly canManage = computed<boolean>(() =>
    this.auth.hasPermission('customers.manage'),
  );

  protected readonly canViewStats = computed<boolean>(() =>
    this.statsApi.canViewCustomerStatistics(),
  );

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);

  protected readonly customerId = signal<number | null>(null);
  protected readonly customer = signal<CustomerItem | null>(null);
  protected readonly loadingCustomer = signal<boolean>(false);
  protected readonly customerError = signal<string | null>(null);

  protected readonly resolvedDepot = computed<Depot | null>(() => {
    const c = this.customer();
    if (!c || c.depot_id === null || c.depot_id === undefined) return null;
    const id = Number(c.depot_id);
    if (!Number.isFinite(id)) return null;
    return this.depots().find((d) => Number(d.id) === id) ?? null;
  });

  protected readonly selectedPeriod = signal<CustomerPeriodPreset>('ALL');
  protected readonly customDateFrom = signal<string>('');
  protected readonly customDateTo = signal<string>('');
  protected readonly customDateError = signal<string | null>(null);

  protected readonly summary = signal<CustomerStatisticsSummary | null>(null);
  protected readonly topProducts = signal<CustomerTopProduct[]>([]);
  protected readonly loadingStats = signal<boolean>(false);
  protected readonly statsError = signal<string | null>(null);
  protected readonly statsForbidden = signal<boolean>(false);

  protected readonly customerOrders = signal<CustomerOrderHistoryItem[]>([]);
  protected readonly ordersTotalCount = signal<number>(0);
  protected readonly ordersPage = signal<number>(1);
  protected readonly ordersPageSize = signal<number>(20);
  protected readonly ordersOrdering = signal<CustomerOrderOrdering>('-created_at');
  protected readonly loadingOrders = signal<boolean>(false);
  protected readonly ordersError = signal<string | null>(null);

  protected readonly historyItems = signal<CustomerHistoryEntry[]>([]);
  protected readonly historyTotal = signal<number>(0);
  protected readonly historyPage = signal<number>(1);
  protected readonly historyPageSize = signal<number>(20);
  protected readonly loadingHistory = signal<boolean>(false);
  protected readonly historyError = signal<string | null>(null);

  protected readonly confirmDeactivateOpen = signal<boolean>(false);
  protected readonly togglingStatus = signal<boolean>(false);

  protected readonly balance = signal<CustomerBalance | null>(null);
  protected readonly balanceLoading = signal<boolean>(false);
  protected readonly balanceError = signal<string | null>(null);
  protected readonly balanceForbidden = signal<boolean>(false);

  protected readonly hasDebt = computed<boolean>(() => {
    const b = this.balance();
    if (!b) return false;
    const n = Number(b.balance);
    return Number.isFinite(n) && n > 0;
  });

  protected readonly hasCreditLimit = computed<boolean>(() => {
    const b = this.balance();
    if (!b) return false;
    const n = Number(b.credit_limit);
    return Number.isFinite(n) && n > 0;
  });

  protected readonly creditUsagePercent = computed<number>(() => {
    const b = this.balance();
    if (!b) return 0;
    const balance = Number(b.balance);
    const limit = Number(b.credit_limit);
    if (!Number.isFinite(balance) || !Number.isFinite(limit) || limit <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((balance / limit) * 100)));
  });

  protected readonly historyTotalPages = computed<number>(() => {
    const size = Math.max(1, this.historyPageSize());
    return Math.max(1, Math.ceil(this.historyTotal() / size));
  });

  ngOnInit(): void {
    this.depotService.list({ page: 1, page_size: 100 }).subscribe({
      next: (res) => this.depots.set(res.results ?? []),
      error: () => this.depots.set([]),
    });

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
        this.customerId.set(null);
        this.customer.set(null);
        this.summary.set(null);
        this.topProducts.set([]);
        this.customerOrders.set([]);
        this.customerError.set('Identifiant de client invalide.');
        return;
      }
      this.customerId.set(parsed);
      this.reloadAll();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected reloadAll(): void {
    const id = this.customerId();
    if (id === null) return;
    this.fetchCustomer(id);
    this.fetchStatistics();
    this.fetchCustomerOrders(1);
    this.fetchHistory(1);
    this.fetchBalance(id);
  }

  protected fetchBalance(id: number): void {
    this.balanceLoading.set(true);
    this.balanceError.set(null);
    this.balanceForbidden.set(false);

    this.customersApi.getBalance(id, this.depotId()).subscribe({
      next: (bal) => {
        this.balance.set(bal);
        this.balanceLoading.set(false);
      },
      error: (err: ApiError) => {
        this.balanceLoading.set(false);
        const status = (err as { status?: number })?.status ?? 0;
        if (status === 403) {
          this.balanceForbidden.set(true);
          this.balance.set(null);
          return;
        }
        this.balanceError.set(
          err?.message || 'Impossible de charger la situation financière.',
        );
        this.balance.set(null);
      },
    });
  }

  protected onPeriodChange(rawValue: string): void {
    const nextPeriod = (rawValue as CustomerPeriodPreset) || 'ALL';
    this.selectedPeriod.set(nextPeriod);
    this.customDateError.set(null);
    this.ordersPage.set(1);
    this.fetchStatistics();
    this.fetchCustomerOrders(1);
  }

  protected onCustomDateChange(boundary: 'from' | 'to', rawValue: string): void {
    if (boundary === 'from') {
      this.customDateFrom.set(rawValue);
    } else {
      this.customDateTo.set(rawValue);
    }

    const fromVal = this.customDateFrom().trim();
    const toVal = this.customDateTo().trim();

    if (fromVal && toVal && fromVal > toVal) {
      this.customDateError.set('La date de début ne peut pas être postérieure à la date de fin.');
      return;
    }

    this.customDateError.set(null);
    this.ordersPage.set(1);
    this.fetchStatistics();
    this.fetchCustomerOrders(1);
  }

  protected onOrdersPageChange(nextPage: number): void {
    this.fetchCustomerOrders(nextPage);
  }

  protected onOrdersOrderingChange(nextOrdering: CustomerOrderOrdering): void {
    this.ordersOrdering.set(nextOrdering);
    this.fetchCustomerOrders(1);
  }

  protected fetchStatistics(): void {
    const id = this.customerId();
    if (id === null) return;

    this.statsForbidden.set(false);
    this.statsError.set(null);

    if (!this.canViewStats()) {
      this.summary.set(null);
      this.topProducts.set([]);
      this.loadingStats.set(false);
      return;
    }

    const bounds = resolvePeriodDates(
      this.selectedPeriod(),
      this.customDateFrom(),
      this.customDateTo(),
    );

    if (bounds.dateFrom && bounds.dateTo && bounds.dateFrom > bounds.dateTo) {
      this.customDateError.set('La date de début ne peut pas être postérieure à la date de fin.');
      return;
    }

    this.loadingStats.set(true);

    this.statsApi
      .getStatistics(id, {
        date_from: bounds.dateFrom,
        date_to: bounds.dateTo,
      })
      .subscribe({
        next: (res) => {
          this.summary.set(res?.summary ?? null);
          this.topProducts.set(res?.top_products ?? []);
          this.loadingStats.set(false);
        },
        error: (err: unknown) => {
          this.loadingStats.set(false);
          const status =
            (err as HttpErrorResponse)?.status ??
            (err as ApiError)?.status;

          if (status === 403) {
            this.statsForbidden.set(true);
            this.summary.set(null);
            this.topProducts.set([]);
            this.statsError.set(
              (err as ApiError)?.message ||
                'Accès refusé (403) : permissions insuffisantes pour consulter les statistiques.',
            );
            return;
          }

          const dateFromErr =
            (err as ApiError)?.errors?.['date_from']?.[0] ??
            (err as HttpErrorResponse)?.error?.errors?.['date_from']?.[0];

          if (status === 400 && dateFromErr) {
            this.customDateError.set(String(dateFromErr));
            return;
          }

          this.statsError.set(
            (err as ApiError)?.message ||
              (err as HttpErrorResponse)?.message ||
              'Impossible de charger les statistiques commerciales.',
          );
        },
      });
  }

  protected fetchCustomerOrders(page: number): void {
    const id = this.customerId();
    if (id === null) return;

    this.ordersError.set(null);

    if (!this.canViewStats()) {
      this.customerOrders.set([]);
      this.ordersTotalCount.set(0);
      this.loadingOrders.set(false);
      return;
    }

    const bounds = resolvePeriodDates(
      this.selectedPeriod(),
      this.customDateFrom(),
      this.customDateTo(),
    );

    if (bounds.dateFrom && bounds.dateTo && bounds.dateFrom > bounds.dateTo) {
      return;
    }

    const targetPage = Math.max(1, page);
    this.loadingOrders.set(true);

    this.statsApi
      .getOrders(id, {
        date_from: bounds.dateFrom,
        date_to: bounds.dateTo,
        page: targetPage,
        page_size: this.ordersPageSize(),
        ordering: this.ordersOrdering(),
      })
      .subscribe({
        next: (res) => {
          this.customerOrders.set(res?.results ?? []);
          this.ordersTotalCount.set(typeof res?.count === 'number' ? res.count : 0);
          this.ordersPage.set(
            typeof res?.page === 'number' && res.page > 0 ? res.page : targetPage,
          );
          if (typeof res?.page_size === 'number' && res.page_size > 0) {
            this.ordersPageSize.set(res.page_size);
          }
          this.loadingOrders.set(false);
        },
        error: (err: unknown) => {
          this.loadingOrders.set(false);
          const status =
            (err as HttpErrorResponse)?.status ??
            (err as ApiError)?.status;

          if (status === 403) {
            this.statsForbidden.set(true);
            this.customerOrders.set([]);
            this.ordersTotalCount.set(0);
            this.ordersError.set(
              (err as ApiError)?.message ||
                'Accès refusé (403) : permissions insuffisantes pour consulter les commandes.',
            );
            return;
          }

          this.ordersError.set(
            (err as ApiError)?.message ||
              (err as HttpErrorResponse)?.message ||
              'Impossible de charger l’historique des commandes.',
          );
        },
      });
  }

  private fetchCustomer(id: number): void {
    this.loadingCustomer.set(true);
    this.customerError.set(null);

    this.customersApi.getById(id, null).subscribe({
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
      .getHistory(id, { page: targetPage, page_size: this.historyPageSize() }, null)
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

