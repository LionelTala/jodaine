import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';

import { AuthService } from '../../core/auth/auth.service';
import {
  ApiError,
  CustomerItem,
  CustomerListParams,
  CustomerOrdering,
  CustomerType,
  CustomersApiService,
  isDepotMissing,
} from '../../core/customers/customers.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { PageHeaderComponent } from '../../shared/page-header';

interface CustomerTypeOption {
  value: CustomerType | '';
  label: string;
}

const CUSTOMER_TYPE_OPTIONS: CustomerTypeOption[] = [
  { value: '', label: 'Tous les types' },
  { value: 'BAR', label: 'Bar' },
  { value: 'RESTAURANT', label: 'Restaurant' },
  { value: 'BOUTIQUE', label: 'Boutique' },
  { value: 'HOTEL', label: 'Hôtel' },
  { value: 'PARTICULIER', label: 'Particulier' },
  { value: 'AUTRE', label: 'Autre' },
];

const ALLOWED_TYPES = new Set<CustomerType>([
  'BAR',
  'RESTAURANT',
  'BOUTIQUE',
  'HOTEL',
  'PARTICULIER',
  'AUTRE',
]);

const ALLOWED_ORDERINGS = new Set<CustomerOrdering>([
  '-created_at',
  'created_at',
  'name',
  '-name',
  'city',
  '-city',
  'updated_at',
  '-updated_at',
]);

function formatCreatedDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
  }).format(parsed);
}

