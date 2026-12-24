import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  CatalogService,
  PackagingType,
  PriceVersion,
  ProductDetail,
  isDepotMissing,
} from '../../core/catalog/catalog.api';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';

@Component({
  selector: 'app-catalog-product-detail',
  imports: [RouterLink, PageHeaderComponent, ModalComponent],
  template: `
    <div class="product-detail-page">
      <app-page-header
        [title]="product()?.name || 'Fiche produit'"
        subtitle="Détails du produit, conditionnement et historique des tarifs."
      >
        <div actions class="header-actions">
          @if (!showDepotSelector() && auth.user()?.depot; as empDepot) {
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          } @else if (showDepotSelector() && product()?.depot; as prodDepot) {
            <span class="depot-badge" title="Dépôt du produit">
              {{ prodDepot.code }} — {{ prodDepot.name }}
            </span>
          }

          <a
            [routerLink]="['/catalogue/produits']"
            [queryParams]="{ depot: depotId() ?? product()?.depot_id ?? null }"
            class="btn-secondary"
          >
            Retour à la liste
          </a>

          @if (canManage() && product(); as p) {
            <a
              [routerLink]="['/catalogue/produits', p.id, 'modifier']"
              [queryParams]="{ depot: p.depot_id ?? depotId() ?? null }"
              class="btn-secondary"
            >
              Modifier
            </a>

            @if (p.is_active) {
              <button
                type="button"
                class="btn-danger-outline"
                [disabled]="toggling()"
                (click)="openDeactivateModal()"
              >
                Désactiver
              </button>
            } @else {
              <button
                type="button"
                class="btn-success-outline"
                [disabled]="toggling()"
                (click)="activateProduct()"
              >
                Activer
              </button>
            }
          }

          <button type="button" class="btn-accent" (click)="scrollToHistory()">
            Consulter l'historique des prix
          </button>
        </div>
      </app-page-header>

      @if (loading()) {
        <div class="state-card" role="status">Chargement de la fiche produit…</div>
      } @else if (loadError(); as errMsg) {
        <div class="state-card state-card--error" role="alert">{{ errMsg }}</div>
      } @else if (product(); as p) {
        <section class="detail-card" aria-labelledby="sec-product-info">
          <div class="detail-card__head">
            <div>
              <span class="ref-pill">{{ p.reference }}</span>
              <h2 id="sec-product-info" class="section-title inline-title">{{ p.name }}</h2>
            </div>
            <span
              class="status-badge"
              [class.status-badge--active]="p.is_active"
              [class.status-badge--inactive]="!p.is_active"
            >
              {{ p.is_active ? 'Actif' : 'Inactif' }}
            </span>
          </div>

          <dl class="specs-grid">
            <div class="spec-item">
              <dt>Référence</dt>
              <dd>{{ p.reference }}</dd>
            </div>
            <div class="spec-item">
              <dt>Nom du produit</dt>
              <dd>{{ p.name }}</dd>
            </div>
            <div class="spec-item">
              <dt>Marque</dt>
              <dd>{{ resolveBrandName(p) }}</dd>
            </div>
            <div class="spec-item">
              <dt>Contenance</dt>
              <dd>{{ formatVolume(p.volume_cl) }}</dd>
            </div>
            <div class="spec-item">
              <dt>Catégorie</dt>
              <dd>{{ resolveCategoryName(p) }}</dd>
            </div>
            <div class="spec-item">
              <dt>Sous-catégorie</dt>
              <dd>{{ resolveSubcategoryName(p) }}</dd>
            </div>
            <div class="spec-item">
              <dt>Conditionnement</dt>
              <dd>{{ resolvePackagingLabel(p) }}</dd>
            </div>
            <div class="spec-item">
              <dt>Nombre de bouteilles</dt>
              <dd>{{ p.units_per_pack }}</dd>
            </div>
            @if (canManage()) {
              <div class="spec-item">
                <dt>Prix d'achat</dt>
                <dd>{{ formatPrice(p.purchase_price_pack) }}</dd>
              </div>
            }
            <div class="spec-item">
              <dt>Prix de vente principal</dt>
              <dd class="price-strong">{{ formatPrice(p.sale_price_pack) }}</dd>
            </div>
            @if (hasHalfPackPrice(p)) {
              <div class="spec-item">
                <dt>Prix du demi-casier</dt>
                <dd>{{ formatPrice(p.sale_price_half_pack) }}</dd>
              </div>
            }
            <div class="spec-item">
              <dt>Prix de la bouteille</dt>
              <dd>{{ formatPrice(p.sale_price_unit) }}</dd>
            </div>
            @if (p.depot) {
              <div class="spec-item">
                <dt>Dépôt</dt>
                <dd>{{ p.depot.code }} — {{ p.depot.name }}</dd>
              </div>
            }
            <div class="spec-item">
              <dt>Date de création</dt>
              <dd>{{ formatDate(p.created_at) }}</dd>
            </div>
            <div class="spec-item">
              <dt>Dernière modification</dt>
              <dd>{{ formatDate(p.updated_at) }}</dd>
            </div>
          </dl>

          @if (p.formats && p.formats.length > 0) {
            <div class="formats-block">
              <h3 class="formats-title">Formats de vente</h3>
              <ul class="formats-list">
                @for (fmt of p.formats; track fmt.code) {
                  <li class="format-item">
                    <span class="format-label">{{ fmt.label }}</span>
                    <span class="format-bottles">{{ fmt.bottles }} bouteille(s)</span>
                    <span class="format-price">{{ formatPrice(fmt.sale_price) }}</span>
                  </li>
                }
              </ul>
            </div>
          }
        </section>

        <section id="historique-prix" class="detail-card" aria-labelledby="sec-history">
          <h2 id="sec-history" class="section-title">Historique des prix</h2>

          @if (historyLoading()) {
            <p class="muted-text" role="status">Chargement de l'historique des prix…</p>
          } @else if (historyError(); as hErr) {
            <p class="error-text" role="alert">{{ hErr }}</p>
          } @else if (sortedHistory().length === 0) {
            <p class="muted-text">Aucun changement tarifaire enregistré pour ce produit.</p>
          } @else {
            <div class="history-list">
              @for (entry of sortedHistory(); track entry.id) {
                <article class="history-item">
                  <div class="history-item__top">
                    <span class="history-date">
                      Effective le {{ formatDate(entry.effective_from) }}
                    </span>
                    <span class="history-user">
                      Par : <strong>{{ resolveChangedBy(entry) }}</strong>
                    </span>
                  </div>

                  <dl class="history-grid">
                    @if (canManage()) {
                      <div>
                        <dt>Prix d'achat du conditionnement</dt>
                        <dd>{{ formatPrice(entry.purchase_price_pack) }}</dd>
                      </div>
                    }
                    <div>
                      <dt>Prix de vente principal</dt>
                      <dd class="price-strong">{{ formatPrice(entry.sale_price_pack) }}</dd>
                    </div>
                    @if (entry.sale_price_half_pack !== null && entry.sale_price_half_pack !== undefined) {
                      <div>
                        <dt>Prix du demi-casier</dt>
                        <dd>{{ formatPrice(entry.sale_price_half_pack) }}</dd>
                      </div>
                    }
                    <div>
                      <dt>Prix de la bouteille</dt>
                      <dd>{{ formatPrice(entry.sale_price_unit) }}</dd>
                    </div>
                    <div>
                      <dt>Bouteilles par conditionnement</dt>
                      <dd>{{ entry.units_per_pack }}</dd>
                    </div>
                    @if (entry.subcategory) {
                      <div>
                        <dt>Sous-catégorie</dt>
                        <dd>{{ entry.subcategory.name }}</dd>
                      </div>
                    }
                  </dl>

                  @if (entry.note) {
                    <p class="history-note">
                      <strong>Note :</strong> {{ entry.note }}
                    </p>
                  }
                </article>
              }
            </div>
          }
        </section>
      }

      <app-modal
        [open]="deactivateModalOpen()"
        title="Désactiver ce produit ?"
        (closed)="closeDeactivateModal()"
      >
        <p class="confirm-text">
          Désactiver ce produit ? Il ne sera plus proposé pour de nouvelles opérations, mais son
          historique reste conservé.
        </p>
        <div footer class="modal-actions">
          <button
            type="button"
            class="btn-secondary"
            [disabled]="toggling()"
            (click)="closeDeactivateModal()"
          >
            Annuler
          </button>
          <button
            type="button"
            class="btn-accent"
            [disabled]="toggling()"
            (click)="confirmDeactivate()"
          >
            {{ toggling() ? 'Désactivation…' : 'Désactiver' }}
          </button>
        </div>
      </app-modal>
    </div>
  `,
  styles: [`
    .product-detail-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .header-actions {
      display: flex;
      align-items: flex-end;
      gap: 0.55rem;
      flex-wrap: wrap;
    }

    .depot-slot {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 13rem;
    }

    .depot-label {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
    }

    .depot-select {
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      padding: 0.45rem 0.65rem;
      font-size: 0.86rem;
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

    .detail-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.25rem 1.4rem;
      box-shadow: 0 8px 24px -12px rgba(10, 42, 102, 0.08);
    }

    .detail-card__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 1rem;
      flex-wrap: wrap;
    }

    .section-title {
      margin: 0 0 0.9rem;
      font-size: 1.05rem;
      font-weight: 700;
      color: var(--jd-navy);
    }

    .inline-title {
      display: inline-block;
      margin: 0 0 0 0.6rem;
      vertical-align: middle;
    }

    .ref-pill {
      display: inline-block;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.8rem;
      font-weight: 700;
      padding: 0.2rem 0.55rem;
      border-radius: 6px;
      background: rgba(11, 74, 148, 0.1);
      color: var(--jd-blue);
    }

    .status-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.22rem 0.65rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
    }

    .status-badge--active {
      background: #dcfce7;
      color: #166534;
    }

    .status-badge--inactive {
      background: #e2e8f0;
      color: #475569;
    }

    .specs-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.85rem 1.2rem;
      margin: 0;
    }

    @media (max-width: 900px) {
      .specs-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 600px) {
      .specs-grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .spec-item {
      background: #f8fafd;
      border: 1px solid var(--jd-border);
      border-radius: 10px;
      padding: 0.65rem 0.85rem;
    }

    .spec-item dt {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--jd-muted);
      margin-bottom: 0.2rem;
    }

    .spec-item dd {
      margin: 0;
      font-size: 0.9rem;
      font-weight: 600;
      color: var(--jd-text);
    }

    .price-strong {
      font-weight: 700;
      color: var(--jd-navy);
    }

    .formats-block {
      margin-top: 1.25rem;
      border-top: 1px dashed var(--jd-border);
      padding-top: 1rem;
    }

    .formats-title {
      margin: 0 0 0.6rem;
      font-size: 0.9rem;
      font-weight: 700;
      color: var(--jd-navy);
    }

    .formats-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .format-item {
      display: flex;
      justify-content: space-between;
      gap: 0.75rem;
      background: #f8fafd;
      border: 1px solid var(--jd-border);
      border-radius: 8px;
      padding: 0.45rem 0.7rem;
      font-size: 0.85rem;
    }

    .format-label {
      font-weight: 600;
      color: var(--jd-text);
    }

    .format-bottles {
      color: var(--jd-muted);
    }

    .format-price {
      font-weight: 700;
      color: var(--jd-navy);
      white-space: nowrap;
    }

    .history-list {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .history-item {
      border: 1px solid var(--jd-border);
      border-radius: 12px;
      padding: 0.95rem 1.1rem;
      background: #ffffff;
    }

    .history-item__top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.65rem;
      font-size: 0.84rem;
      flex-wrap: wrap;
    }

    .history-date {
      font-weight: 700;
      color: var(--jd-navy);
    }

    .history-user {
      color: var(--jd-muted);
    }

    .history-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.55rem 1rem;
      margin: 0;
      font-size: 0.84rem;
    }

    @media (max-width: 767px) {
      .history-grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .history-grid dt {
      font-size: 0.74rem;
      color: var(--jd-muted);
    }

    .history-grid dd {
      margin: 0.1rem 0 0;
      color: var(--jd-text);
    }

    .history-note {
      margin: 0.65rem 0 0;
      font-size: 0.84rem;
      color: var(--jd-text);
      background: #f8fafd;
      padding: 0.5rem 0.75rem;
      border-radius: 8px;
    }

    .muted-text {
      color: var(--jd-muted);
      margin: 0;
    }

    .error-text {
      color: #b91c1c;
      margin: 0;
    }

    .state-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 2rem 1.5rem;
      text-align: center;
      color: var(--jd-muted);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
    }

    .state-title {
      margin: 0;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy);
    }

    .state-card--error {
      color: #b91c1c;
    }

    .btn-accent,
    .btn-secondary,
    .btn-danger-outline,
    .btn-success-outline {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      font-family: inherit;
      font-weight: 600;
      font-size: 0.86rem;
      padding: 0.5rem 0.9rem;
      cursor: pointer;
      border: 1px solid transparent;
      text-decoration: none;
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

    .btn-accent:disabled,
    .btn-secondary:disabled,
    .btn-danger-outline:disabled,
    .btn-success-outline:disabled {
      opacity: 0.55;
      cursor: not-allowed;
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
    }
  `],
})
export class ProductDetailComponent implements OnInit, OnDestroy {
  private readonly catalogApi = inject(CatalogService);
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();

