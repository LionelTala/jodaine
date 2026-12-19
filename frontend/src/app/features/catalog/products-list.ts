import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  BrandItem,
  CatalogService,
  CategoryItem,
  PackagingType,
  ProductListItem,
  ProductListQuery,
  SubcategoryItem,
  isDepotMissing,
} from '../../core/catalog/catalog.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';

type StatusFilterValue = '' | 'true' | 'false';

interface ProductsFilters {
  search: string;
  category: string;
  subcategory: string;
  brand: string;
  status: StatusFilterValue;
  ordering: string;
}

const INITIAL_FILTERS: ProductsFilters = {
  search: '',
  category: '',
  subcategory: '',
  brand: '',
  status: '',
  ordering: '',
};

@Component({
  selector: 'app-catalog-products-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent, ModalComponent],
  template: `
    <div class="products-page">
      <app-page-header
        title="Catalogue des produits"
        subtitle="Gérez les produits et leurs tarifs de vente."
      >
        @if (canManage()) {
          <a
            actions
            routerLink="/catalogue/produits/nouveau"
            class="btn-accent"
          >
            <svg
              class="btn-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 5V19" />
              <path d="M5 12H19" />
            </svg>
            <span>Ajouter un produit</span>
          </a>
        }
      </app-page-header>

      <section class="toolbar" aria-label="Recherche et filtres des produits">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="product-depot" class="field-label">Dépôt</label>
            <select
              id="product-depot"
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

        <div class="search-field">
          <label for="product-search" class="field-label">Recherche</label>
          <input
            id="product-search"
            type="search"
            class="field-input"
            placeholder="Nom du produit, référence ou marque…"
            [value]="filters().search"
            (input)="onSearchInput($event)"
          />
        </div>

        <div class="filter-field">
          <label for="product-category" class="field-label">Catégorie</label>
          <select
            id="product-category"
            class="field-select"
            [value]="filters().category"
            (change)="onCategoryChange($event)"
          >
            <option value="">Toutes</option>
            @for (cat of categories(); track cat.id) {
              <option [value]="cat.id">{{ cat.name }}</option>
            }
          </select>
        </div>

        <div class="filter-field">
          <label for="product-subcategory" class="field-label">Sous-catégorie</label>
          <select
            id="product-subcategory"
            class="field-select"
            [value]="filters().subcategory"
            (change)="onSubcategoryChange($event)"
          >
            <option value="">Toutes</option>
            @for (sub of subcategories(); track sub.id) {
              <option [value]="sub.id">{{ sub.name }}</option>
            }
          </select>
        </div>

        <div class="filter-field">
          <label for="product-brand" class="field-label">Marque</label>
          <select
            id="product-brand"
            class="field-select"
            [value]="filters().brand"
            (change)="onBrandChange($event)"
          >
            <option value="">Toutes</option>
            @for (brand of brands(); track brand.id) {
              <option [value]="brand.id">{{ brand.name }}</option>
            }
          </select>
        </div>

        <div class="filter-field">
          <label for="product-status" class="field-label">Statut</label>
          <select
            id="product-status"
            class="field-select"
            [value]="filters().status"
            (change)="onStatusChange($event)"
          >
            <option value="">Tous</option>
            <option value="true">Actifs</option>
            <option value="false">Inactifs</option>
          </select>
        </div>

        <div class="filter-field">
          <label for="product-ordering" class="field-label">Tri</label>
          <select
            id="product-ordering"
            class="field-select"
            [value]="filters().ordering"
            (change)="onOrderingChange($event)"
          >
            <option value="">Par défaut</option>
            <option value="name">Nom (A-Z)</option>
            <option value="-name">Nom (Z-A)</option>
            <option value="reference">Référence (croissante)</option>
            <option value="-reference">Référence (décroissante)</option>
            <option value="sale_price_pack">Prix principal (croissant)</option>
            <option value="-sale_price_pack">Prix principal (décroissant)</option>
          </select>
        </div>
      </section>

      @if (needsDepot()) {
        <div class="state-card" role="status">
          <p class="state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="muted-text">Utilisez le filtre « Dépôt » ci-dessus.</p>
        </div>
      } @else if (loading()) {
        <div class="state-card" role="status" aria-live="polite">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-title">Chargement des produits…</p>
        </div>
      } @else if (loadError(); as errMsg) {
        <div class="state-card state-card--error" role="alert">{{ errMsg }}</div>
      } @else if (products().length === 0) {
        <div class="state-card">Aucun produit trouvé.</div>
      } @else {
        <div class="table-card desktop-only">
          <table class="data-table">
            <thead>
              <tr>
                <th>Référence</th>
                <th>Produit</th>
                <th>Marque</th>
                <th>Catégorie</th>
                <th>Conditionnement principal</th>
                <th>Nombre de bouteilles</th>
                @if (canManage()) {
                  <th>Prix d'achat</th>
                }
                <th>Prix de vente principal</th>
                <th>Prix demi-casier</th>
                <th>Prix bouteille</th>
                <th>Statut</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (product of products(); track product.id) {
                <tr>
                  <td>
                    <span class="ref-pill">{{ product.reference }}</span>
                  </td>
                  <td>
                    <a
                      [routerLink]="['/catalogue/produits', product.id]"
                      class="product-link"
                    >
                      {{ product.name }}
                    </a>
                  </td>
                  <td>{{ resolveBrandName(product) }}</td>
                  <td>{{ resolveCategoryName(product) }}</td>
                  <td>{{ resolvePackagingLabel(product) }}</td>
                  <td>{{ product.units_per_pack }}</td>
                  @if (canManage()) {
                    <td>{{ formatPrice(product.purchase_price_pack) }}</td>
                  }
                  <td class="price-strong">{{ formatPrice(product.sale_price_pack) }}</td>
                  <td>
                    @if (isCrate(product.packaging_type)) {
                      {{ formatPrice(product.sale_price_half_pack) }}
                    } @else {
                      <span class="muted-dash">—</span>
                    }
                  </td>
                  <td>{{ formatPrice(product.sale_price_unit) }}</td>
                  <td>
                    <span
                      class="status-badge"
                      [class.status-badge--active]="product.is_active"
                      [class.status-badge--inactive]="!product.is_active"
                    >
                      {{ product.is_active ? 'Actif' : 'Inactif' }}
                    </span>
                  </td>
                  <td>
                    <div class="row-actions">
                      <a
                        [routerLink]="['/catalogue/produits', product.id]"
                        class="btn-secondary btn-sm"
                      >
                        Fiche
                      </a>
                      @if (canManage()) {
                        <a
                          [routerLink]="['/catalogue/produits', product.id, 'modifier']"
                          class="btn-secondary btn-sm"
                        >
                          Modifier
                        </a>
                        @if (product.is_active) {
                          <button
                            type="button"
                            class="btn-danger-outline btn-sm"
                            [disabled]="togglingId() === product.id"
                            (click)="requestDeactivate(product)"
                          >
                            Désactiver
                          </button>
                        } @else {
                          <button
                            type="button"
                            class="btn-success-outline btn-sm"
                            [disabled]="togglingId() === product.id"
                            (click)="activateProduct(product)"
                          >
                            Activer
                          </button>
                        }
                      }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="mobile-cards mobile-only">
          @for (product of products(); track product.id) {
            <article class="product-card">
              <div class="product-card__top">
                <div>
                  <span class="ref-pill">{{ product.reference }}</span>
                  <h2 class="product-card__title">
                    <a
                      [routerLink]="['/catalogue/produits', product.id]"
                      class="product-link"
                    >
                      {{ product.name }}
                    </a>
                  </h2>
                </div>
                <span
                  class="status-badge"
                  [class.status-badge--active]="product.is_active"
                  [class.status-badge--inactive]="!product.is_active"
                >
                  {{ product.is_active ? 'Actif' : 'Inactif' }}
                </span>
              </div>

              <dl class="product-card__grid">
                <div>
                  <dt>Marque</dt>
                  <dd>{{ resolveBrandName(product) }}</dd>
                </div>
                <div>
                  <dt>Catégorie</dt>
                  <dd>{{ resolveCategoryName(product) }}</dd>
                </div>
                <div>
                  <dt>Conditionnement</dt>
                  <dd>{{ resolvePackagingLabel(product) }} ({{ product.units_per_pack }})</dd>
                </div>
                @if (canManage()) {
                  <div>
                    <dt>Prix d'achat</dt>
                    <dd>{{ formatPrice(product.purchase_price_pack) }}</dd>
                  </div>
                }
                <div>
                  <dt>Vente principale</dt>
                  <dd class="price-strong">{{ formatPrice(product.sale_price_pack) }}</dd>
                </div>
                @if (isCrate(product.packaging_type)) {
                  <div>
                    <dt>Demi-casier</dt>
                    <dd>{{ formatPrice(product.sale_price_half_pack) }}</dd>
                  </div>
                }
                <div>
                  <dt>Bouteille</dt>
                  <dd>{{ formatPrice(product.sale_price_unit) }}</dd>
                </div>
              </dl>

              <div class="row-actions">
                <a
                  [routerLink]="['/catalogue/produits', product.id]"
                  class="btn-secondary btn-sm"
                >
                  Fiche
                </a>
                @if (canManage()) {
                  <a
                    [routerLink]="['/catalogue/produits', product.id, 'modifier']"
                    class="btn-secondary btn-sm"
                  >
                    Modifier
                  </a>
                  @if (product.is_active) {
                    <button
                      type="button"
                      class="btn-danger-outline btn-sm"
                      [disabled]="togglingId() === product.id"
                      (click)="requestDeactivate(product)"
                    >
                      Désactiver
                    </button>
                  } @else {
                    <button
                      type="button"
                      class="btn-success-outline btn-sm"
                      [disabled]="togglingId() === product.id"
                      (click)="activateProduct(product)"
                    >
                      Activer
                    </button>
                  }
                }
              </div>
            </article>
          }
        </div>

        <nav class="pagination-bar" aria-label="Pagination des produits">
          <span class="pagination-info">
            Page {{ page() }} sur {{ totalPages() }} · {{ totalCount() }} produit(s)
          </span>
          <div class="pagination-btns">
            <button
              type="button"
              class="btn-secondary btn-sm"
              [disabled]="page() <= 1 || loading()"
              (click)="goToPage(page() - 1)"
            >
              Précédent
            </button>
            <button
              type="button"
              class="btn-secondary btn-sm"
              [disabled]="page() >= totalPages() || loading()"
              (click)="goToPage(page() + 1)"
            >
              Suivant
            </button>
          </div>
        </nav>
      }

      <app-modal
        [open]="pendingDeactivate() !== null"
        title="Désactiver ce produit ?"
        (closed)="cancelDeactivate()"
      >
        <p class="confirm-text">
          Désactiver ce produit ? Il ne sera plus proposé pour de nouvelles opérations, mais son
          historique reste conservé.
        </p>

        <div footer class="modal-actions">
          <button
            type="button"
            class="btn-secondary"
            [disabled]="togglingId() !== null"
            (click)="cancelDeactivate()"
          >
            Annuler
          </button>
          <button
            type="button"
            class="btn-accent"
            [disabled]="togglingId() !== null"
            (click)="confirmDeactivate()"
          >
            {{ togglingId() !== null ? 'Désactivation…' : 'Désactiver' }}
          </button>
        </div>
      </app-modal>
    </div>
  `,
  styles: [`
    .products-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .toolbar {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 0.85rem 1rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1rem 1.2rem;
      box-shadow: 0 6px 20px -12px rgba(10, 42, 102, 0.08);
    }

    .search-field {
      grid-column: span 2;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.52rem 0.7rem;
      border-radius: 8px;
      background: var(--jd-bg);
      border: 1px solid var(--jd-border);
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy);
      white-space: nowrap;
      box-sizing: border-box;
      width: 100%;
    }

    .field-label {
      display: block;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--jd-text);
      margin-bottom: 0.35rem;
    }

    .field-input,
    .field-select {
      width: 100%;
      box-sizing: border-box;
      border: 1px solid var(--jd-border);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text);
      font-family: inherit;
      font-size: 0.88rem;
      padding: 0.52rem 0.7rem;
    }

    .field-input:focus,
    .field-select:focus {
      outline: none;
      border-color: var(--jd-blue);
      box-shadow: 0 0 0 3px rgba(11, 74, 148, 0.14);
    }

    .state-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 2rem 1.5rem;
      text-align: center;
      color: var(--jd-muted);
      box-shadow: 0 6px 20px -12px rgba(10, 42, 102, 0.08);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
    }

    .state-title {
      margin: 0;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy);
    }

    .muted-text {
      margin: 0;
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .state-card--error {
      color: #b91c1c;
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

    .table-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      overflow-x: auto;
      box-shadow: 0 8px 24px -12px rgba(10, 42, 102, 0.1);
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    .data-table th {
      background: #f8fafd;
      color: var(--jd-muted);
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 0.75rem 0.8rem;
      border-bottom: 1px solid var(--jd-border);
      white-space: nowrap;
    }

    .data-table td {
      padding: 0.75rem 0.8rem;
      border-bottom: 1px solid var(--jd-border);
      font-size: 0.86rem;
      color: var(--jd-text);
      vertical-align: middle;
    }

    .data-table tbody tr:last-child td {
      border-bottom: 0;
    }

    .ref-pill {
      display: inline-block;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.78rem;
      font-weight: 700;
      padding: 0.18rem 0.5rem;
      border-radius: 6px;
      background: rgba(11, 74, 148, 0.1);
      color: var(--jd-blue);
      white-space: nowrap;
    }

    .product-link {
      color: var(--jd-navy);
      font-weight: 700;
      text-decoration: none;
    }

    .product-link:hover {
      text-decoration: underline;
      color: var(--jd-blue);
    }

    .price-strong {
      font-weight: 700;
      color: var(--jd-navy);
      white-space: nowrap;
    }

    .muted-dash {
      color: var(--jd-muted);
    }

    .status-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .status-badge--active {
      background: #dcfce7;
      color: #166534;
    }

    .status-badge--inactive {
      background: #e2e8f0;
      color: #475569;
    }

    .row-actions {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      flex-wrap: wrap;
    }

    .btn-icon {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
    }

    .btn-accent,
    .btn-secondary,
    .btn-danger-outline,
    .btn-success-outline {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      border-radius: 8px;
      font-family: inherit;
      font-weight: 600;
      font-size: 0.875rem;
      padding: 0.55rem 1rem;
      cursor: pointer;
      border: 1px solid transparent;
      text-decoration: none;
      transition: background-color 150ms ease, border-color 150ms ease;
    }

    .btn-sm {
      padding: 0.34rem 0.65rem;
      font-size: 0.8rem;
    }

    .btn-accent {
      background: var(--jd-orange);
      color: #ffffff;
      font-weight: 700;
    }

    .btn-accent:hover:not(:disabled) {
      filter: brightness(0.95);
    }

    .btn-secondary {
      background: #ffffff;
      color: var(--jd-text);
      border-color: var(--jd-border);
    }

    .btn-secondary:hover:not(:disabled) {
      background: var(--jd-bg);
    }

    .btn-danger-outline {
      background: #ffffff;
      color: #b91c1c;
      border-color: #fecaca;
    }

    .btn-danger-outline:hover:not(:disabled) {
      background: #fef2f2;
    }

    .btn-success-outline {
      background: #ffffff;
      color: #166534;
      border-color: #bbf7d0;
    }

    .btn-success-outline:hover:not(:disabled) {
      background: #f0fdf4;
    }

    .btn-accent:focus-visible,
    .btn-secondary:focus-visible,
    .btn-danger-outline:focus-visible,
    .btn-success-outline:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 2px;
    }

    .btn-accent:disabled,
    .btn-secondary:disabled,
    .btn-danger-outline:disabled,
    .btn-success-outline:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .mobile-cards {
      display: flex;
      flex-direction: column;
      gap: 0.8rem;
    }

    .product-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1rem;
      box-shadow: 0 6px 18px -12px rgba(10, 42, 102, 0.1);
    }

    .product-card__top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.65rem;
    }

    .product-card__title {
      margin: 0.3rem 0 0;
      font-size: 1rem;
      font-weight: 700;
    }

    .product-card__grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.45rem 0.75rem;
      margin: 0 0 0.85rem;
      font-size: 0.83rem;
    }

    .product-card__grid dt {
      color: var(--jd-muted);
      font-size: 0.75rem;
    }

    .product-card__grid dd {
      margin: 0;
      font-weight: 600;
      color: var(--jd-text);
    }

    .desktop-only {
      display: block;
    }

    .mobile-only {
      display: none;
    }

    @media (max-width: 1199px) {
      .toolbar {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .search-field {
        grid-column: span 3;
      }
    }

    @media (max-width: 767px) {
      .desktop-only {
        display: none;
      }

      .mobile-only {
        display: flex;
      }

      .toolbar {
        grid-template-columns: minmax(0, 1fr);
      }

      .search-field {
        grid-column: span 1;
      }
    }

    .pagination-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .pagination-info {
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .pagination-btns {
      display: flex;
      gap: 0.5rem;
    }

    .confirm-text {
      margin: 0;
      color: var(--jd-text);
    }

    .modal-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.65rem;
      flex-wrap: wrap;
    }
  `],
})
export class ProductsListComponent implements OnInit, OnDestroy {
  private readonly catalogApi = inject(CatalogService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();
  private readonly searchInput$ = new Subject<string>();

  protected readonly canManage = computed(() => this.auth.hasPermission('products.manage'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly products = signal<ProductListItem[]>([]);
  protected readonly categories = signal<CategoryItem[]>([]);
  protected readonly subcategories = signal<SubcategoryItem[]>([]);
  protected readonly brands = signal<BrandItem[]>([]);

  protected readonly loading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly totalCount = signal<number>(0);
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);

  protected readonly filters = signal<ProductsFilters>(INITIAL_FILTERS);

  protected readonly pendingDeactivate = signal<ProductListItem | null>(null);
  protected readonly togglingId = signal<number | string | null>(null);

  private lastLoadedDepotId: number | null | undefined = undefined;

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.searchInput$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe((term) => {
        this.filters.update(f => ({ ...f, search: term }));
        this.page.set(1);
        this.syncQuery({ page: 1 });
      });

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;

      const depotChanged = this.lastLoadedDepotId !== nextDepotId;
      this.depotId.set(nextDepotId);

      const qSearch = params.get('search') ?? '';
      const qCat = params.get('category') ?? '';
      const qSub = params.get('subcategory') ?? '';
      const qBrand = params.get('brand') ?? '';
      const rawActive = params.get('is_active') ?? '';
      const qActive: StatusFilterValue =
        rawActive === 'true' || rawActive === 'false' ? rawActive : '';
      const qOrder = params.get('ordering') ?? '';
      const parsedPage = Number.parseInt(params.get('page') ?? '1', 10);
      const qPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

      this.filters.set({
        search: qSearch,
        category: qCat,
        subcategory: qSub,
        brand: qBrand,
        status: qActive,
        ordering: qOrder,
      });
      this.page.set(qPage);

      if (this.needsDepot()) {
        this.products.set([]);
        this.categories.set([]);
        this.brands.set([]);
        this.subcategories.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.loadError.set(null);
        this.lastLoadedDepotId = nextDepotId;
        return;
      }

      if (depotChanged) {
        this.loadFilterOptions();
      }
      this.loadSubcategoriesForFilter(qCat);

      this.loadProducts({
        search: qSearch,
        category: qCat,
        subcategory: qSub,
        brand: qBrand,
        is_active: qActive,
        ordering: qOrder,
        page: qPage,
        page_size: this.pageSize(),
      });

      this.lastLoadedDepotId = nextDepotId;
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected totalPages(): number {
    return Math.max(1, Math.ceil(this.totalCount() / this.pageSize()));
  }

  protected isCrate(packagingType: PackagingType): boolean {
    return packagingType === 'CRATE';
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    this.syncQuery({ page: 1, depot: valid });
  }

  protected onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchInput$.next(input.value);
  }

  protected onCategoryChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const nextCat = select.value;
    this.filters.update(f => ({ ...f, category: nextCat, subcategory: '' }));
    this.page.set(1);
    this.loadSubcategoriesForFilter(nextCat);
    this.syncQuery({ page: 1 });
  }

