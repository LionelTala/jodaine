import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, Subscription, debounceTime } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  BrandItem,
  CatalogApiService,
  CategoryItem,
} from '../../core/catalog/catalog.api';
import {
  ProductActiveFilter,
  StockApiService,
  StockLevelItem,
  StockStateFilter,
  isDepotMissing,
} from '../../core/stock/stock.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';
import {
  StockQuantityDisplayComponent,
  StockStateBadgeComponent,
  formatBottlesCount,
  formatThresholdDisplay,
  pluralizePackLabel,
} from './stock-parts';

@Component({
  selector: 'app-stock-products',
  imports: [
    RouterLink,
    PageHeaderComponent,
    ModalComponent,
    StockStateBadgeComponent,
    StockQuantityDisplayComponent,
  ],
  template: `
    <section class="stock-products">
      <app-page-header
        title="Stock par produit"
        subtitle="Consulter le stock de chaque produit et régler les seuils d'alerte."
      >
        <div actions class="header-actions">
          @if (canReceiveStock()) {
            <a
              [routerLink]="['/stock/entrees']"
              [queryParams]="{ depot: depotId() ?? null }"
              class="btn-action-entry"
            >
              Nouvelle entrée
            </a>
          }
          @if (canIssueStock()) {
            <a
              [routerLink]="['/stock/sorties']"
              [queryParams]="{ depot: depotId() ?? null }"
              class="btn-action-exit"
            >
              Nouvelle sortie
            </a>
          }
        </div>
      </app-page-header>

      <div class="filters-card">
        <div class="filters-grid">
          @if (showDepotSelector()) {
            <div class="field">
              <label class="label" for="stock-depot">Dépôt</label>
              <select
                id="stock-depot"
                class="input"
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
            <div class="field">
              <label class="label">Dépôt</label>
              <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
            </div>
          }

          <div class="field">
            <label class="label" for="stock-search">Recherche</label>
            <input
              id="stock-search"
              type="search"
              class="input"
              placeholder="Nom, référence, marque..."
              [value]="searchInput()"
              (input)="onSearchInput($event)"
            />
          </div>

          <div class="field">
            <label class="label" for="stock-category">Catégorie</label>
            <select
              id="stock-category"
              class="input"
              [value]="categoryFilter()"
              (change)="onCategoryChange($event)"
            >
              <option value="">Toutes les catégories</option>
              @for (c of categories(); track c.id) {
                <option [value]="c.id">{{ c.name }}</option>
              }
            </select>
          </div>

          <div class="field">
            <label class="label" for="stock-brand">Marque</label>
            <select
              id="stock-brand"
              class="input"
              [value]="brandFilter()"
              (change)="onBrandChange($event)"
            >
              <option value="">Toutes les marques</option>
              @for (b of brands(); track b.id) {
                <option [value]="b.id">{{ b.name }}</option>
              }
            </select>
          </div>

          <div class="field">
            <label class="label" for="stock-state">État</label>
            <select
              id="stock-state"
              class="input"
              [value]="stateFilter()"
              (change)="onStateChange($event)"
            >
              <option value="">Tous</option>
              <option value="NORMAL">Normal</option>
              <option value="LOW">Faible</option>
              <option value="CRITICAL">Critique</option>
              <option value="RUPTURE">Rupture</option>
              <option value="NOT_CONFIGURED">Non configuré</option>
            </select>
          </div>

          <div class="field">
            <label class="label" for="stock-active">Statut du produit</label>
            <select
              id="stock-active"
              class="input"
              [value]="activeFilter()"
              (change)="onActiveChange($event)"
            >
              <option value="true">Actifs</option>
              <option value="all">Tous</option>
              <option value="false">Inactifs</option>
            </select>
          </div>
        </div>
      </div>

      @if (needsDepot()) {
        <div class="list-card" role="status">
          <p class="state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="muted-text">Utilisez le sélecteur « Dépôt » ci-dessus.</p>
        </div>
      } @else if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      } @else if (loading()) {
        <div class="list-card">
          <p class="muted-text">Chargement du stock...</p>
        </div>
      } @else if (items().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucun produit trouvé pour ces critères.</p>
        </div>
      } @else {
        <div class="list-card desktop-only">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Produit</th>
                  <th>Stock</th>
                  <th>Seuil</th>
                  <th>État</th>
                  @if (canSetThreshold()) {
                    <th>Actions</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of items(); track row.product.id) {
                  <tr>
                    <td>
                      <div class="prod-name">{{ row.product.name }}</div>
                      <div class="prod-meta">{{ productMeta(row) }}</div>
                    </td>
                    <td>
                      <app-stock-quantity-display [item]="row" />
                    </td>
                    <td>{{ formatThreshold(row) }}</td>
                    <td>
                      <app-stock-state-badge [state]="row.state" [label]="row.state_label" />
                    </td>
                    @if (canSetThreshold()) {
                      <td>
                        <button
                          type="button"
                          class="btn-sm"
                          (click)="openThresholdModal(row)"
                        >
                          Seuil
                        </button>
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="cards-list mobile-only">
          @for (row of items(); track row.product.id) {
            <article class="mobile-card">
              <div class="mobile-card-top">
                <div>
                  <div class="prod-name">{{ row.product.name }}</div>
                  <div class="prod-meta">{{ productMeta(row) }}</div>
                </div>
                <app-stock-state-badge [state]="row.state" [label]="row.state_label" />
              </div>
              <div class="mobile-card-row">
                <span class="meta-label">Stock :</span>
                <app-stock-quantity-display [item]="row" />
              </div>
              <div class="mobile-card-row">
                <span class="meta-label">Seuil :</span>
                <span>{{ formatThreshold(row) }}</span>
              </div>
              @if (canSetThreshold()) {
                <div class="mobile-card-actions">
                  <button
                    type="button"
                    class="btn-sm"
                    (click)="openThresholdModal(row)"
                  >
                    Seuil
                  </button>
                </div>
              }
            </article>
          }
        </div>

        <div class="pagination-bar">
          <span class="pagination-info">
            Page {{ page() }} sur {{ totalPages() }} ({{ totalCount() }} éléments)
          </span>
          <div class="pagination-btns">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="page() <= 1"
              (click)="goToPage(page() - 1)"
            >
              Précédent
            </button>
            <button
              type="button"
              class="btn-secondary"
              [disabled]="page() >= totalPages()"
              (click)="goToPage(page() + 1)"
            >
              Suivant
            </button>
          </div>
        </div>
      }

      @if (editingRow(); as target) {
        <app-modal
          title="Seuil d'alerte"
          [open]="true"
          (close)="closeThresholdModal()"
        >
          <form class="modal-form" (submit)="saveThreshold($event)" novalidate>
            <p class="modal-subtitle">
              <strong>{{ target.product.name }}</strong> · {{ target.product.reference }}
            </p>

            <div class="field">
              <label class="label" for="threshold-input">
                Seuil, en {{ thresholdUnitPlural(target) }}
              </label>
              <input
                id="threshold-input"
                type="text"
                inputmode="numeric"
                class="input"
                placeholder="Vide pour retirer le seuil"
                [value]="thresholdInput()"
                (input)="onThresholdInput($event)"
              />
              <p class="hint-text">
                L'alerte se déclenche lorsque le stock, bouteilles restantes comprises, atteint ou passe sous ce seuil.
              </p>
              @if (convertedBottlesText(target); as conv) {
                <p class="hint-text">= {{ conv }}</p>
              }
              @if (thresholdError()) {
                <p class="field-error" role="alert">{{ thresholdError() }}</p>
              }
            </div>

            <div class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                [disabled]="savingThreshold()"
                (click)="closeThresholdModal()"
              >
                Annuler
              </button>
              <button
                type="submit"
                class="btn-primary"
                [disabled]="savingThreshold()"
              >
                {{ savingThreshold() ? 'Enregistrement...' : 'Enregistrer' }}
              </button>
            </div>
          </form>
        </app-modal>
      }
    </section>
  `,
  styles: [`
    .stock-products {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .filters-card, .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.15rem 1.35rem;
    }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 0.85rem;
    }

    @media (max-width: 1200px) {
      .filters-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }

    @media (max-width: 640px) {
      .filters-grid {
        grid-template-columns: 1fr;
      }
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .label {
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-text, #1f2a44);
    }

    .input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.55rem 0.7rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-size: 0.88rem;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.55rem 0.7rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
      box-sizing: border-box;
      width: 100%;
    }

    .state-title {
      margin: 0 0 0.35rem;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .table-wrap {
      overflow-x: auto;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
    }

    .data-table th, .data-table td {
      padding: 0.75rem 0.65rem;
      text-align: left;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      vertical-align: middle;
    }

    .data-table th {
      font-size: 0.78rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .prod-name {
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
    }

    .prod-meta {
      font-size: 0.8rem;
      color: var(--jd-muted, #5b6b82);
    }

    .hint-text, .muted-text, .empty-text {
      margin: 0;
      font-size: 0.85rem;
      color: var(--jd-muted, #5b6b82);
    }

    .field-error {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 500;
      color: #b91c1c;
    }

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
    }

    .pagination-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .pagination-info {
      font-size: 0.85rem;
      color: var(--jd-muted, #5b6b82);
    }

    .pagination-btns {
      display: flex;
      gap: 0.5rem;
    }

    .btn-sm {
      padding: 0.35rem 0.7rem;
      border-radius: 7px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-primary {
      padding: 0.55rem 1.1rem;
      border: none;
      border-radius: 8px;
      background: var(--jd-orange, #f7941d);
      color: #ffffff;
      font-weight: 600;
      cursor: pointer;
    }

    .header-actions {
      display: inline-flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .btn-action-entry, .btn-action-exit {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.35rem;
      padding: 0.52rem 0.95rem;
      border-radius: 8px;
      font-size: 0.85rem;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-action-entry {
      background: #16a34a;
      color: #ffffff;
      border: 1px solid #15803d;
    }

    .btn-action-exit {
      background: #dc2626;
      color: #ffffff;
      border: 1px solid #b91c1c;
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.52rem 0.95rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.85rem;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }

    .modal-form {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .modal-subtitle {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-muted, #5b6b82);
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.65rem;
    }

    .cards-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .mobile-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 10px;
      padding: 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .mobile-card-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 0.5rem;
    }

    .mobile-card-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.85rem;
    }

    .mobile-card-actions {
      display: flex;
      justify-content: flex-end;
    }

    .meta-label {
      color: var(--jd-muted, #5b6b82);
    }

    .mobile-only { display: none; }

    @media (max-width: 767px) {
      .desktop-only { display: none; }
      .mobile-only { display: flex; }
    }

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
  `],
})
export class StockProductsComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  private readonly stockApi = inject(StockApiService);
  private readonly catalogApi = inject(CatalogApiService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);

  private readonly destroy$ = new Subject<void>();

  protected readonly canSetThreshold = computed(() => this.auth.hasPermission('stock.thresholds'));
  protected readonly canReceiveStock = computed(() => this.auth.hasPermission('stock.receive'));
  protected readonly canIssueStock = computed(() => this.auth.hasPermission('stock.issue'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly categories = signal<CategoryItem[]>([]);
  protected readonly brands = signal<BrandItem[]>([]);

  protected readonly searchInput = signal<string>('');
  protected readonly categoryFilter = signal<string>('');
  protected readonly brandFilter = signal<string>('');
  protected readonly stateFilter = signal<StockStateFilter>('');
  protected readonly activeFilter = signal<ProductActiveFilter>('true');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);

  protected readonly items = signal<StockLevelItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly editingRow = signal<StockLevelItem | null>(null);
  protected readonly thresholdInput = signal<string>('');
  protected readonly thresholdError = signal<string | null>(null);
  protected readonly savingThreshold = signal<boolean>(false);

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

  private readonly searchTrigger$ = new Subject<string>();
  private searchSub?: Subscription;
  private querySub?: Subscription;

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.searchSub = this.searchTrigger$.pipe(debounceTime(300)).subscribe((term) => {
      this.page.set(1);
      this.syncUrl({ search: term, page: 1 });
    });

    this.querySub = this.route.queryParamMap.subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);

      const search = params.get('search') ?? '';
      const category = params.get('category') ?? '';
      const brand = params.get('brand') ?? '';
      const rawState = (params.get('state') ?? '') as StockStateFilter;
      const validStates: StockStateFilter[] = [
        '', 'NORMAL', 'LOW', 'CRITICAL', 'RUPTURE', 'NOT_CONFIGURED',
      ];
      const state = validStates.includes(rawState) ? rawState : '';
      const rawActive = params.get('is_active');
      const active: ProductActiveFilter =
        rawActive === 'all' || rawActive === 'false' || rawActive === 'true'
          ? rawActive
          : 'true';
      const parsedPage = Number(params.get('page') ?? '1');
      const pageNum = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

      this.searchInput.set(search);
      this.categoryFilter.set(category);
      this.brandFilter.set(brand);
      this.stateFilter.set(state);
      this.activeFilter.set(active);
      this.page.set(pageNum);

      if (this.needsDepot()) {
        this.items.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.loadFilterOptions();
      this.fetchLevels();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.searchSub?.unsubscribe();
    this.querySub?.unsubscribe();
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    this.syncUrl({ page: 1 });
    if (valid !== null) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { depot: valid, page: null },
        queryParamsHandling: 'merge',
      });
    } else {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { depot: null, page: null },
        queryParamsHandling: 'merge',
      });
    }
  }

  private loadFilterOptions(): void {
    if (this.needsDepot()) return;
    this.catalogApi.listCategories({ is_active: 'true' }, this.depotId()).subscribe({
      next: (cats) => this.categories.set(cats ?? []),
      error: () => this.categories.set([]),
    });
    this.catalogApi.listBrands({ is_active: 'true', page_size: 100 }, this.depotId()).subscribe({
      next: (res) => this.brands.set(res?.results ?? []),
      error: () => this.brands.set([]),
    });
  }

  protected fetchLevels(): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);

    this.stockApi
      .listLevels(
        {
          search: this.searchInput(),
          category: this.categoryFilter(),
          brand: this.brandFilter(),
          state: this.stateFilter(),
          is_active: this.activeFilter(),
          page: this.page(),
          page_size: this.pageSize(),
        },
        this.depotId(),
      )
      .subscribe({
        next: (res) => {
          this.items.set(res?.results ?? []);
          this.totalCount.set(res?.count ?? 0);
          if (res?.page) this.page.set(res.page);
          this.loading.set(false);
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.loading.set(false);
          this.errorMsg.set(
            isDepotMissing(err as never)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err?.message ?? err?.error?.message ?? 'Impossible de charger le stock des produits.',
          );
        },
      });
  }

  protected onSearchInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.searchInput.set(val);
    this.searchTrigger$.next(val);
  }

  protected onCategoryChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.categoryFilter.set(val);
    this.page.set(1);
    this.syncUrl({ category: val, page: 1 });
  }

  protected onBrandChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.brandFilter.set(val);
    this.page.set(1);
    this.syncUrl({ brand: val, page: 1 });
  }

  protected onStateChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as StockStateFilter;
    this.stateFilter.set(val);
    this.page.set(1);
    this.syncUrl({ state: val, page: 1 });
  }

  protected onActiveChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as ProductActiveFilter;
    this.activeFilter.set(val);
    this.page.set(1);
    this.syncUrl({ is_active: val, page: 1 });
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    this.syncUrl({ page: targetPage });
  }

  protected productMeta(row: StockLevelItem): string {
    const parts = [row.product.reference, row.product.brand_name, row.product.volume_label].filter(Boolean);
    return parts.join(' · ');
  }

  protected formatThreshold(row: StockLevelItem): string {
    return formatThresholdDisplay(row.threshold_packs, row.product.pack_label);
  }

  protected thresholdUnitPlural(row: StockLevelItem): string {
    const base = (row.product.pack_label ?? '').trim() || 'casier';
    const lower = base.toLowerCase();
    if (lower === 'casier') return 'casiers';
    if (lower === 'carton') return 'cartons';
    return pluralizePackLabel(base, 2).toLowerCase();
  }

  protected convertedBottlesText(row: StockLevelItem): string | null {
    const raw = this.thresholdInput().trim();
    if (!raw || !/^\d+$/.test(raw)) return null;
    const packs = Number(raw);
    if (!Number.isSafeInteger(packs) || packs < 1) return null;
    const units = Number(row.product.units_per_pack ?? 0);
    if (!units || units <= 0) return null;
    return formatBottlesCount(packs * units);
  }

  protected openThresholdModal(row: StockLevelItem): void {
    this.editingRow.set(row);
    this.thresholdInput.set(
      row.threshold_packs !== null && row.threshold_packs !== undefined
        ? String(row.threshold_packs)
        : '',
    );
    this.thresholdError.set(null);
  }

  protected closeThresholdModal(): void {
    if (this.savingThreshold()) return;
    this.editingRow.set(null);
    this.thresholdError.set(null);
  }

  protected onThresholdInput(event: Event): void {
    this.thresholdInput.set((event.target as HTMLInputElement).value);
    this.thresholdError.set(null);
  }

  protected saveThreshold(event: Event): void {
    event.preventDefault();
    const target = this.editingRow();
    if (!target || this.savingThreshold()) return;

    const raw = this.thresholdInput().trim();
    let payloadValue: number | null = null;

    if (raw !== '') {
      if (!/^\d+$/.test(raw)) {
        this.thresholdError.set('Le seuil doit être un entier supérieur ou égal à 1.');
        return;
      }
      const num = Number(raw);
      if (!Number.isSafeInteger(num) || num < 1) {
        this.thresholdError.set('Le seuil doit être un entier supérieur ou égal à 1.');
        return;
      }
      payloadValue = num;
    }

    this.savingThreshold.set(true);
    this.thresholdError.set(null);

    this.stockApi.setThreshold(target.product.id, payloadValue, this.depotId()).subscribe({
      next: () => {
        this.savingThreshold.set(false);
        this.editingRow.set(null);
        this.toast.success('Seuil mis à jour.');
        this.fetchLevels();
      },
      error: (err: {
        message?: string;
        errors?: Record<string, string[] | string> | null;
        error?: { message?: string; errors?: Record<string, string[] | string> | null; threshold_packs?: string[] | string };
      }) => {
        this.savingThreshold.set(false);
        const fieldErr = err?.errors?.['threshold_packs'] ?? err?.error?.errors?.['threshold_packs'] ?? err?.error?.['threshold_packs'];
        if (fieldErr) {
          this.thresholdError.set(Array.isArray(fieldErr) ? String(fieldErr[0]) : String(fieldErr));
          return;
        }
        this.thresholdError.set(
          err?.message ?? err?.error?.message ?? 'Impossible de mettre à jour le seuil.',
        );
      },
    });
  }

  private syncUrl(overrides: {
    search?: string;
    category?: string;
    brand?: string;
    state?: StockStateFilter;
    is_active?: ProductActiveFilter;
    page?: number;
  } = {}): void {
    const search = overrides.search !== undefined ? overrides.search : this.searchInput();
    const category = overrides.category !== undefined ? overrides.category : this.categoryFilter();
    const brand = overrides.brand !== undefined ? overrides.brand : this.brandFilter();
    const state = overrides.state !== undefined ? overrides.state : this.stateFilter();
    const active = overrides.is_active !== undefined ? overrides.is_active : this.activeFilter();
    const pageNum = overrides.page !== undefined ? overrides.page : this.page();

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        search: search.trim() ? search.trim() : null,
        category: category || null,
        brand: brand || null,
        state: state || null,
        is_active: active === 'true' ? null : active,
        page: pageNum > 1 ? String(pageNum) : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}