  protected readonly canManage = computed(() => this.auth.hasPermission('products.manage'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);

  protected readonly productId = signal<string | null>(null);
  protected readonly product = signal<ProductDetail | null>(null);
  protected readonly history = signal<PriceVersion[]>([]);

  protected readonly loading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly historyLoading = signal<boolean>(true);
  protected readonly historyError = signal<string | null>(null);

  protected readonly deactivateModalOpen = signal<boolean>(false);
  protected readonly toggling = signal<boolean>(false);

  protected readonly sortedHistory = computed<PriceVersion[]>(() => {
    const items = [...this.history()];
    items.sort((a, b) => {
      const ta = Date.parse(a.effective_from ?? '') || 0;
      const tb = Date.parse(b.effective_from ?? '') || 0;
      return tb - ta;
    });
    return items;
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    this.productId.set(id);

    // Source de vérité : ?depot= dans l'URL.
    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);

      if (!id) {
        this.loading.set(false);
        this.historyLoading.set(false);
        this.loadError.set('Identifiant de produit manquant.');
        return;
      }

      this.loadProduct(id);
      this.loadPriceHistory(id);
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected isCrate(packagingType: PackagingType): boolean {
    return packagingType === 'CRATE';
  }

  protected hasHalfPackPrice(p: ProductDetail): boolean {
    return (
      p.packaging_type === 'CRATE' &&
      p.sale_price_half_pack !== null &&
      p.sale_price_half_pack !== undefined &&
      p.sale_price_half_pack !== ''
    );
  }

  protected resolveBrandName(p: ProductDetail): string {
    if (p.brand_name) return p.brand_name;
    if (typeof p.brand === 'object' && p.brand !== null && 'name' in p.brand) {
      return p.brand.name;
    }
    return String(p.brand ?? '—');
  }

  protected resolveCategoryName(p: ProductDetail): string {
    if (p.category_name) return p.category_name;
    if (typeof p.category === 'object' && p.category !== null && 'name' in p.category) {
      return p.category.name;
    }
    return String(p.category ?? '—');
  }

  protected resolveSubcategoryName(p: ProductDetail): string {
    if (p.subcategory_name) return p.subcategory_name;
    if (
      typeof p.subcategory === 'object' &&
      p.subcategory !== null &&
      'name' in p.subcategory
    ) {
      return p.subcategory.name;
    }
    return p.subcategory ? String(p.subcategory) : '—';
  }

  protected resolvePackagingLabel(p: ProductDetail): string {
    if (p.pack_label) return p.pack_label;
    return p.packaging_type === 'CRATE' ? 'Casier' : 'Carton';
  }

  protected formatVolume(volumeCl: number | string | null | undefined): string {
    if (volumeCl === null || volumeCl === undefined || volumeCl === '') {
      return '—';
    }
    return `${volumeCl} cl`;
  }

  protected formatPrice(value: number | string | null | undefined): string {
    if (value === null || value === undefined || value === '') return '—';
    const num = typeof value === 'number' ? value : Number(value);
    if (Number.isNaN(num)) return String(value);
    return `${new Intl.NumberFormat('fr-FR').format(num)} FCFA`;
  }

  protected formatDate(value: string | null | undefined): string {
    if (!value) return '—';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  }

  protected resolveChangedBy(entry: PriceVersion): string {
    if (!entry.changed_by) return 'Système';
    return (
      entry.changed_by.display_name ||
      entry.changed_by.username ||
      String(entry.changed_by.id ?? 'Système')
    );
  }

  protected openDeactivateModal(): void {
    if (!this.canManage()) return;
    this.deactivateModalOpen.set(true);
  }

  protected closeDeactivateModal(): void {
    if (this.toggling()) return;
    this.deactivateModalOpen.set(false);
  }

  protected confirmDeactivate(): void {
    const current = this.product();
    if (!current || !this.canManage() || this.toggling()) return;
    this.toggling.set(true);

    // PATCH : pas de depot_id dans le body (le backend utilise le dépôt du produit).
    this.catalogApi
      .updateProduct(current.id, { is_active: false })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (updated) => {
          this.toggling.set(false);
          this.deactivateModalOpen.set(false);
          this.product.set({ ...current, ...updated, is_active: false });
          this.toast.success('Produit désactivé.');
          this.loadPriceHistory(String(current.id));
        },
        error: () => {
          this.toggling.set(false);
          this.deactivateModalOpen.set(false);
        },
      });
  }

