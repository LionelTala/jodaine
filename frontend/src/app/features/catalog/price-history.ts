import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  CatalogService,
  PriceVersion,
  ProductDetail,
  isDepotMissing,
} from '../../core/catalog/catalog.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { NavigationService } from '../../core/navigation/navigation.service';
import { ApiError } from '../../core/models/api-error.model';
import { PageHeaderComponent } from '../../shared/page-header';

/**
 * Type local du composant. Doit rester compatible avec PriceVersion (contrat Laravel)
 * ET tolérer d'éventuels champs additionnels (is_initial / changes) que le backend
 * pourrait fournir.
 */
export interface PriceHistoryActor {
  id?: number | string | null;
  username?: string | null;
  display_name?: string | null;
}

export interface PriceHistoryChange {
  field?: string | null;
  label?: string | null;
  old?: unknown;
  new?: unknown;
}

export interface PriceHistoryEntry {
  id: number | string;
  effective_from?: string | null;
  changed_by?: PriceHistoryActor | null;
  purchase_price_pack?: number | string | null;
  sale_price_pack?: number | string | null;
  sale_price_half_pack?: number | string | null;
  sale_price_unit?: number | string | null;
  units_per_pack?: number | string | null;
  subcategory?: { id?: number | string; name?: string | null } | null;
  note?: string | null;
  is_initial?: boolean;
  changes?: PriceHistoryChange[] | null;
}

