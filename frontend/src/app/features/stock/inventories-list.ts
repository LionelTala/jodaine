import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { CatalogApiService, CategoryItem } from '../../core/catalog/catalog.api';
import {
  InventoriesApiService,
  InventoryItem,
  InventoryStatus,
  InventoryStatusFilter,
  InventoryUserRef,
} from '../../core/stock/inventories.api';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';

function statusLabelDefault(status: InventoryStatus): string {
  switch (status) {
    case 'DRAFT':
      return 'Brouillon';
    case 'IN_PROGRESS':
      return 'En cours';
    case 'TO_VALIDATE':
      return 'À valider';
    case 'VALIDATED':
      return 'Validé';
    case 'CANCELLED':
      return 'Annulé';
  }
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

function formatUserName(u: InventoryUserRef | null | undefined): string {
  if (!u) return '—';
  return (u.display_name || u.username || '').trim() || '—';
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
          <button actions type="button" class="btn-primary" (click)="openCreateModal()">
            Nouvel inventaire
          </button>
        }
      </app-page-header>

      <div class="filters-card">
        <div class="field max-w-sm">
          <label class="label" for="inv-status-filter">Statut</label>
          <select
            id="inv-status-filter"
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

      @if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      }

      @if (loading()) {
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
                  <th>Périmètre</th>
                  <th>Statut</th>
                  <th>Progression</th>
                  <th>Écarts</th>
                  <th>Créé par</th>
                  <th>Date</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                @for (inv of items(); track inv.id) {
                  <tr>
                    <td class="ref-cell">{{ inv.reference }}</td>
                    <td>{{ scopeLabel(inv) }}</td>
                    <td>
                      <span class="status-pill" [class]="'st-' + inv.status">
                        {{ inv.status_label || statusDefault(inv.status) }}
                      </span>
                    </td>
                    <td>{{ progressionText(inv) }}</td>
                    <td>{{ inv.summary.lines_with_variance }}</td>
                    <td>{{ userName(inv.created_by) }}</td>
                    <td>{{ formatDate(inv.created_at) }}</td>
                    <td>
                      <a class="btn-link" [routerLink]="['/stock/inventaires', inv.id]">
                        Ouvrir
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
                  <div class="ref-cell">{{ inv.reference }}</div>
                  <div class="sub-meta">{{ scopeLabel(inv) }}</div>
                </div>
                <span class="status-pill" [class]="'st-' + inv.status">
                  {{ inv.status_label || statusDefault(inv.status) }}
                </span>
              </div>
              <div class="mobile-card-row">
                <span>Progression :</span>
                <span>{{ progressionText(inv) }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Écarts :</span>
                <span>{{ inv.summary.lines_with_variance }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Créé par :</span>
                <span>{{ userName(inv.created_by) }} · {{ formatDate(inv.created_at) }}</span>
              </div>
              <div class="mobile-card-actions">
                <a class="btn-link" [routerLink]="['/stock/inventaires', inv.id]">Ouvrir</a>
              </div>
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

      @if (createModalOpen()) {
        <app-modal
          title="Nouvel inventaire"
          [open]="true"
          (close)="closeCreateModal()"
        >
          <form class="modal-form" (submit)="submitCreate($event)" novalidate>
            <div class="field">
              <label class="label" for="inv-category">Périmètre</label>
              <select
                id="inv-category"
                class="input"
                [value]="createCategoryId()"
                (change)="createCategoryId.set($any($event.target).value)"
              >
                <option value="">Tous les produits actifs</option>
                @for (cat of categories(); track cat.id) {
                  <option [value]="cat.id">{{ cat.name }}</option>
                }
              </select>
            </div>

            <div class="field">
              <label class="label" for="inv-note">Note (facultative)</label>
              <textarea
                id="inv-note"
                rows="3"
                class="textarea"
                [value]="createNote()"
                (input)="createNote.set($any($event.target).value)"
              ></textarea>
            </div>

            @if (createError()) {
              <div class="alert-error" role="alert">{{ createError() }}</div>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeCreateModal()">
                Annuler
              </button>
              <button type="submit" class="btn-primary" [disabled]="creating()">
                {{ creating() ? 'Création...' : 'Créer' }}
              </button>
            </div>
          </form>
        </app-modal>
      }
    </section>
  `,
  styles: [`
    .inv-list-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .filters-card,
    .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.15rem 1.35rem;
    }

    .max-w-sm {
      max-width: 280px;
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

    .input,
    .textarea {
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

    .table-wrap {
      overflow-x: auto;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;
    }

    .data-table th,
    .data-table td {
      padding: 0.75rem 0.65rem;
      text-align: left;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.86rem;
      vertical-align: middle;
    }

    .data-table th {
      font-size: 0.76rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .ref-cell {
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .sub-meta {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }

    .status-pill {
      display: inline-block;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .st-DRAFT {
      background: #f1f5f9;
      color: #475569;
    }

    .st-IN_PROGRESS {
      background: #dbeafe;
      color: #1d4ed8;
    }

    .st-TO_VALIDATE {
      background: #FFF4D6;
      color: #8A5A00;
    }

    .st-VALIDATED {
      background: #e6f6ec;
      color: #166534;
    }

    .st-CANCELLED {
      background: #f1f5f9;
      color: #64748b;
      text-decoration: line-through;
    }

    .btn-link {
      padding: 0.35rem 0.7rem;
      border-radius: 7px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.82rem;
      font-weight: 600;
      text-decoration: none;
      display: inline-block;
    }

    .btn-primary {
      padding: 0.55rem 1.15rem;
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

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
    }

    .muted-text,
    .empty-text {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-muted, #5b6b82);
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

    .modal-form {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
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
      gap: 0.45rem;
    }

    .mobile-card-top,
    .mobile-card-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.84rem;
    }

    .mobile-card-actions {
      display: flex;
      justify-content: flex-end;
    }

    .mobile-only {
      display: none;
    }

    @media (max-width: 767px) {
      .desktop-only {
        display: none;
      }

      .mobile-only {
        display: flex;
      }
    }
  `],
})
export class InventoriesListComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly invApi = inject(InventoriesApiService);
  private readonly catalogApi = inject(CatalogApiService);
  private readonly toast = inject(ToastService);

  protected readonly statusDefault = statusLabelDefault;
  protected readonly formatDate = formatDateFr;
  protected readonly userName = formatUserName;
  protected readonly canStart = computed(() =>
    this.auth.hasPermission('stock.inventory_start'),
  );

  protected readonly statusFilter = signal<InventoryStatusFilter>('');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);

  protected readonly items = signal<InventoryItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly categories = signal<CategoryItem[]>([]);
  protected readonly createModalOpen = signal<boolean>(false);
  protected readonly createCategoryId = signal<string>('');
  protected readonly createNote = signal<string>('');
  protected readonly creating = signal<boolean>(false);
  protected readonly createError = signal<string | null>(null);

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

  private querySub?: Subscription;

  ngOnInit(): void {
    this.catalogApi.listCategories({ is_active: 'true' }).subscribe({
      next: (cats) => this.categories.set(cats ?? []),
    });

    this.querySub = this.route.queryParamMap.subscribe((params) => {
      const rawSt = (params.get('status') ?? '') as InventoryStatusFilter;
      const valid: InventoryStatusFilter[] = [
        '',
        'DRAFT',
        'IN_PROGRESS',
        'TO_VALIDATE',
        'VALIDATED',
        'CANCELLED',
      ];
      const st = valid.includes(rawSt) ? rawSt : '';
      const parsedPage = Number(params.get('page') ?? '1');
      const pageNum = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

      this.statusFilter.set(st);
      this.page.set(pageNum);
      this.fetchInventories();
    });
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
  }

  protected fetchInventories(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.invApi
      .listInventories({
        status: this.statusFilter(),
        page: this.page(),
        page_size: this.pageSize(),
      })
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
            err?.message ?? err?.error?.message ?? 'Impossible de charger les inventaires.',
          );
        },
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
      replaceUrl: true,
    });
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: targetPage > 1 ? String(targetPage) : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected scopeLabel(inv: InventoryItem): string {
    return inv.category?.name ? inv.category.name : 'Tous les produits actifs';
  }

  protected progressionText(inv: InventoryItem): string {
    const s = inv.summary;
    const activeTotal = Math.max(0, (s?.lines_total ?? 0) - (s?.lines_excluded ?? 0));
    const counted = s?.lines_counted ?? 0;
    return `${counted}/${activeTotal} lignes comptées`;
  }

  protected openCreateModal(): void {
    this.createCategoryId.set('');
    this.createNote.set('');
    this.createError.set(null);
    this.createModalOpen.set(true);
  }

  protected closeCreateModal(): void {
    if (this.creating()) return;
    this.createModalOpen.set(false);
  }

  protected submitCreate(event: Event): void {
    event.preventDefault();
    if (this.creating()) return;

    this.creating.set(true);
    this.createError.set(null);

    const catRaw = this.createCategoryId().trim();
    const categoryVal = catRaw
      ? /^\d+$/.test(catRaw)
        ? Number(catRaw)
        : catRaw
      : null;
    const noteVal = this.createNote().trim();

    this.invApi
      .createInventory({
        category: categoryVal,
        note: noteVal || undefined,
      })
      .subscribe({
        next: (created) => {
          this.creating.set(false);
          this.createModalOpen.set(false);
          this.toast.success('Inventaire créé.');
          void this.router.navigate(['/stock/inventaires', created.id]);
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.creating.set(false);
          this.createError.set(
            err?.message ?? err?.error?.message ?? "Impossible de créer l'inventaire.",
          );
        },
      });
  }
}