  protected activateProduct(): void {
    const current = this.product();
    if (!current || !this.canManage() || this.toggling()) return;
    this.toggling.set(true);

    this.catalogApi
      .updateProduct(current.id, { is_active: true })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (updated) => {
          this.toggling.set(false);
          this.product.set({ ...current, ...updated, is_active: true });
          this.toast.success('Produit activé.');
        },
        error: () => {
          this.toggling.set(false);
        },
      });
  }

  protected scrollToHistory(): void {
    const el = document.getElementById('historique-prix');
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  private loadProduct(id: string): void {
    this.loading.set(true);
    this.loadError.set(null);

    // GET /catalog/products/{id} : pas de ?depot= (le produit porte son dépôt).
    this.catalogApi
      .getProduct(id)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (prod) => {
          this.product.set(prod);
          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.product.set(null);
          this.loading.set(false);
          this.loadError.set(
            isDepotMissing(err)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err.message || 'Impossible de charger la fiche produit.',
          );
        },
      });
  }

  private loadPriceHistory(id: string): void {
    this.historyLoading.set(true);
    this.historyError.set(null);

    // Historique attaché au produit : pas de ?depot=.
    this.catalogApi
      .getProductPriceHistory(id)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (entries) => {
          this.history.set(entries ?? []);
          this.historyLoading.set(false);
        },
        error: (err: ApiError) => {
          this.history.set([]);
          this.historyLoading.set(false);
          this.historyError.set(
            isDepotMissing(err)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err.message || "Impossible de charger l'historique des prix.",
          );
        },
      });
  }
}