function formatFcfa(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  const num = typeof val === 'number' ? val : Number(String(val).replace(/\s+/g, ''));
  if (!Number.isFinite(num)) return String(val);
  const intVal = Math.trunc(num);
  const formatted = intVal.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formatted} FCFA`;
}

function formatDateTimeFr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(d);
}

function formatAuthor(actor: PriceHistoryActor | null | undefined): {
  initials: string;
  name: string;
} {
  if (!actor) {
    return { initials: 'SY', name: 'Système' };
  }
  const label = (actor.display_name || actor.username || '').trim();
  if (!label) {
    return { initials: 'SY', name: 'Système' };
  }
  const tokens = label.split(/\s+/).filter(Boolean);
  const initials =
    tokens.length >= 2
      ? `${tokens[0][0] ?? ''}${tokens[1][0] ?? ''}`.toUpperCase()
      : label.slice(0, 2).toUpperCase();
  return { initials: initials || 'SY', name: label };
}

@Component({
  selector: 'app-price-history',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="price-history-page">
      <app-page-header
        title="Historique des prix"
        [subtitle]="productSubtitle()"
      >
        <div actions class="header-actions">
          @if (!showDepotSelector() && auth.user()?.depot; as empDepot) {
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          } @else if (showDepotSelector() && productInfo()?.depot; as prodDepot) {
            <span class="depot-badge" title="Dépôt du produit">
              {{ prodDepot.code }} — {{ prodDepot.name }}
            </span>
          }

          <a
            class="btn-back"
            [routerLink]="['/catalogue/produits', productId()]"
            [queryParams]="{ depot: depotId() ?? null }"
          >
            Retour à la fiche
          </a>
        </div>
      </app-page-header>

      @if (!canView()) {
        <div class="alert-error" role="alert">
          Vous ne disposez pas de la permission requise (products.view) pour consulter l'historique des prix.
        </div>
      } @else if (loading()) {
        <div class="card-box">
          <p class="muted-text">Chargement de l'historique des prix...</p>
        </div>
      } @else if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      } @else if (entries().length === 0) {
        <div class="card-box">
          <p class="empty-text">Aucun historique de prix disponible pour ce produit.</p>
        </div>
      } @else {
        <div class="timeline-list">
          @for (entry of entries(); track entry.id) {
            <article class="history-card">
              <div class="card-top">
                <div class="author-block">
                  <span class="avatar" aria-hidden="true">{{ authorInfo(entry).initials }}</span>
                  <div>
                    <div class="author-name">{{ authorInfo(entry).name }}</div>
                    <div class="entry-date">{{ formatDate(entry.effective_from) }}</div>
                  </div>
                </div>

                @if (entry.is_initial) {
                  <span class="badge-initial">Création</span>
                }
              </div>

              @if (entry.subcategory?.name) {
                <p class="meta-line">
                  Sous-catégorie : <strong>{{ entry.subcategory?.name }}</strong>
                </p>
              }

              @if (entry.note && entry.note.trim()) {
                <p class="note-line">Motif : {{ entry.note }}</p>
              }

              @if (entry.changes && entry.changes.length > 0) {
                <ul class="changes-list">
                  @for (ch of entry.changes; track $index) {
                    <li>
                      {{ formatChangeLine(ch, entry) }}
                    </li>
                  }
                </ul>
              } @else {
                <div class="price-grid">
                  @if (showPurchasePrice(entry)) {
                    <div class="price-cell">
                      <span class="cell-label">Prix d'achat</span>
                      <span class="cell-val">{{ formatFcfa(entry.purchase_price_pack) }}</span>
                    </div>
                  }
                  <div class="price-cell">
                    <span class="cell-label">Prix de vente</span>
                    <span class="cell-val">{{ formatFcfa(entry.sale_price_pack) }}</span>
                  </div>
                  @if (entry.sale_price_half_pack !== null && entry.sale_price_half_pack !== undefined) {
                    <div class="price-cell">
                      <span class="cell-label">Demi-casier</span>
                      <span class="cell-val">{{ formatFcfa(entry.sale_price_half_pack) }}</span>
                    </div>
                  }
                  <div class="price-cell">
                    <span class="cell-label">Prix unitaire</span>
                    <span class="cell-val">{{ formatFcfa(entry.sale_price_unit) }}</span>
                  </div>
                </div>
              }
            </article>
          }
        </div>

        <div class="pagination-bar">
          <span class="pagination-info">
            Page {{ page() }} sur {{ totalPages() }} ({{ totalCount() }} entrées)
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
    </section>
  `,
  styles: [`
    .price-history-page {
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

    .card-box,
    .history-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.15rem 1.35rem;
    }

    .state-title {
      margin: 0 0 0.35rem;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .timeline-list {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .history-card {
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
    }

    .card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .author-block {
      display: flex;
      align-items: center;
      gap: 0.65rem;
    }

    .avatar {
      width: 2.1rem;
      height: 2.1rem;
      border-radius: 999px;
      background: var(--jd-bg, #f4f7fc);
      color: var(--jd-navy, #0a2a66);
      font-weight: 700;
      font-size: 0.8rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .author-name {
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
      font-size: 0.9rem;
    }

    .entry-date {
      font-size: 0.8rem;
      color: var(--jd-muted, #5b6b82);
    }

    .badge-initial {
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      background: #e6f6ec;
      color: var(--jd-success, #166534);
      font-size: 0.76rem;
      font-weight: 700;
    }

    .meta-line,
    .note-line {
      margin: 0;
      font-size: 0.86rem;
      color: var(--jd-text, #1f2a44);
    }

    .price-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 0.65rem;
    }

    .price-cell {
      padding: 0.65rem 0.8rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .cell-label {
      font-size: 0.76rem;
      color: var(--jd-muted, #5b6b82);
    }

    .cell-val {
      font-size: 0.92rem;
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
    }

    .changes-list {
      margin: 0;
      padding-left: 1.2rem;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      font-size: 0.88rem;
      color: var(--jd-text, #1f2a44);
    }

    .muted-text,
    .empty-text {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-muted, #5b6b82);
    }

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
    }

    .btn-back {
      padding: 0.45rem 0.85rem;
      border-radius: 8px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.85rem;
      font-weight: 600;
      text-decoration: none;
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

    .btn-secondary {
      padding: 0.5rem 0.95rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-weight: 600;
      cursor: pointer;
    }

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
  `],
})
export class PriceHistoryComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  private readonly catalogApi = inject(CatalogService);
  private readonly depotService = inject(DepotService);
  private readonly nav = inject(NavigationService);

  private readonly destroy$ = new Subject<void>();

  protected readonly formatFcfa = formatFcfa;
  protected readonly formatDate = formatDateTimeFr;
  protected readonly authorInfo = (entry: PriceHistoryEntry) => formatAuthor(entry.changed_by);

  protected readonly canView = computed(() => this.auth.hasPermission('products.view'));
  protected readonly canManage = computed(() => this.auth.hasPermission('products.manage'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);

  protected readonly productId = signal<string>('');
  protected readonly productInfo = signal<ProductDetail | null>(null);
  protected readonly entries = signal<PriceHistoryEntry[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

  protected readonly productSubtitle = computed<string>(() => {
    const p = this.productInfo();
    if (!p) return '';
    const ref = (p.reference ?? '').trim();
    const name = (p.name ?? '').trim();
    if (ref && name) return `${ref} · ${name}`;
    return name || ref;
  });

  ngOnInit(): void {

    const id = String(this.route.snapshot.paramMap.get('id') ?? '');
    this.productId.set(id);

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);

      if (!this.canView()) {
        this.loading.set(false);
        return;
      }

      if (id) {
        this.catalogApi.getProduct(id, null).subscribe({
          next: (prod) => {
            this.productInfo.set(prod);
            if (prod?.name) {
              this.nav.setBreadcrumbLabel('product', id, prod.name);
            }
          },
          error: () => {
            // L'historique reste consultable même si la fiche détaillée échoue
          },
        });
      }

      this.loadHistory(1);
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }


  protected loadHistory(targetPage: number): void {
    const id = this.productId();
    if (!id) return;

    this.loading.set(true);
    this.errorMsg.set(null);

    this.catalogApi
      .getProductPriceHistoryPaged(id, this.depotId(), {
        page: targetPage,
        page_size: this.pageSize(),
      })
      .subscribe({
        next: (res) => {
          const list = Array.isArray(res?.results) ? res.results : [];
          this.entries.set(list as unknown as PriceHistoryEntry[]);
          this.totalCount.set(res?.count ?? list.length);
          this.page.set(res?.page ?? targetPage);
          this.loading.set(false);
        },
        error: (err: ApiError) => {
          this.loading.set(false);
          this.errorMsg.set(
            isDepotMissing(err)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err.message || "Impossible de charger l'historique des prix.",
          );
        },
      });
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.loadHistory(targetPage);
  }

  protected showPurchasePrice(entry: PriceHistoryEntry): boolean {
    if (!this.canManage()) return false;
    return (
      entry.purchase_price_pack !== null &&
      entry.purchase_price_pack !== undefined &&
      entry.purchase_price_pack !== ''
    );
  }

  protected formatChangeLine(ch: PriceHistoryChange, entry: PriceHistoryEntry): string {
    const fieldName = String(ch?.field ?? '');
    const label = String(ch?.label ?? fieldName ?? 'Modification').trim();

    if (
      fieldName === 'purchase_price_pack' &&
      (!this.canManage() ||
        entry.purchase_price_pack === null ||
        entry.purchase_price_pack === undefined)
    ) {
      return `${label} : masqué`;
    }

    const isAmount = /prix|price|montant|tarif/i.test(label);
    const oldStr =
      ch?.old === null || ch?.old === undefined || ch?.old === ''
        ? '—'
        : isAmount
          ? formatFcfa(ch.old)
          : String(ch.old);
    const newStr =
      ch?.new === null || ch?.new === undefined || ch?.new === ''
        ? '—'
        : isAmount
          ? formatFcfa(ch.new)
          : String(ch.new);

    return `${label} : ${oldStr} → ${newStr}`;
  }
}