@Component({
  selector: 'app-customers-list',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="customers-page">
      <app-page-header
        title="Gestion de la clientèle"
        subtitle="Retrouvez et gérez les clients de Jodaine Africa."
      >
        @if (canManageCustomers() && !needsDepot()) {
          <a
            actions
            [routerLink]="['/clients/nouveau']"
            [queryParams]="{ depot: depotId() ?? null }"
            class="btn-primary-orange"
          >
            Ajouter un client
          </a>
        }
      </app-page-header>

      <div class="depot-bar">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="cust-depot" class="field-label">Dépôt</label>
            <select
              id="cust-depot"
              class="field-select"
              [value]="depotId() ?? ''"
              (change)="onDepotChange($event)"
            >
              <option value="">— Sélectionner —</option>
              @for (d of depots(); track d.id) {
                <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
              }
            </select>
          </div>
        } @else if (auth.user()?.depot; as empDepot) {
          <div class="filter-field">
            <label class="field-label">Dépôt</label>
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          </div>
        }
      </div>

      @if (needsDepot()) {
        <div class="state-card" role="status">
          <p class="state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="state-desc">Utilisez le sélecteur « Dépôt » ci-dessus.</p>
        </div>
      } @else {
        <div class="filters-card">
          <div class="filters-grid">
            <div class="field field--grow">
              <label class="label" for="customer-search">Recherche</label>
              <input
                id="customer-search"
                type="search"
                class="input"
                placeholder="Nom, téléphone, contact, ville, quartier..."
                [value]="searchTerm()"
                (input)="onSearchInput($event)"
              />
            </div>

            <div class="field">
              <label class="label" for="customer-type">Type de clientèle</label>
              <select
                id="customer-type"
                class="select"
                [value]="selectedType()"
                (change)="onTypeChange($event)"
              >
                @for (opt of typeOptions; track opt.value) {
                  <option [value]="opt.value">{{ opt.label }}</option>
                }
              </select>
            </div>

            <div class="field">
              <label class="label" for="customer-city">Ville</label>
              <input
                id="customer-city"
                type="text"
                class="input"
                placeholder="Ex. Douala, Yaoundé..."
                [value]="selectedCity()"
                (input)="onCityInput($event)"
              />
            </div>

            <div class="field">
              <label class="label" for="customer-status">Statut</label>
              <select
                id="customer-status"
                class="select"
                [value]="selectedStatus()"
                (change)="onStatusChange($event)"
              >
                <option value="">Tous les statuts</option>
                <option value="true">Actif</option>
                <option value="false">Inactif</option>
              </select>
            </div>

            <div class="field">
              <label class="label" for="customer-ordering">Tri</label>
              <select
                id="customer-ordering"
                class="select"
                [value]="ordering()"
                (change)="onOrderingChange($event)"
              >
                <option value="-created_at">Plus récents</option>
                <option value="created_at">Plus anciens</option>
                <option value="name">Nom (A → Z)</option>
                <option value="-name">Nom (Z → A)</option>
                <option value="city">Ville (A → Z)</option>
                <option value="-city">Ville (Z → A)</option>
              </select>
            </div>
          </div>

          @if (hasActiveFilters()) {
            <div class="filters-footer">
              <span class="results-count">
                {{ totalCount() }} {{ totalCount() > 1 ? 'clients trouvés' : 'client trouvé' }}
              </span>
              <button type="button" class="btn-link" (click)="resetFilters()">
                Réinitialiser les filtres
              </button>
            </div>
          } @else {
            <div class="filters-footer">
              <span class="results-count">
                {{ totalCount() }} {{ totalCount() > 1 ? 'clients au total' : 'client au total' }}
              </span>
            </div>
          }
        </div>

        @if (loading()) {
          <div class="state-card" role="status" aria-live="polite">
            <div class="spinner" aria-hidden="true"></div>
            <p class="state-title">Chargement de la clientèle…</p>
          </div>
        } @else if (errorMsg(); as err) {
          <div class="state-card state-card--error" role="alert">
            <p class="state-title">Impossible de charger les clients</p>
            <p class="state-desc">{{ err }}</p>
            <button type="button" class="btn-secondary" (click)="reloadCurrent()">
              Réessayer
            </button>
          </div>
        } @else if (customers().length === 0) {
          <div class="state-card">
            <p class="state-title">Aucun client trouvé</p>
            <p class="state-desc">
              @if (hasActiveFilters()) {
                Aucun client ne correspond aux critères de recherche ou de filtrage sélectionnés.
              } @else {
                Aucun client n'est encore enregistré dans ce dépôt.
              }
            </p>
            @if (hasActiveFilters()) {
              <button type="button" class="btn-secondary" (click)="resetFilters()">
                Réinitialiser les filtres
              </button>
            } @else if (canManageCustomers()) {
              <a
                [routerLink]="['/clients/nouveau']"
                [queryParams]="{ depot: depotId() ?? null }"
                class="btn-primary-orange"
              >
                Ajouter un client
              </a>
            }
          </div>
        } @else {
          <div class="desktop-table-wrap">
            <table class="customers-table">
              <thead>
                <tr>
                  <th>Nom du client</th>
                  <th>Type</th>
                  <th>Téléphone</th>
                  <th>Localisation</th>
                  <th>Date d'ajout</th>
                  <th>Statut</th>
                  <th class="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (customer of customers(); track customer.id) {
                  <tr>
                    <td class="cell-name">
                      <a
                        [routerLink]="['/clients', customer.id]"
                        [queryParams]="{ depot: depotId() ?? null }"
                        class="customer-link"
                      >
                        {{ customer.name }}
                      </a>
                      @if (customer.contact_name) {
                        <span class="cell-sub">{{ customer.contact_name }}</span>
                      }
                    </td>
                    <td>
                      <span class="type-badge">{{ customer.customer_type_label }}</span>
                    </td>
                    <td class="cell-phone">
                      <span>{{ customer.phone }}</span>
                      @if (customer.phone_secondary) {
                        <span class="cell-sub">{{ customer.phone_secondary }}</span>
                      }
                    </td>
                    <td>
                      <span>{{ customer.city }}</span>
                      @if (customer.district) {
                        <span class="cell-sub">{{ customer.district }}</span>
                      }
                    </td>
                    <td>{{ formatDate(customer.created_at) }}</td>
                    <td>
                      <span
                        class="status-badge"
                        [class.status-badge--active]="customer.is_active"
                        [class.status-badge--inactive]="!customer.is_active"
                      >
                        {{ customer.is_active ? 'Actif' : 'Inactif' }}
                      </span>
                    </td>
                    <td class="col-actions">
                      <div class="row-actions">
                        <a
                          [routerLink]="['/clients', customer.id]"
                          [queryParams]="{ depot: depotId() ?? null }"
                          class="action-btn"
                        >
                          Voir
                        </a>
                        @if (canManageCustomers()) {
                          <a
                            [routerLink]="['/clients', customer.id, 'modifier']"
                            [queryParams]="{ depot: depotId() ?? null }"
                            class="action-btn"
                          >
                            Modifier
                          </a>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="mobile-cards">
            @for (customer of customers(); track customer.id) {
              <article class="customer-card">
                <div class="customer-card__top">
                  <div>
                    <a
                      [routerLink]="['/clients', customer.id]"
                      [queryParams]="{ depot: depotId() ?? null }"
                      class="customer-link customer-card__title"
                    >
                      {{ customer.name }}
                    </a>
                    @if (customer.contact_name) {
                      <div class="cell-sub">{{ customer.contact_name }}</div>
                    }
                  </div>
                  <span
                    class="status-badge"
                    [class.status-badge--active]="customer.is_active"
                    [class.status-badge--inactive]="!customer.is_active"
                  >
                    {{ customer.is_active ? 'Actif' : 'Inactif' }}
                  </span>
                </div>

                <dl class="customer-card__meta">
                  <div>
                    <dt>Type</dt>
                    <dd>{{ customer.customer_type_label }}</dd>
                  </div>
                  <div>
                    <dt>Téléphone</dt>
                    <dd>{{ customer.phone }}</dd>
                  </div>
                  <div>
                    <dt>Localisation</dt>
                    <dd>
                      {{ customer.city }}
                      @if (customer.district) {
                        — {{ customer.district }}
                      }
                    </dd>
                  </div>
                  <div>
                    <dt>Date d'ajout</dt>
                    <dd>{{ formatDate(customer.created_at) }}</dd>
                  </div>
                </dl>

                <div class="customer-card__actions">
                  <a
                    [routerLink]="['/clients', customer.id]"
                    [queryParams]="{ depot: depotId() ?? null }"
                    class="action-btn"
                  >
                    Voir la fiche
                  </a>
                  @if (canManageCustomers()) {
                    <a
                      [routerLink]="['/clients', customer.id, 'modifier']"
                      [queryParams]="{ depot: depotId() ?? null }"
                      class="action-btn"
                    >
                      Modifier
                    </a>
                  }
                </div>
              </article>
            }
          </div>

          @if (totalPages() > 1) {
            <nav class="pagination-bar" aria-label="Pagination des clients">
              <div class="pagination-info">
                Page <strong>{{ currentPage() }}</strong> sur <strong>{{ totalPages() }}</strong>
                ({{ totalCount() }} {{ totalCount() > 1 ? 'résultats' : 'résultat' }})
              </div>
              <div class="pagination-buttons">
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  [disabled]="currentPage() <= 1"
                  (click)="goToPage(currentPage() - 1)"
                >
                  Précédent
                </button>
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  [disabled]="currentPage() >= totalPages()"
                  (click)="goToPage(currentPage() + 1)"
                >
                  Suivant
                </button>
              </div>
            </nav>
          }
        }
      }
    </section>
  `,
  styles: [`
    .customers-page {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .depot-bar {
      display: flex;
      gap: 1rem;
      flex-wrap: wrap;
    }

    .filter-field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 14rem;
    }

    .field-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
    }

    .field-select {
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      padding: 0.5rem 0.7rem;
      font-size: 0.88rem;
      font-family: inherit;
      cursor: pointer;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.42rem 0.65rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }

    .btn-primary-orange {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      padding: 0.6rem 1.05rem;
      border-radius: 8px;
      border: 1px solid var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
      font-weight: 600;
      font-size: 0.9rem;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 150ms ease, border-color 150ms ease;
    }

    .btn-primary-orange:hover {
      filter: brightness(0.95);
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.55rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.875rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-secondary:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .btn-sm {
      padding: 0.42rem 0.75rem;
      font-size: 0.82rem;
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

    .filters-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1rem 1.15rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 0.85rem 1rem;
      align-items: end;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 0;
    }

    .field--grow {
      grid-column: span 2;
    }

    .label {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
    }

    .input,
    .select {
      width: 100%;
      box-sizing: border-box;
      padding: 0.52rem 0.7rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.88rem;
      font-family: inherit;
    }

    .input:focus,
    .select:focus {
      outline: none;
      border-color: var(--jd-navy, #0a2a66);
      box-shadow: 0 0 0 2px rgba(10, 42, 102, 0.12);
    }

    .filters-footer {
      margin-top: 0.85rem;
      padding-top: 0.75rem;
      border-top: 1px solid #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .results-count {
      font-size: 0.84rem;
      color: #475569;
      font-weight: 500;
    }

    .state-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 2.25rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.6rem;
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
      max-width: 460px;
      font-size: 0.9rem;
      color: #64748b;
    }

    .spinner {
      width: 26px;
      height: 26px;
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

    .desktop-table-wrap {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      overflow-x: auto;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .customers-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.88rem;
    }

    .customers-table th {
      padding: 0.75rem 0.9rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-weight: 700;
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }

    .customers-table td {
      padding: 0.78rem 0.9rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: middle;
    }

    .customers-table tbody tr:last-child td {
      border-bottom: none;
    }

    .customers-table tbody tr:hover {
      background: #f8fafc;
    }

    .cell-name {
      font-weight: 600;
    }

    .customer-link {
      color: var(--jd-navy, #0a2a66);
      text-decoration: none;
      font-weight: 600;
    }

    .customer-link:hover {
      text-decoration: underline;
    }

    .cell-sub {
      display: block;
      font-size: 0.78rem;
      font-weight: 400;
      color: #64748b;
      margin-top: 0.12rem;
    }

    .cell-phone {
      white-space: nowrap;
    }

    .type-badge {
      display: inline-block;
      padding: 0.22rem 0.55rem;
      border-radius: 999px;
      background: #eff6ff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.78rem;
      font-weight: 600;
    }

    .status-badge {
      display: inline-block;
      padding: 0.22rem 0.6rem;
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

    .col-actions {
      text-align: right;
      white-space: nowrap;
    }

    .row-actions {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
    }

    .action-btn {
      display: inline-flex;
      align-items: center;
      padding: 0.32rem 0.65rem;
      border-radius: 6px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
      text-decoration: none;
    }

    .action-btn:hover {
      background: #f1f5f9;
    }

    .mobile-cards {
      display: none;
    }

    .pagination-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 0.75rem 1rem;
    }

    .pagination-info {
      font-size: 0.85rem;
      color: #475569;
    }

    .pagination-buttons {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    @media (max-width: 900px) {
      .filters-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .field--grow {
        grid-column: span 2;
      }
    }

    @media (max-width: 767px) {
      .desktop-table-wrap {
        display: none;
      }

      .mobile-cards {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
      }

      .customer-card {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 0.9rem 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.7rem;
        box-shadow: 0 1px 2px rgba(10, 42, 102, 0.04);
      }

      .customer-card__top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.6rem;
      }

      .customer-card__title {
        font-size: 0.98rem;
      }

      .customer-card__meta {
        margin: 0;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.5rem 0.75rem;
      }

      .customer-card__meta dt {
        font-size: 0.72rem;
        text-transform: uppercase;
        color: #64748b;
        font-weight: 600;
      }

      .customer-card__meta dd {
        margin: 0.1rem 0 0;
        font-size: 0.85rem;
        color: #1e293b;
        font-weight: 500;
      }

      .customer-card__actions {
        display: flex;
        gap: 0.5rem;
        padding-top: 0.4rem;
        border-top: 1px solid #f1f5f9;
      }
    }

    @media (max-width: 540px) {
      .filters-grid {
        grid-template-columns: 1fr;
      }

      .field--grow {
        grid-column: span 1;
      }
    }
  `],
})
export class CustomersListComponent implements OnInit, OnDestroy {
  private readonly customersApi = inject(CustomersApiService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly searchInput$ = new Subject<string>();
  private readonly cityInput$ = new Subject<string>();
  private readonly subscriptions = new Subscription();

  protected readonly typeOptions = CUSTOMER_TYPE_OPTIONS;
  protected readonly formatDate = formatCreatedDate;

  protected readonly canManageCustomers = computed<boolean>(() =>
    this.auth.hasPermission('customers.manage'),
  );

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly customers = signal<CustomerItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly currentPage = signal<number>(1);
  protected readonly pageSize = signal<number>(20);
  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly searchTerm = signal<string>('');
  protected readonly selectedType = signal<CustomerType | ''>('');
  protected readonly selectedCity = signal<string>('');
  protected readonly selectedStatus = signal<'' | 'true' | 'false'>('');
  protected readonly ordering = signal<CustomerOrdering>('-created_at');

  protected readonly totalPages = computed<number>(() => {
    const size = Math.max(1, this.pageSize());
    return Math.max(1, Math.ceil(this.totalCount() / size));
  });

  protected readonly hasActiveFilters = computed<boolean>(
    () =>
      Boolean(this.searchTerm().trim()) ||
      Boolean(this.selectedType()) ||
      Boolean(this.selectedCity().trim()) ||
      this.selectedStatus() !== '',
  );

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.subscriptions.add(
      this.searchInput$.pipe(debounceTime(300)).subscribe((value) => {
        this.searchTerm.set(value);
        this.updateQueryParams({ search: value.trim() || null, page: 1 });
      }),
    );

    this.subscriptions.add(
      this.cityInput$.pipe(debounceTime(300)).subscribe((value) => {
        this.selectedCity.set(value);
        this.updateQueryParams({ city: value.trim() || null, page: 1 });
      }),
    );

    this.subscriptions.add(
      this.route.queryParamMap.subscribe((params) => {
        const qDepotRaw = params.get('depot');
        const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
        const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
        this.depotId.set(nextDepotId);

        const rawSearch = (params.get('search') ?? '').trim();
        const rawType = (params.get('customer_type') ?? '').trim() as CustomerType;
        const rawCity = (params.get('city') ?? '').trim();
        const rawStatus = (params.get('is_active') ?? '').trim();
        const rawOrdering = (params.get('ordering') ?? '').trim() as CustomerOrdering;
        const parsedPage = Number.parseInt(params.get('page') ?? '1', 10);
        const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

        this.searchTerm.set(rawSearch);
        this.selectedType.set(ALLOWED_TYPES.has(rawType) ? rawType : '');
        this.selectedCity.set(rawCity);
        this.selectedStatus.set(
          rawStatus === 'true' || rawStatus === 'false' ? rawStatus : '',
        );
        this.ordering.set(
          ALLOWED_ORDERINGS.has(rawOrdering) ? rawOrdering : '-created_at',
        );
        this.currentPage.set(page);

        if (this.needsDepot()) {
          this.customers.set([]);
          this.totalCount.set(0);
          this.loading.set(false);
          this.errorMsg.set(null);
          return;
        }

        this.fetchCustomers();
      }),
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    this.updateQueryParams({ depot: valid, page: 1 });
  }

  protected onSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.searchInput$.next(target.value);
  }

  protected onTypeChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const value = (target.value || '') as CustomerType | '';
    this.selectedType.set(value);
    this.updateQueryParams({ customer_type: value || null, page: 1 });
  }

  protected onCityInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.cityInput$.next(target.value);
  }

  protected onStatusChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const value = (target.value || '') as '' | 'true' | 'false';
    this.selectedStatus.set(value);
    this.updateQueryParams({ is_active: value || null, page: 1 });
  }

  protected onOrderingChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const value = (target.value || '-created_at') as CustomerOrdering;
    const valid = ALLOWED_ORDERINGS.has(value) ? value : '-created_at';
    this.ordering.set(valid);
    this.updateQueryParams({
      ordering: valid === '-created_at' ? null : valid,
      page: 1,
    });
  }

  protected resetFilters(): void {
    this.searchTerm.set('');
    this.selectedType.set('');
    this.selectedCity.set('');
    this.selectedStatus.set('');
    this.ordering.set('-created_at');
    this.updateQueryParams({
      search: null,
      customer_type: null,
      city: null,
      is_active: null,
      ordering: null,
      page: 1,
    });
  }

  protected goToPage(page: number): void {
    const clamped = Math.max(1, Math.min(page, this.totalPages()));
    if (clamped === this.currentPage()) return;
    this.updateQueryParams({ page: clamped > 1 ? clamped : null });
  }

  protected reloadCurrent(): void {
    this.fetchCustomers();
  }

  private updateQueryParams(changes: Record<string, string | number | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: changes,
      queryParamsHandling: 'merge',
    });
  }

  private fetchCustomers(): void {
    if (this.needsDepot()) return;

    const query: CustomerListParams = {
      search: this.searchTerm(),
      customer_type: this.selectedType(),
      city: this.selectedCity(),
      is_active: this.selectedStatus(),
      ordering: this.ordering(),
      page: this.currentPage(),
      page_size: this.pageSize(),
    };

    this.loading.set(true);
    this.errorMsg.set(null);

    this.customersApi.list(query, this.depotId()).subscribe({
      next: (res) => {
        this.customers.set(res.results ?? []);
        this.totalCount.set(typeof res.count === 'number' ? res.count : 0);
        this.currentPage.set(typeof res.page === 'number' && res.page > 0 ? res.page : 1);
        if (typeof res.page_size === 'number' && res.page_size > 0) {
          this.pageSize.set(res.page_size);
        }
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.errorMsg.set(
          isDepotMissing(err)
            ? 'Veuillez sélectionner un dépôt pour afficher les données.'
            : err?.message || 'Erreur lors du chargement des clients.',
        );
        this.loading.set(false);
      },
    });
  }
}