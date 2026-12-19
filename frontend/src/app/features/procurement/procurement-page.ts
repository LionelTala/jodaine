import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { HttpResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, Subscription, debounceTime, distinctUntilChanged, forkJoin } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { CatalogService, ProductListItem } from '../../core/catalog/catalog.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { StockApiService, StockLevelItem } from '../../core/stock/stock.api';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import {
  ProcurementCartLine,
  ProcurementCartService,
  normalizePositiveIntegerPacks,
} from './procurement-cart.service';
import { PackagingType, ProcurementSuggestion } from './procurement.model';
import { ProcurementService } from './procurement.service';

@Component({
  selector: 'app-procurement-page',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './procurement-page.html',
  styleUrl: './procurement-page.scss',
})
export class ProcurementPageComponent implements OnInit, OnDestroy {
  private readonly procurementService = inject(ProcurementService);
  private readonly catalogApi = inject(CatalogService);
  private readonly depotService = inject(DepotService);
  private readonly stockApi = inject(StockApiService);
  protected readonly cart = inject(ProcurementCartService);
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  private readonly searchInput$ = new Subject<string>();
  private readonly subs = new Subscription();

  // On garde uniquement la recherche et le conditionnement
  protected readonly search = signal<string>('');
  protected readonly packagingType = signal<PackagingType | ''>('');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(20);

  protected readonly loading = signal<boolean>(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );
  protected readonly items = signal<ProcurementSuggestion[]>([]);
  protected readonly totalCount = signal<number>(0);

  protected readonly draftQuantities = signal<Record<number, number>>({});
  protected readonly quantityErrors = signal<Record<number, string>>({});
  protected readonly cartLineErrors = signal<Record<number, string>>({});

  protected readonly isReviewOpen = signal<boolean>(false);
  protected readonly generatingPdf = signal<boolean>(false);
  protected readonly pdfErrorMessage = signal<string | null>(null);

  protected readonly canCreateOrder = computed(() =>
    this.auth.hasPermission('procurement.create'),
  );

  protected readonly hasCartLineErrors = computed(
    () => Object.keys(this.cartLineErrors()).length > 0,
  );

  protected readonly totalPages = computed(() => {
    const count = this.totalCount();
    const size = this.pageSize();
    return count > 0 ? Math.ceil(count / size) : 1;
  });

  protected readonly hasActiveFilters = computed(
    () =>
      this.search().trim().length > 0 ||
      this.packagingType() !== '',
  );

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.subs.add(
      this.searchInput$
        .pipe(debounceTime(300), distinctUntilChanged())
        .subscribe((term) => {
          this.search.set(term);
          this.page.set(1);
          this.syncUrlAndLoad();
        }),
    );

