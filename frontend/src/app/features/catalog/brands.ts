import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, startWith, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  BrandItem,
  BrandListQuery,
  CatalogService,
  isDepotMissing,
} from '../../core/catalog/catalog.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';

type StatusFilterValue = '' | 'true' | 'false';

interface BrandsViewState {
  brands: BrandItem[];
  totalCount: number;
  page: number;
  loading: boolean;
  error: string | null;
}

const INITIAL_VIEW_STATE: BrandsViewState = {
  brands: [],
  totalCount: 0,
  page: 1,
  loading: true,
  error: null,
};

@Component({
  selector: 'app-catalog-brands',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, PageHeaderComponent, ModalComponent],
  template: `
    <div class="brands-page">
      <app-page-header
        title="Marques"
        subtitle="Gérez les marques de votre catalogue."
      >
        @if (canManage()) {
          <button
            actions
            type="button"
            class="btn-primary"
            (click)="openCreateModal()"
          >
            <svg
              class="btn-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 5V19" />
              <path d="M5 12H19" />
            </svg>
            <span>Nouvelle marque</span>
          </button>
        }
      </app-page-header>

      <section class="toolbar" aria-label="Filtres des marques">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="brand-depot" class="field-label">Dépôt</label>
            <select
              id="brand-depot"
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
          <label for="brand-search" class="field-label">Recherche</label>
          <input
            id="brand-search"
            type="search"
            class="field-input"
            placeholder="Rechercher par nom…"
            [value]="search()"
            (input)="onSearchInput($event)"
          />
        </div>

        <div class="filter-field">
          <label for="brand-status" class="field-label">Statut</label>
          <select
            id="brand-status"
            class="field-select"
            [value]="statusFilter()"
            (change)="onStatusChange($event)"
          >
            <option value="">Toutes</option>
            <option value="true">Actives</option>
            <option value="false">Inactives</option>
          </select>
        </div>
      </section>

      @if (needsDepot()) {
        <div class="state-card" role="status">
          <p class="state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="muted-text">Utilisez le filtre « Dépôt » ci-dessus.</p>
        </div>
      } @else if (loading()) {
        <div class="state-card" role="status">Chargement des marques…</div>
      } @else if (loadError(); as errMsg) {
        <div class="state-card state-card--error" role="alert">{{ errMsg }}</div>
      } @else if (brands().length === 0) {
        <div class="state-card">Aucune marque trouvée.</div>
      } @else {
        <div class="table-card desktop-only">
          <table class="data-table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Statut</th>
                <th>Produits</th>
                @if (canManage()) {
                  <th class="col-actions">Actions</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (brand of brands(); track brand.id) {
                <tr>
                  <td class="brand-name">{{ brand.name }}</td>
                  <td>
                    <span
                      class="status-badge"
                      [class.status-badge--active]="brand.is_active"
                      [class.status-badge--inactive]="!brand.is_active"
                    >
                      {{ brand.is_active ? 'Actif' : 'Inactif' }}
                    </span>
                  </td>
                  <td>{{ brand.product_count }}</td>
                  @if (canManage()) {
                    <td class="col-actions">
                      <div class="row-actions">
                        <button
                          type="button"
                          class="btn-secondary btn-sm"
                          (click)="openEditModal(brand)"
                        >
                          Modifier
                        </button>
                        @if (brand.is_active) {
                          <button
                            type="button"
                            class="btn-danger-outline btn-sm"
                            [disabled]="togglingId() === brand.id"
                            (click)="requestDeactivate(brand)"
                          >
                            Désactiver
                          </button>
                        } @else {
                          <button
                            type="button"
                            class="btn-success-outline btn-sm"
                            [disabled]="togglingId() === brand.id"
                            (click)="activateBrand(brand)"
                          >
                            Activer
                          </button>
                        }
                      </div>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="mobile-cards mobile-only">
          @for (brand of brands(); track brand.id) {
            <article class="brand-card">
              <div class="brand-card__top">
                <h2 class="brand-card__title">{{ brand.name }}</h2>
                <span
                  class="status-badge"
                  [class.status-badge--active]="brand.is_active"
                  [class.status-badge--inactive]="!brand.is_active"
                >
                  {{ brand.is_active ? 'Actif' : 'Inactif' }}
                </span>
              </div>
              <p class="brand-card__meta">Produits rattachés : {{ brand.product_count }}</p>
              @if (canManage()) {
                <div class="row-actions">
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    (click)="openEditModal(brand)"
                  >
                    Modifier
                  </button>
                  @if (brand.is_active) {
                    <button
                      type="button"
                      class="btn-danger-outline btn-sm"
                      [disabled]="togglingId() === brand.id"
                      (click)="requestDeactivate(brand)"
                    >
                      Désactiver
                    </button>
                  } @else {
                    <button
                      type="button"
                      class="btn-success-outline btn-sm"
                      [disabled]="togglingId() === brand.id"
                      (click)="activateBrand(brand)"
                    >
                      Activer
                    </button>
                  }
                </div>
              }
            </article>
          }
        </div>

        <nav class="pagination-bar" aria-label="Pagination des marques">
          <span class="pagination-info">
            Page {{ page() }} sur {{ totalPages() }} · {{ totalCount() }} marque(s)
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
        [open]="formModalOpen()"
        [title]="editingBrand() ? 'Modifier la marque' : 'Nouvelle marque'"
        (closed)="closeFormModal()"
      >
        <form [formGroup]="form" (ngSubmit)="submitForm()" novalidate>
          <div class="form-field">
            <label for="brand-name-input" class="field-label">Nom de la marque</label>
            <input
              id="brand-name-input"
              type="text"
              class="field-input"
              formControlName="name"
              placeholder="Ex. Brasseries du Cameroun"
            />
            @if (nameError(); as err) {
              <p class="field-error" role="alert">{{ err }}</p>
            }
          </div>

          <div footer class="modal-actions">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="submitting()"
              (click)="closeFormModal()"
            >
              Annuler
            </button>
            <button
              type="submit"
              class="btn-primary"
              [disabled]="submitting()"
            >
              {{ submitting() ? 'Enregistrement…' : 'Enregistrer' }}
            </button>
          </div>
        </form>
      </app-modal>

      <app-modal
        [open]="pendingDeactivate() !== null"
        title="Désactiver cette marque ?"
        (closed)="cancelDeactivate()"
      >
        <p class="confirm-text">
          Désactiver cette marque ? Les produits existants restent rattachés à cette marque, mais elle
          ne sera plus proposée pour de nouveaux produits.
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
    .brands-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.9rem 1.1rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1rem 1.2rem;
      box-shadow: 0 6px 20px -12px rgba(10, 42, 102, 0.08);
    }

    .search-field {
      flex: 1 1 15rem;
      min-width: 12rem;
    }

    .filter-field {
      flex: 0 1 12rem;
      min-width: 10rem;
    }

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.42rem 0.65rem;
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
      font-size: 0.82rem;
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
      font-size: 0.9rem;
      padding: 0.55rem 0.75rem;
    }

    .field-input:focus,
    .field-select:focus {
      outline: none;
      border-color: var(--jd-blue);
      box-shadow: 0 0 0 3px rgba(11, 74, 148, 0.14);
    }

    .field-error {
      margin: 0.35rem 0 0;
      font-size: 0.8rem;
      color: #b91c1c;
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
      gap: 0.5rem;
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
      font-size: 0.76rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 0.8rem 1rem;
      border-bottom: 1px solid var(--jd-border);
    }

    .data-table td {
      padding: 0.8rem 1rem;
      border-bottom: 1px solid var(--jd-border);
      font-size: 0.9rem;
      color: var(--jd-text);
      vertical-align: middle;
    }

    .data-table tbody tr:last-child td {
      border-bottom: 0;
    }

    .brand-name {
      font-weight: 600;
      color: var(--jd-navy);
    }

    .col-actions {
      text-align: right;
    }

    .row-actions {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .status-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.2rem 0.65rem;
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

    .btn-icon {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
    }

    .btn-primary,
    .btn-secondary,
    .btn-accent,
    .btn-danger-outline,
    .btn-success-outline {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      border-radius: 8px;
      font-family: inherit;
      font-weight: 600;
      font-size: 0.875rem;
      padding: 0.55rem 1rem;
      cursor: pointer;
      border: 1px solid transparent;
      transition: background-color 150ms ease, border-color 150ms ease;
    }

    .btn-sm {
      padding: 0.38rem 0.72rem;
      font-size: 0.82rem;
    }

    .btn-primary {
      background: var(--jd-blue);
      color: #ffffff;
    }

    .btn-primary:hover:not(:disabled) {
      background: var(--jd-navy);
    }

    .btn-accent {
      background: var(--jd-orange);
      color: #ffffff;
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

    .btn-primary:focus-visible,
    .btn-secondary:focus-visible,
    .btn-accent:focus-visible,
    .btn-danger-outline:focus-visible,
    .btn-success-outline:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 2px;
    }

    .btn-primary:disabled,
    .btn-secondary:disabled,
    .btn-accent:disabled,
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

    .brand-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1rem;
      box-shadow: 0 6px 18px -12px rgba(10, 42, 102, 0.1);
    }

    .brand-card__top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .brand-card__title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy);
    }

    .brand-card__meta {
      margin: 0.45rem 0 0.8rem;
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .desktop-only {
      display: block;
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
export class BrandsComponent implements OnInit, OnDestroy {
  private readonly catalogApi = inject(CatalogService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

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

  protected readonly viewState = signal<BrandsViewState>(INITIAL_VIEW_STATE);
  protected readonly brands = computed(() => this.viewState().brands);
  protected readonly loading = computed(() => this.viewState().loading);
  protected readonly loadError = computed(() => this.viewState().error);
  protected readonly totalCount = computed(() => this.viewState().totalCount);
  protected readonly page = computed(() => this.viewState().page);

  protected readonly pageSize = signal<number>(10);
  protected readonly search = signal<string>('');
  protected readonly statusFilter = signal<StatusFilterValue>('');

  protected readonly formModalOpen = signal<boolean>(false);
  protected readonly editingBrand = signal<BrandItem | null>(null);
  protected readonly submitting = signal<boolean>(false);
  protected readonly serverNameError = signal<string | null>(null);

  protected readonly pendingDeactivate = signal<BrandItem | null>(null);
  protected readonly togglingId = signal<number | string | null>(null);

  protected readonly form = this.fb.group({
    name: ['', [Validators.required]],
  });

  private readonly formStatus = toSignal(
    this.form.statusChanges.pipe(startWith(this.form.status)),
    { initialValue: this.form.status },
  );
  private readonly formTouched = signal<boolean>(false);

  protected readonly nameError = computed<string | null>(() => {
    this.formStatus();
    this.formTouched();
    const srv = this.serverNameError();
    if (srv) return srv;
    const ctrl = this.form.controls.name;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'Le nom de la marque est obligatoire.';
    }
    return null;
  });

  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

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
        this.search.set(term);
        this.syncQuery({ page: 1 });
      });

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);

      const qSearch = params.get('search') ?? '';
      const rawActive = params.get('is_active') ?? '';
      const qActive: StatusFilterValue =
        rawActive === 'true' || rawActive === 'false' ? rawActive : '';
      const parsedPage = Number.parseInt(params.get('page') ?? '1', 10);
      const qPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

      this.search.set(qSearch);
      this.statusFilter.set(qActive);

      // Si ADMIN sans ?depot -> on n'appelle PAS l'API (needsDepot() === true).
      if (this.needsDepot()) {
        this.viewState.set({
          brands: [],
          totalCount: 0,
          page: 1,
          loading: false,
          error: null,
        });
        return;
      }

      this.loadBrands({
        search: qSearch,
        is_active: qActive,
        page: qPage,
        page_size: this.pageSize(),
      });
    });

    this.form.statusChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.formTouched.set(this.form.controls.name.touched));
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
    this.syncQuery({ page: 1, depot: valid });
  }

  protected onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.searchInput$.next(input.value);
  }

  protected onStatusChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.statusFilter.set(select.value as StatusFilterValue);
    this.syncQuery({ page: 1 });
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.syncQuery({ page: nextPage });
  }

  protected openCreateModal(): void {
    if (!this.canManage()) return;
    this.editingBrand.set(null);
    this.serverNameError.set(null);
    this.submitting.set(false);
    this.form.reset({ name: '' });
    this.formTouched.set(false);
    this.formModalOpen.set(true);
  }

  protected openEditModal(brand: BrandItem): void {
    if (!this.canManage()) return;
    this.editingBrand.set(brand);
    this.serverNameError.set(null);
    this.submitting.set(false);
    this.form.reset({ name: brand.name });
    this.formTouched.set(false);
    this.formModalOpen.set(true);
  }

  protected closeFormModal(): void {
    if (this.submitting()) return;
    this.formModalOpen.set(false);
    this.editingBrand.set(null);
    this.serverNameError.set(null);
  }

  protected submitForm(): void {
    if (!this.canManage() || this.submitting()) return;

    this.serverNameError.set(null);

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.formTouched.set(true);
      return;
    }

    const trimmedName = this.form.controls.name.value.trim();
    if (!trimmedName) {
      this.form.controls.name.setValue('');
      this.form.controls.name.markAsTouched();
      this.formTouched.set(true);
      return;
    }

    this.submitting.set(true);
    const editing = this.editingBrand();
    const currentDepotId = this.depotId();

    const req$ = editing
      ? this.catalogApi.updateBrand(editing.id, { name: trimmedName }, currentDepotId)
      : this.catalogApi.createBrand({ name: trimmedName }, currentDepotId);

    req$.subscribe({
      next: () => {
        this.submitting.set(false);
        this.formModalOpen.set(false);
        this.editingBrand.set(null);
        this.toast.success(editing ? 'Marque modifiée.' : 'Marque créée.');
        this.reloadCurrent();
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        if (isDepotMissing(err)) {
          this.serverNameError.set(null);
          return;
        }
        const fieldErr = err.errors?.['name']?.[0];
        if (fieldErr) {
          this.serverNameError.set(fieldErr);
        }
      },
    });
  }

  protected requestDeactivate(brand: BrandItem): void {
    if (!this.canManage()) return;
    this.pendingDeactivate.set(brand);
  }

  protected cancelDeactivate(): void {
    if (this.togglingId() !== null) return;
    this.pendingDeactivate.set(null);
  }

  protected confirmDeactivate(): void {
    const target = this.pendingDeactivate();
    if (!target || !this.canManage() || this.togglingId() !== null) return;

    this.togglingId.set(target.id);
    this.catalogApi.updateBrand(target.id, { is_active: false }, this.depotId()).subscribe({
      next: () => {
        this.togglingId.set(null);
        this.pendingDeactivate.set(null);
        this.toast.success('Marque désactivée.');
        this.reloadCurrent();
      },
      error: () => {
        this.togglingId.set(null);
        this.pendingDeactivate.set(null);
      },
    });
  }

  protected activateBrand(brand: BrandItem): void {
    if (!this.canManage() || this.togglingId() !== null) return;

    this.togglingId.set(brand.id);
    this.catalogApi.updateBrand(brand.id, { is_active: true }, this.depotId()).subscribe({
      next: () => {
        this.togglingId.set(null);
        this.toast.success('Marque activée.');
        this.reloadCurrent();
      },
      error: () => {
        this.togglingId.set(null);
      },
    });
  }

  private syncQuery(overrides: { page?: number; depot?: number | null } = {}): void {
    const nextPage = overrides.page ?? this.page();
    const depotValue =
      overrides.depot !== undefined ? overrides.depot : this.depotId();
    const queryParams: Record<string, string | number | null> = {
      search: this.search() || null,
      is_active: this.statusFilter() || null,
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
    this.loadBrands({
      search: this.search(),
      is_active: this.statusFilter(),
      page: this.page(),
      page_size: this.pageSize(),
    });
  }

  private loadBrands(query: BrandListQuery): void {
    if (this.needsDepot()) return;

    this.viewState.update((s) => ({ ...s, loading: true, error: null }));

    this.catalogApi
      .listBrands(query, this.depotId())
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.viewState.set({
            brands: res.results ?? [],
            totalCount: res.count ?? 0,
            page: res.page || query.page || 1,
            loading: false,
            error: null,
          });
        },
        error: (err: ApiError) => {
          this.viewState.update((s) => ({
            ...s,
            loading: false,
            error: isDepotMissing(err)
              ? 'Veuillez sélectionner un dépôt pour afficher les données.'
              : err.message || 'Impossible de charger les marques.',
          }));
        },
      });
  }
}