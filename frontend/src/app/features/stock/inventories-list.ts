import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  CategoryItem,
  CatalogApiService,
} from '../../core/catalog/catalog.api';
import {
  InventoriesApiService,
  InventoryItem,
  InventoryStatusFilter,
  InventoryUserRef,
  isDepotMissing,
} from '../../core/stock/inventories.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';

function formatUser(u: InventoryUserRef | null | undefined): string {
  if (!u) return '—';
  return (u.display_name || u.username || '').trim() || '—';
}

function formatDateFr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d);
}

@Component({
  selector: 'app-inventories-list',
  imports: [RouterLink, PageHeaderComponent, ModalComponent],
  template: `
    <section class="inv-list-page">
      <app-page-header
        title="Inventaires"
        subtitle="Comparez le stock théorique au stock réellement compté."
      >
        @if (canStart()) {
          <button
            actions
            type="button"
            class="btn-primary"
            [disabled]="needsDepot()"
            (click)="openCreateModal()"
          >
            Nouvel inventaire
          </button>
        }
      </app-page-header>

      <div class="depot-bar">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="inv-depot" class="field-label">Dépôt</label>
            <select
              id="inv-depot"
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

      <div class="filters-card">
        <div class="filters-grid">
          <div class="field">
            <label class="label" for="inv-status">Statut</label>
            <select
              id="inv-status"
              class="input"
              [value]="statusFilter()"
              (change)="onStatusChange($event)"
            >
              <option value="">Tous</option>
              <option value="DRAFT">Brouillon</option>
              <option value="IN_PROGRESS">En cours</option>
              <option value="TO_VALIDATE">À valider</option>
              <option value="VALIDATED">Validé</option>
              <option value="CANCELLED">Annulé</option>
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
          <p class="muted-text">Chargement des inventaires...</p>
        </div>
      } @else if (items().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucun inventaire trouvé.</p>
        </div>
      } @else {
        <div class="list-card desktop-only">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Référence</th>
                  <th>Statut</th>
                  <th>Catégorie</th>
                  <th>Lignes</th>
                  <th>Écarts</th>
                  <th>Créé</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (inv of items(); track inv.id) {
                  <tr>
                    <td>
                      <a
                        class="ref-link"
                        [routerLink]="['/stock/inventaires', inv.id]"
                        [queryParams]="{ depot: depotId() ?? null }"
                      >
                        {{ inv.reference }}
                      </a>
                    </td>
                    <td>
                      <span class="status-pill" [class]="'st-' + inv.status">
                        {{ inv.status_label || inv.status }}
                      </span>
                    </td>
                    <td>{{ inv.category?.name || 'Tous les produits' }}</td>
                    <td>
                      {{ inv.summary.lines_counted }} / {{ inv.summary.lines_total }}
                      @if (inv.summary.lines_excluded > 0) {
                        <span class="sub-meta">({{ inv.summary.lines_excluded }} exclues)</span>
                      }
                    </td>
                    <td>
                      @if (inv.summary.lines_with_variance > 0) {
                        <span class="var-badge var-pos">+{{ inv.summary.surplus_bottles }}</span>
                        <span class="var-badge var-neg">−{{ inv.summary.shortage_bottles }}</span>
                      } @else {
                        <span class="sub-meta">—</span>
                      }
                    </td>
                    <td>
                      <div>{{ formatUser(inv.created_by) }}</div>
                      <div class="sub-meta">{{ formatDate(inv.created_at) }}</div>
                    </td>
                    <td>
                      <a
                        [routerLink]="['/stock/inventaires', inv.id]"
                        [queryParams]="{ depot: depotId() ?? null }"
                        class="btn-sm"
                      >
                        Voir
                      </a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="cards-list mobile-only">
          @for (inv of items(); track inv.id) {
            <article class="mobile-card">
              <div class="mobile-card-top">
                <div>
                  <a
                    class="ref-link"
                    [routerLink]="['/stock/inventaires', inv.id]"
                    [queryParams]="{ depot: depotId() ?? null }"
                  >
                    {{ inv.reference }}
                  </a>
                  <div class="sub-meta">{{ inv.category?.name || 'Tous les produits' }}</div>
                </div>
                <span class="status-pill" [class]="'st-' + inv.status">
                  {{ inv.status_label || inv.status }}
                </span>
              </div>
              <div class="mobile-card-row">
                <span>Lignes :</span>
                <span>{{ inv.summary.lines_counted }} / {{ inv.summary.lines_total }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Écarts :</span>
                <span>{{ inv.summary.lines_with_variance }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Créé :</span>
                <span>{{ formatUser(inv.created_by) }} — {{ formatDate(inv.created_at) }}</span>
              </div>
            </article>
          }
        </div>

        <div class="pagination-bar">
          <span class="pagination-info">
            Page {{ page() }} sur {{ totalPages() }} ({{ totalCount() }} inventaires)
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

      @if (createModalOpen()) {
        <app-modal
          title="Nouvel inventaire"
          [open]="true"
          (close)="closeCreateModal()"
        >
          <form class="modal-form" (submit)="submitCreate($event)" novalidate>
            <p class="modal-intro">
              L'inventaire créera automatiquement une ligne pour chaque produit actif du dépôt.
              Vous pouvez limiter la portée à une catégorie.
            </p>

            <div class="field">
              <label class="label" for="inv-category">Catégorie (optionnel)</label>
              <select
                id="inv-category"
                class="input"
                [value]="createCategory()"
                (change)="createCategory.set($any($event.target).value)"
              >
                <option value="">Tous les produits actifs</option>
                @for (c of categories(); track c.id) {
                  <option [value]="c.id">{{ c.name }}</option>
                }
              </select>
            </div>

            <div class="field">
              <label class="label" for="inv-note">Note (optionnel)</label>
              <textarea
                id="inv-note"
                rows="2"
                class="textarea"
                [value]="createNote()"
                (input)="createNote.set($any($event.target).value)"
              ></textarea>
            </div>

            @if (createError()) {
              <p class="field-error" role="alert">{{ createError() }}</p>
            }

            <div class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                [disabled]="creating()"
                (click)="closeCreateModal()"
              >
                Annuler
              </button>
              <button
                type="submit"
                class="btn-primary"
                [disabled]="creating()"
              >
                {{ creating() ? 'Création...' : 'Créer' }}
              </button>
            </div>
          </form>
        </app-modal>
      }
    </section>
  `,
  styles: [`
    .inv-list-page { display: flex; flex-direction: column; gap: 1.15rem; }

    .depot-bar { display: flex; gap: 1rem; flex-wrap: wrap; }

    .filter-field { display: flex; flex-direction: column; gap: 0.25rem; min-width: 14rem; }
    .field-label { font-size: 0.78rem; font-weight: 600; color: var(--jd-muted, #5b6b82); }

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

    .state-title {
      margin: 0 0 0.35rem;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .filters-card, .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.05rem 1.25rem;
    }

    .filters-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.85rem; }

    @media (max-width: 640px) { .filters-grid { grid-template-columns: 1fr; } }

    .field { display: flex; flex-direction: column; gap: 0.35rem; }
    .label { font-size: 0.82rem; font-weight: 600; color: var(--jd-text, #1f2a44); }

    .input, .textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.55rem 0.7rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-size: 0.88rem;
      font-family: inherit;
    }

    .table-wrap { overflow-x: auto; }
    .data-table { width: 100%; border-collapse: collapse; }

    .data-table th, .data-table td {
      padding: 0.75rem 0.65rem;
      text-align: left;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.85rem;
      vertical-align: middle;
    }

    .data-table th {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .ref-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 700;
      text-decoration: none;
    }

    .ref-link:hover { text-decoration: underline; }

    .sub-meta { font-size: 0.78rem; color: var(--jd-muted, #5b6b82); }

    .status-pill {
      display: inline-block;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .st-DRAFT { background: #f1f5f9; color: #475569; }
    .st-IN_PROGRESS { background: #dbeafe; color: #1d4ed8; }
    .st-TO_VALIDATE { background: #FFF4D6; color: #8A5A00; }
    .st-VALIDATED { background: #e6f6ec; color: #166534; }
    .st-CANCELLED { background: #f1f5f9; color: #64748b; text-decoration: line-through; }

    .var-badge {
      display: inline-block;
      padding: 0.15rem 0.5rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      white-space: nowrap;
      margin-right: 0.25rem;
    }

    .var-pos { background: #e6f6ec; color: #166534; }
    .var-neg { background: #fee2e2; color: #991b1b; }

    .btn-sm {
      padding: 0.35rem 0.7rem;
      border-radius: 7px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
      text-decoration: none;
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

    .btn-secondary {
      padding: 0.5rem 0.95rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-weight: 600;
      cursor: pointer;
    }

    .muted-text, .empty-text { margin: 0; font-size: 0.88rem; color: var(--jd-muted, #5b6b82); }

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
    }

    .field-error { margin: 0; font-size: 0.8rem; font-weight: 500; color: #b91c1c; }

    .pagination-bar { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; }
    .pagination-info { font-size: 0.85rem; color: var(--jd-muted, #5b6b82); }
    .pagination-btns { display: flex; gap: 0.5rem; }

    .cards-list { display: flex; flex-direction: column; gap: 0.75rem; }
    .mobile-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 10px;
      padding: 0.85rem;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }
    .mobile-card-top, .mobile-card-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.84rem;
    }
    .mobile-only { display: none; }

    @media (max-width: 767px) {
      .desktop-only { display: none; }
      .mobile-only { display: flex; }
    }

    .modal-form { display: flex; flex-direction: column; gap: 0.85rem; }
    .modal-intro { margin: 0; font-size: 0.86rem; color: var(--jd-text, #1f2a44); }
    .modal-actions { display: flex; justify-content: flex-end; gap: 0.6rem; }

    button:disabled { opacity: 0.55; cursor: not-allowed; }
  `],
})
export class InventoriesListComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly invApi = inject(InventoriesApiService);
  private readonly catalogApi = inject(CatalogApiService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();

  protected readonly formatUser = formatUser;
  protected readonly formatDate = formatDateFr;

  protected readonly canStart = computed(() => this.auth.hasPermission('stock.inventory_start'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly statusFilter = signal<InventoryStatusFilter>('');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);
  protected readonly items = signal<InventoryItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly createModalOpen = signal<boolean>(false);
  protected readonly categories = signal<CategoryItem[]>([]);
  protected readonly createCategory = signal<string>('');
  protected readonly createNote = signal<string>('');
  protected readonly createError = signal<string | null>(null);
  protected readonly creating = signal<boolean>(false);

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);

      const rawStatus = params.get('status') ?? '';
      const status: InventoryStatusFilter =
        rawStatus === 'DRAFT' || rawStatus === 'IN_PROGRESS' || rawStatus === 'TO_VALIDATE' ||
        rawStatus === 'VALIDATED' || rawStatus === 'CANCELLED'
          ? rawStatus
          : '';
      this.statusFilter.set(status);

      const parsedPage = Number(params.get('page') ?? '1');
      const pageNum = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
      this.page.set(pageNum);

      if (this.needsDepot()) {
        this.items.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.fetchInventories();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { depot: valid, page: null },
      queryParamsHandling: 'merge',
    });
  }

  protected onStatusChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as InventoryStatusFilter;
    this.statusFilter.set(val);
    this.page.set(1);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { status: val || null, page: null },
      queryParamsHandling: 'merge',
    });
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: targetPage > 1 ? targetPage : null },
      queryParamsHandling: 'merge',
    });
  }

  protected openCreateModal(): void {
    if (this.needsDepot()) return;
    this.createCategory.set('');
    this.createNote.set('');
    this.createError.set(null);
    this.creating.set(false);

    this.catalogApi.listCategories({ is_active: 'true' }, this.depotId()).subscribe({
      next: (cats) => this.categories.set(cats ?? []),
      error: () => this.categories.set([]),
    });

    this.createModalOpen.set(true);
  }

  protected closeCreateModal(): void {
    if (this.creating()) return;
    this.createModalOpen.set(false);
  }

  protected submitCreate(event: Event): void {
    event.preventDefault();
    if (this.creating() || this.needsDepot()) return;

    this.createError.set(null);
    this.creating.set(true);

    const category = this.createCategory() || null;
    const note = this.createNote().trim();

    this.invApi
      .createInventory(
        {
          category,
          ...(note ? { note } : {}),
        },
        this.depotId(),
      )
      .subscribe({
        next: (created) => {
          this.creating.set(false);
          this.createModalOpen.set(false);
          this.toast.success(`Inventaire ${created.reference} créé.`);
          void this.router.navigate(['/stock/inventaires', created.id], {
            queryParams: { depot: this.depotId() ?? null },
            queryParamsHandling: 'merge',
          });
        },
        error: (err: {
          message?: string;
          errors?: Record<string, string[] | string> | null;
          error?: { message?: string; errors?: Record<string, string[] | string> | null };
        }) => {
          this.creating.set(false);
          if (isDepotMissing(err as never)) return;
          const fieldErr = err?.errors?.['detail'] ?? err?.error?.errors?.['detail'];
          if (fieldErr) {
            this.createError.set(Array.isArray(fieldErr) ? String(fieldErr[0]) : String(fieldErr));
            return;
          }
          this.createError.set(
            err?.message ?? err?.error?.message ?? 'Impossible de créer l\'inventaire.',
          );
        },
      });
  }

  private fetchInventories(): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);

    this.invApi
      .listInventories(
        {
          status: this.statusFilter() || undefined,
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
              : err?.message ?? err?.error?.message ?? 'Impossible de charger les inventaires.',
          );
        },
      });
  }
}