    this.subs.add(
      this.route.queryParamMap.subscribe((params) => {
        const rawDepot = params.get('depot');
        const parsedDepot = rawDepot ? Number.parseInt(rawDepot, 10) : NaN;
        const nextDepot = Number.isFinite(parsedDepot) && parsedDepot > 0 ? parsedDepot : null;
        const prevDepot = this.depotId();
        this.depotId.set(nextDepot);
        if (prevDepot !== null && prevDepot !== nextDepot) {
          this.cart.clear();
        }

        const rawPackaging = params.get('packaging_type');
        const validPackaging: PackagingType | '' =
          rawPackaging === 'CRATE' || rawPackaging === 'CARTON' ? rawPackaging : '';

        const rawPage = Number(params.get('page'));
        const validPage = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

        const rawSearch = params.get('search') ?? '';

        this.packagingType.set(validPackaging);
        this.page.set(validPage);
        this.search.set(rawSearch);

        if (this.needsDepot()) {
          this.items.set([]);
          this.totalCount.set(0);
          this.loading.set(false);
          this.errorMessage.set(null);
          return;
        }

        this.fetchSuggestions();
      }),
    );
  }

  protected onDepotChange(rawValue: unknown): void {
    const raw = rawValue === null || rawValue === undefined ? '' : String(rawValue);
    const parsed = raw ? Number.parseInt(raw, 10) : NaN;
    const valid = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    this.depotId.set(valid);
    this.cart.clear();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { depot: valid, page: null },
      queryParamsHandling: 'merge',
    });
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  protected onSearchChange(value: string): void {
    this.searchInput$.next(value);
  }

  protected onPackagingChange(value: string): void {
    const next: PackagingType | '' = value === 'CRATE' || value === 'CARTON' ? value : '';
    this.packagingType.set(next);
    this.page.set(1);
    this.syncUrlAndLoad();
  }

  protected resetFilters(): void {
    this.search.set('');
    this.packagingType.set('');
    this.page.set(1);
    this.syncUrlAndLoad();
  }

  protected goToPage(target: number): void {
    const max = this.totalPages();
    if (target < 1 || target > max || target === this.page()) {
      return;
    }
    this.page.set(target);
    this.syncUrlAndLoad();
  }

  protected reload(): void {
    this.fetchSuggestions();
  }

  protected packFieldLabel(item: ProcurementSuggestion): string {
    return item.product.packaging_type === 'CRATE'
      ? 'Nombre de casiers à commander'
      : 'Nombre de cartons à commander';
  }

  protected packUnitLabel(packagingType: PackagingType, count: number): string {
    if (packagingType === 'CRATE') {
      return count > 1 ? 'casiers' : 'casier';
    }
    return count > 1 ? 'cartons' : 'carton';
  }

  protected getDraftQuantity(item: ProcurementSuggestion): number {
    const drafts = this.draftQuantities();
    if (Object.prototype.hasOwnProperty.call(drafts, item.product.id)) {
      return drafts[item.product.id];
    }
    return 1; // Valeur par défaut simple : 1 pack
  }

  protected onDraftQuantityChange(item: ProcurementSuggestion, rawValue: unknown): void {
    const parsed = normalizePositiveIntegerPacks(rawValue);
    const productId = item.product.id;

    if (!parsed) {
      this.quantityErrors.update((errs) => ({
        ...errs,
        [productId]: 'Saisissez un nombre entier strictement positif (minimum 1).',
      }));
      return;
    }

    this.quantityErrors.update((errs) => {
      const next = { ...errs };
      delete next[productId];
      return next;
    });

    this.draftQuantities.update((drafts) => ({
      ...drafts,
      [productId]: parsed,
    }));
  }

  protected addToCart(item: ProcurementSuggestion): void {
    const productId = item.product.id;
    const currentQty = this.getDraftQuantity(item);
    const parsed = normalizePositiveIntegerPacks(currentQty);

    if (!parsed) {
      this.quantityErrors.update((errs) => ({
        ...errs,
        [productId]: 'Saisissez un nombre entier strictement positif (minimum 1).',
      }));
      this.toast.error('La quantité doit être un entier positif (au moins 1 conditionnement).');
      return;
    }

    const result = this.cart.upsertFromSuggestion(item, parsed);
    if (!result) {
      return;
    }

    const unitText = this.packUnitLabel(item.product.packaging_type, result.quantityPacks);
    if (result.action === 'updated') {
      this.toast.success(
        `Quantité mise à jour dans le panier : ${item.product.name} (${result.quantityPacks} ${unitText}).`,
      );
    } else {
      this.toast.success(
        `Ajouté au panier : ${item.product.name} (${result.quantityPacks} ${unitText}).`,
      );
    }
  }

  protected onCartLineQuantityChange(line: ProcurementCartLine, rawValue: unknown): void {
    const parsed = normalizePositiveIntegerPacks(rawValue);
    if (!parsed) {
      this.cartLineErrors.update((errs) => ({
        ...errs,
        [line.productId]: 'Entier >= 1 requis.',
      }));
      return;
    }

    this.cartLineErrors.update((errs) => {
      const next = { ...errs };
      delete next[line.productId];
      return next;
    });

    this.cart.updateLineQuantity(line.productId, parsed);
  }

  protected removeCartLine(productId: number): void {
    this.cartLineErrors.update((errs) => {
      const next = { ...errs };
      delete next[productId];
      return next;
    });
    this.cart.removeLine(productId);
    if (this.cart.lines().length === 0) {
      this.isReviewOpen.set(false);
    }
    this.toast.info('Ligne retirée du panier d’approvisionnement.');
  }

  protected openOrderReview(): void {
    if (!this.canCreateOrder()) {
      this.toast.error("Vous n'avez pas la permission de générer un bon de commande.");
      return;
    }
    if (this.cart.lines().length === 0) {
      this.toast.warning('Ajoutez au moins un produit au panier avant de générer le bon.');
      return;
    }
    if (this.hasCartLineErrors()) {
      this.toast.error('Corrigez les quantités invalides dans le panier avant de continuer.');
      return;
    }
    this.pdfErrorMessage.set(null);
    this.isReviewOpen.set(true);
  }

  protected closeOrderReview(): void {
    if (this.generatingPdf()) {
      return;
    }
    this.isReviewOpen.set(false);
    this.pdfErrorMessage.set(null);
  }

  protected confirmAndGeneratePdf(): void {
    if (this.generatingPdf()) {
      return;
    }
    if (!this.canCreateOrder()) {
      this.toast.error("Vous n'avez pas la permission de générer un bon de commande.");
      return;
    }

    const lines = this.cart.lines();
    if (lines.length === 0 || this.hasCartLineErrors()) {
      return;
    }

    const payload: {
      depot_id?: number;
      lines: { product: number; quantity_packs: number }[];
    } = {
      lines: lines.map((line) => ({
        product: line.productId,
        quantity_packs: line.quantityPacks,
      })),
    };
    if (this.showDepotSelector() && this.depotId() !== null) {
      payload.depot_id = this.depotId() as number;
    }

    this.generatingPdf.set(true);
    this.pdfErrorMessage.set(null);

    this.procurementService.downloadOrderPdf(payload).subscribe({
      next: (response: HttpResponse<Blob>) => {
        const blob = response.body;
        if (!blob || blob.size === 0) {
          this.generatingPdf.set(false);
          const emptyMsg = 'Le document PDF retourné par le serveur est vide.';
          this.pdfErrorMessage.set(emptyMsg);
          this.toast.error(emptyMsg);
          return;
        }

        const filename = this.extractFilenameFromDisposition(
          response.headers.get('Content-Disposition'),
        );
        this.triggerBrowserDownload(blob, filename);

        this.generatingPdf.set(false);
        this.isReviewOpen.set(false);
        this.cart.clear();
        this.cart.closeDrawer();
        this.toast.success(`Bon de commande PDF téléchargé (${filename}).`);
      },
      error: (err: ApiError) => {
        this.generatingPdf.set(false);
        const msg =
          err.message ||
          'Échec de la génération du bon de commande PDF. Votre panier a été conservé.';
        this.pdfErrorMessage.set(msg);
        this.toast.error(msg);
      },
    });
  }

  protected lineTotalFcfa(line: ProcurementCartLine): number {
    return Math.round(line.quantityPacks * line.unitPurchasePricePack);
  }

  protected formatStockText(item: ProcurementSuggestion): string {
    const total = item.stock_bottles;
    const packs = item.stock_packs;
    const bottlesLabel = total > 1 ? 'bouteilles' : 'bouteille';
    if (packs > 0) {
      const packLabel = item.product.packaging_type === 'CRATE' ? (packs > 1 ? 'casiers' : 'casier') : (packs > 1 ? 'cartons' : 'carton');
      return `${packs} ${packLabel} (${total} ${bottlesLabel})`;
    }
    return `${total} ${bottlesLabel}`;
  }

  protected formatStock(item: ProcurementSuggestion): string {
    const packSingular = item.product.packaging_type === 'CRATE' ? 'casier' : 'carton';
    const packPlural = item.product.packaging_type === 'CRATE' ? 'casiers' : 'cartons';
    const unitsPerPack = item.product.units_per_pack;

    if (unitsPerPack > 0 && Number.isFinite(item.stock_bottles)) {
      const fullPacks = Math.floor(item.stock_bottles / unitsPerPack);
      const looseBottles = item.stock_bottles % unitsPerPack;
      const packLabel = fullPacks > 1 ? packPlural : packSingular;

      if (looseBottles > 0) {
        const bottleLabel = looseBottles > 1 ? 'bouteilles' : 'bouteille';
        return `${this.formatNumber(fullPacks)} ${packLabel} + ${this.formatNumber(looseBottles)} ${bottleLabel}`;
      }
      return `${this.formatNumber(fullPacks)} ${packLabel}`;
    }

    const packs = item.stock_packs;
    const packLabel = packs > 1 ? packPlural : packSingular;
    return `${this.formatNumber(packs)} ${packLabel}`;
  }

  protected formatCurrency(amount: number | null | undefined): string {
    if (amount === null || amount === undefined) {
      return '—';
    }
    return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(amount))} FCFA`;
  }

  private extractFilenameFromDisposition(disposition: string | null): string {
    if (disposition) {
      const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      if (utf8Match?.[1]) {
        return decodeURIComponent(utf8Match[1].trim());
      }
      const asciiMatch = disposition.match(/filename="?([^";]+)"?/i);
      if (asciiMatch?.[1]) {
        return asciiMatch[1].trim();
      }
    }
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    return `bon_approvisionnement_${stamp}.pdf`;
  }

  private triggerBrowserDownload(blob: Blob, filename: string): void {
    const pdfBlob =
      blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
    const url = URL.createObjectURL(pdfBlob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private syncUrlAndLoad(): void {
    const queryParams: Record<string, string | number | null> = {
      search: this.search().trim().length > 0 ? this.search().trim() : null,
      packaging_type: this.packagingType() || null,
      page: this.page() > 1 ? this.page() : null,
      depot: this.depotId(),
    };

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
    });
  }

  private fetchSuggestions(): void {
    if (this.needsDepot()) return;

    this.loading.set(true);
    this.errorMessage.set(null);

    const depotId = this.depotId();
    const listQuery = {
      search: this.search(),
      is_active: 'true' as const,
      page: this.page(),
      page_size: this.pageSize(),
    };

    forkJoin({
      products: this.catalogApi.listProducts(listQuery, depotId),
      stock: this.stockApi.listLevels(
        {
          search: this.search(),
          is_active: 'true' as const,
          page: this.page(),
          page_size: this.pageSize(),
        },
        depotId,
      ),
    }).subscribe({
      next: ({ products: prodRes, stock: stockRes }) => {
        const rawProducts = (prodRes.results ?? []) as ProductListItem[];
        const currentDepotId = this.depotId();
        const products =
          currentDepotId === null
            ? rawProducts
            : rawProducts.filter((p) => {
                const pid = p.depot_id;
                return pid === null || pid === undefined
                  ? true
                  : Number(pid) === currentDepotId;
              });

        const stockById = new Map<number, StockLevelItem>();
        for (const s of stockRes.results ?? []) {
          stockById.set(Number(s.product.id), s);
        }

        const suggestions: ProcurementSuggestion[] = products.map((p) => {
          const productId = Number(p.id);
          const stockItem = stockById.get(productId);
          const stockQty = stockItem?.stock;

          return {
            product: {
              id: productId,
              reference: p.reference,
              name: p.name,
              brand:
                typeof p.brand === 'object' && p.brand !== null
                  ? { id: Number((p.brand as { id: number | string }).id), name: (p.brand as { name: string }).name }
                  : p.brand_name
                    ? { id: 0, name: p.brand_name }
                    : null,
              packaging_type: p.packaging_type,
              packaging_type_label: p.pack_label
                ? (typeof p.pack_label === 'string' ? p.pack_label : (p.pack_label as { label?: string }).label ?? '')
                : (p.packaging_type === 'CRATE' ? 'Casier' : 'Carton'),
              units_per_pack: p.units_per_pack,
            },
            stock_bottles: Number(stockQty?.total_bottles ?? 0),
            stock_packs: Number(stockQty?.packs ?? 0),
            threshold_packs: stockItem?.threshold_packs ?? null,
            threshold_bottles: null,
            ratio: null,
            priority: 'sufficient',
            priority_label: '',
            daily_avg_bottles: null,
            forecast_demand_bottles: null,
            need_bottles: null,
            recommended_packs: 1,
            history_sufficient: false,
            history_days_observed: 0,
            catalogue_purchase_price_pack: Number(p.purchase_price_pack ?? 0) || 0,
            estimated_cost: 0,
          };
        });

        this.items.set(suggestions);

        this.draftQuantities.update((current) => {
          const next = { ...current };
          for (const s of suggestions) {
            if (!Object.prototype.hasOwnProperty.call(next, s.product.id)) {
              next[s.product.id] = 1;
            }
          }
          return next;
        });

        this.totalCount.set(prodRes.count ?? 0);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        const msg = err.message || 'Impossible de charger la liste des produits.';
        this.errorMessage.set(msg);
        this.toast.error(msg);
      },
    });
  }
  private formatNumber(value: number): string {
    return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value);
  }
}