  protected onSubcategoryChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.filters.update(f => ({ ...f, subcategory: select.value }));
    this.page.set(1);
    this.syncQuery({ page: 1 });
  }

  protected onBrandChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.filters.update(f => ({ ...f, brand: select.value }));
    this.page.set(1);
    this.syncQuery({ page: 1 });
  }

  protected onStatusChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.filters.update(f => ({ ...f, status: select.value as StatusFilterValue }));
    this.page.set(1);
    this.syncQuery({ page: 1 });
  }

  protected onOrderingChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.filters.update(f => ({ ...f, ordering: select.value }));
    this.page.set(1);
    this.syncQuery({ page: 1 });
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.page.set(nextPage);
    this.syncQuery({ page: nextPage });
  }

  protected resolveBrandName(product: ProductListItem): string {
    if (product.brand_name) return product.brand_name;
    if (typeof product.brand === 'object' && product.brand !== null && 'name' in product.brand) {
      return product.brand.name;
    }
    const found = this.brands().find((b) => String(b.id) === String(product.brand));
    return found ? found.name : String(product.brand ?? '—');
  }

  protected resolveCategoryName(product: ProductListItem): string {
    if (product.category_name) return product.category_name;
    if (
      typeof product.category === 'object' &&
      product.category !== null &&
      'name' in product.category
    ) {
      return product.category.name;
    }
    const found = this.categories().find((c) => String(c.id) === String(product.category));
    return found ? found.name : String(product.category ?? '—');
  }

  protected resolvePackagingLabel(product: ProductListItem): string {
    if (product.pack_label) return product.pack_label;
    return product.packaging_type === 'CRATE' ? 'Casier' : 'Carton';
  }

  protected formatPrice(value: number | string | null | undefined): string {
    if (value === null || value === undefined || value === '') return '—';
    const num = typeof value === 'number' ? value : Number(value);
    if (Number.isNaN(num)) return String(value);
    return `${new Intl.NumberFormat('fr-FR').format(num)} FCFA`;
  }

  protected requestDeactivate(product: ProductListItem): void {
    if (!this.canManage()) return;
    this.pendingDeactivate.set(product);
  }

  protected cancelDeactivate(): void {
    if (this.togglingId() !== null) return;
    this.pendingDeactivate.set(null);
  }

  protected confirmDeactivate(): void {
    const target = this.pendingDeactivate();
    if (!target || !this.canManage() || this.togglingId() !== null) return;

    this.togglingId.set(target.id);
    this.catalogApi.updateProduct(target.id, { is_active: false }, this.depotId()).subscribe({
      next: () => {
        this.togglingId.set(null);
        this.pendingDeactivate.set(null);
        this.toast.success('Produit désactivé.');
        this.reloadCurrent();
      },
      error: () => {
        this.togglingId.set(null);
        this.pendingDeactivate.set(null);
      },
    });
  }

  protected activateProduct(product: ProductListItem): void {
    if (!this.canManage() || this.togglingId() !== null) return;

    this.togglingId.set(product.id);
    this.catalogApi.updateProduct(product.id, { is_active: true }, this.depotId()).subscribe({
      next: () => {
        this.togglingId.set(null);
        this.toast.success('Produit activé.');
        this.reloadCurrent();
      },
      error: () => {
        this.togglingId.set(null);
      },
    });
  }

  private loadFilterOptions(): void {
    const depot = this.depotId();
    this.catalogApi.listCategories({}, depot).subscribe({
      next: (cats) => this.categories.set(Array.isArray(cats) ? cats : []),
      error: () => this.categories.set([]),
    });

    this.catalogApi.listBrands({ page: 1, page_size: 100 }, depot).subscribe({
      next: (res) => this.brands.set(res.results ?? []),
      error: () => this.brands.set([]),
    });
  }

  private loadSubcategoriesForFilter(categoryId: string): void {
    if (!categoryId) {
      this.subcategories.set([]);
      return;
    }
    this.catalogApi.listSubcategories({ category: categoryId }, this.depotId()).subscribe({
      next: (subs) => this.subcategories.set(Array.isArray(subs) ? subs : []),
      error: () => this.subcategories.set([]),
    });
  }

  private syncQuery(overrides: { page?: number; depot?: number | null } = {}): void {
    const f = this.filters();
    const nextPage = overrides.page ?? this.page();
    const depotValue = overrides.depot !== undefined ? overrides.depot : this.depotId();
    const queryParams: Record<string, string | number | null> = {
      search: f.search || null,
      category: f.category || null,
      subcategory: f.subcategory || null,
      brand: f.brand || null,
      is_active: f.status || null,
      ordering: f.ordering || null,
      page: nextPage > 1 ? nextPage : null,
      depot: depotValue !== null ? depotValue : null,
    };

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
    });
  }

  private reloadCurrent(): void {
    if (this.needsDepot()) return;
    const f = this.filters();
    this.loadProducts({
      search: f.search,
      category: f.category,
      subcategory: f.subcategory,
      brand: f.brand,
      is_active: f.status,
      ordering: f.ordering,
      page: this.page(),
      page_size: this.pageSize(),
    });
  }

  private loadProducts(query: ProductListQuery): void {
    if (this.needsDepot()) return;

    this.loading.set(true);
    this.loadError.set(null);

    this.catalogApi.listProducts(query, this.depotId()).subscribe({
      next: (res) => {
        this.products.set(res.results ?? []);
        this.totalCount.set(res.count ?? 0);
        this.page.set(res.page || query.page || 1);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.products.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.loadError.set(
          isDepotMissing(err)
            ? 'Veuillez sélectionner un dépôt pour afficher les données.'
            : err.message || 'Impossible de charger les produits.',
        );
      },
    });
  }
}