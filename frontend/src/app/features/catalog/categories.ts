import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  CatalogService,
  CategoryItem,
  PackagingType,
  isDepotMissing,
} from '../../core/catalog/catalog.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ApiError } from '../../core/models/api-error.model';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';

type StatusFilterValue = '' | 'true' | 'false';

const CODE_REGEX = /^[A-Z]{2,4}$/;

@Component({
  selector: 'app-catalog-categories',
  imports: [ReactiveFormsModule, PageHeaderComponent, ModalComponent],
  template: `
    <div class="categories-page">
      <app-page-header
        title="Catégories"
        subtitle="Les catégories définissent les règles de conditionnement et de vente de vos produits."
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
            <span>Nouvelle catégorie</span>
          </button>
        }
      </app-page-header>

      <section class="toolbar" aria-label="Filtres des catégories">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="category-depot" class="field-label">Dépôt</label>
            <select
              id="category-depot"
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

        <div class="filter-field">
          <label for="category-status" class="field-label">Statut</label>
          <select
            id="category-status"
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
        <div class="state-card" role="status">Chargement des catégories…</div>
      } @else if (loadError(); as errMsg) {
        <div class="state-card state-card--error" role="alert">{{ errMsg }}</div>
      } @else if (categories().length === 0) {
        <div class="state-card">Aucune catégorie.</div>
      } @else {
        <div class="table-card desktop-only">
          <table class="data-table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Code</th>
                <th>Conditionnement</th>
                <th>Statut</th>
                <th>Produits</th>
                <th>Sous-catégories</th>
                @if (canManage()) {
                  <th class="col-actions">Actions</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (cat of categories(); track cat.id) {
                <tr>
                  <td class="cat-name">{{ cat.name }}</td>
                  <td>
                    <span class="code-pill">{{ cat.code }}</span>
                  </td>
                  <td>
                    <div class="pack-cell">
                      <span class="pack-label">{{ packagingTitle(cat.packaging_type) }}</span>
                      <span class="pack-desc">{{ packagingDescription(cat.packaging_type) }}</span>
                    </div>
                  </td>
                  <td>
                    <span
                      class="status-badge"
                      [class.status-badge--active]="cat.is_active"
                      [class.status-badge--inactive]="!cat.is_active"
                    >
                      {{ cat.is_active ? 'Actif' : 'Inactif' }}
                    </span>
                  </td>
                  <td>{{ cat.product_count }}</td>
                  <td>{{ cat.subcategory_count }}</td>
                  @if (canManage()) {
                    <td class="col-actions">
                      <div class="row-actions">
                        <button
                          type="button"
                          class="btn-secondary btn-sm"
                          (click)="openEditModal(cat)"
                        >
                          Modifier
                        </button>
                        @if (cat.is_active) {
                          <button
                            type="button"
                            class="btn-danger-outline btn-sm"
                            [disabled]="togglingId() === cat.id"
                            (click)="requestDeactivate(cat)"
                          >
                            Désactiver
                          </button>
                        } @else {
                          <button
                            type="button"
                            class="btn-success-outline btn-sm"
                            [disabled]="togglingId() === cat.id"
                            (click)="activateCategory(cat)"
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
          @for (cat of categories(); track cat.id) {
            <article class="cat-card">
              <div class="cat-card__top">
                <div>
                  <h2 class="cat-card__title">{{ cat.name }}</h2>
                  <span class="code-pill">{{ cat.code }}</span>
                </div>
                <span
                  class="status-badge"
                  [class.status-badge--active]="cat.is_active"
                  [class.status-badge--inactive]="!cat.is_active"
                >
                  {{ cat.is_active ? 'Actif' : 'Inactif' }}
                </span>
              </div>
              <p class="cat-card__pack">
                <strong>{{ packagingTitle(cat.packaging_type) }} :</strong>
                {{ packagingDescription(cat.packaging_type) }}
              </p>
              <p class="cat-card__meta">
                Produits : {{ cat.product_count }} · Sous-catégories : {{ cat.subcategory_count }}
              </p>
              @if (canManage()) {
                <div class="row-actions">
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    (click)="openEditModal(cat)"
                  >
                    Modifier
                  </button>
                  @if (cat.is_active) {
                    <button
                      type="button"
                      class="btn-danger-outline btn-sm"
                      [disabled]="togglingId() === cat.id"
                      (click)="requestDeactivate(cat)"
                    >
                      Désactiver
                    </button>
                  } @else {
                    <button
                      type="button"
                      class="btn-success-outline btn-sm"
                      [disabled]="togglingId() === cat.id"
                      (click)="activateCategory(cat)"
                    >
                      Activer
                    </button>
                  }
                </div>
              }
            </article>
          }
        </div>
      }

      <app-modal
        [open]="createModalOpen()"
        title="Nouvelle catégorie"
        (closed)="closeCreateModal()"
      >
        <form [formGroup]="createForm" (ngSubmit)="submitCreate()" novalidate>
          <div class="form-field">
            <label for="cat-create-name" class="field-label">Nom de la catégorie</label>
            <input
              id="cat-create-name"
              type="text"
              class="field-input"
              formControlName="name"
              placeholder="Ex. Bières"
            />
            @if (createNameError(); as err) {
              <p class="field-error" role="alert">{{ err }}</p>
            }
          </div>

          <div class="form-field">
            <label for="cat-create-code" class="field-label">Code</label>
            <input
              id="cat-create-code"
              type="text"
              maxlength="4"
              class="field-input code-input"
              formControlName="code"
              placeholder="Ex. BIE"
              (input)="onCodeInput($event)"
            />
            <p class="field-help">
              Sert à générer les références des produits (par exemple BIE-0001). Il ne pourra plus
              être modifié.
            </p>
            @if (createCodeError(); as err) {
              <p class="field-error" role="alert">{{ err }}</p>
            }
          </div>

          <div class="form-field">
            <label for="cat-create-packaging" class="field-label">Type de conditionnement</label>
            <select
              id="cat-create-packaging"
              class="field-select"
              formControlName="packaging_type"
            >
              <option value="CRATE">Casier</option>
              <option value="CARTON">Carton</option>
            </select>
            <p class="field-help">
              Casier : vente au casier, au demi-casier et à la bouteille. Carton : vente au carton
              et à la bouteille. Le type ne pourra plus être modifié.
            </p>
            @if (createPackagingError(); as err) {
              <p class="field-error" role="alert">{{ err }}</p>
            }
          </div>

          <div footer class="modal-actions">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="submitting()"
              (click)="closeCreateModal()"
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
        [open]="editingCategory() !== null"
        title="Modifier la catégorie"
        (closed)="closeEditModal()"
      >
        @if (editingCategory(); as currentCat) {
          <form [formGroup]="editForm" (ngSubmit)="submitEdit()" novalidate>
            <div class="form-field">
              <label for="cat-edit-name" class="field-label">Nom de la catégorie</label>
              <input
                id="cat-edit-name"
                type="text"
                class="field-input"
                formControlName="name"
              />
              @if (editNameError(); as err) {
                <p class="field-error" role="alert">{{ err }}</p>
              }
            </div>

            <div class="form-field">
              <span class="field-label">Code</span>
              <div class="locked-box" aria-disabled="true">
                <span class="code-pill">{{ currentCat.code }}</span>
                <span class="locked-tag">Non modifiable</span>
              </div>
            </div>

            <div class="form-field">
              <span class="field-label">Type de conditionnement</span>
              <div class="locked-box locked-box--col" aria-disabled="true">
                <div class="locked-row">
                  <span class="pack-label">{{ packagingTitle(currentCat.packaging_type) }}</span>
                  <span class="locked-tag">Non modifiable</span>
                </div>
                <span class="pack-desc">{{ packagingDescription(currentCat.packaging_type) }}</span>
              </div>
            </div>

            <div footer class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                [disabled]="submitting()"
                (click)="closeEditModal()"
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
        }
      </app-modal>

      <app-modal
        [open]="pendingDeactivate() !== null"
        title="Désactiver cette catégorie ?"
        (closed)="cancelDeactivate()"
      >
        <p class="confirm-text">
          Désactiver cette catégorie ? Les produits existants restent visibles, mais aucun nouveau
          produit ne pourra y être créé.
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
    .categories-page {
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

    .filter-field {
      flex: 0 1 14rem;
      min-width: 11rem;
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

    .form-field {
      margin-bottom: 1rem;
    }

    .form-field:last-child {
      margin-bottom: 0;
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

    .code-input {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }

    .field-input:focus,
    .field-select:focus {
      outline: none;
      border-color: var(--jd-blue);
      box-shadow: 0 0 0 3px rgba(11, 74, 148, 0.14);
    }

    .field-help {
      margin: 0.35rem 0 0;
      font-size: 0.8rem;
      line-height: 1.45;
      color: var(--jd-muted);
    }

    .field-error {
      margin: 0.35rem 0 0;
      font-size: 0.8rem;
      color: #b91c1c;
    }

    .locked-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      background: #f8fafd;
      border: 1px solid var(--jd-border);
      border-radius: 8px;
      padding: 0.55rem 0.75rem;
      color: var(--jd-muted);
    }

    .locked-box--col {
      flex-direction: column;
      align-items: stretch;
    }

    .locked-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .locked-tag {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--jd-muted);
      background: #e2e8f0;
      padding: 0.15rem 0.5rem;
      border-radius: 999px;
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

    .cat-name {
      font-weight: 600;
      color: var(--jd-navy);
    }

    .code-pill {
      display: inline-block;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.8rem;
      font-weight: 700;
      letter-spacing: 0.05em;
      padding: 0.2rem 0.55rem;
      border-radius: 6px;
      background: rgba(11, 74, 148, 0.1);
      color: var(--jd-blue);
    }

    .pack-cell {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }

    .pack-label {
      font-weight: 600;
      color: var(--jd-text);
      font-size: 0.88rem;
    }

    .pack-desc {
      font-size: 0.8rem;
      color: var(--jd-muted);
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

    .cat-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1rem;
      box-shadow: 0 6px 18px -12px rgba(10, 42, 102, 0.1);
    }

    .cat-card__top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .cat-card__title {
      margin: 0 0 0.3rem;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy);
    }

    .cat-card__pack {
      margin: 0.65rem 0 0.35rem;
      font-size: 0.85rem;
      color: var(--jd-text);
    }

    .cat-card__meta {
      margin: 0 0 0.85rem;
      font-size: 0.83rem;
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
export class CategoriesComponent implements OnInit, OnDestroy {
  private readonly catalogApi = inject(CatalogService);
  protected readonly auth = inject(AuthService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  private readonly destroy$ = new Subject<void>();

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

  protected readonly categories = signal<CategoryItem[]>([]);
  protected readonly loading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly statusFilter = signal<StatusFilterValue>('');

  protected readonly createModalOpen = signal<boolean>(false);
  protected readonly editingCategory = signal<CategoryItem | null>(null);
  protected readonly submitting = signal<boolean>(false);
  protected readonly serverErrors = signal<Record<string, string>>({});

  protected readonly pendingDeactivate = signal<CategoryItem | null>(null);
  protected readonly togglingId = signal<number | string | null>(null);

  protected readonly createForm = this.fb.group({
    name: ['', [Validators.required]],
    code: ['', [Validators.required, Validators.pattern(CODE_REGEX)]],
    packaging_type: ['CRATE' as PackagingType, [Validators.required]],
  });

  protected readonly editForm = this.fb.group({
    name: ['', [Validators.required]],
  });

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

      const rawActive = params.get('is_active') ?? '';
      const qActive: StatusFilterValue =
        rawActive === 'true' || rawActive === 'false' ? rawActive : '';
      this.statusFilter.set(qActive);

      if (this.needsDepot()) {
        this.categories.set([]);
        this.loading.set(false);
        this.loadError.set(null);
        return;
      }

      this.loadCategories(qActive);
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
    const select = event.target as HTMLSelectElement;
    const nextStatus = select.value as StatusFilterValue;
    this.statusFilter.set(nextStatus);

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { is_active: nextStatus || null },
      queryParamsHandling: 'merge',
    });
  }

  protected onCodeInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const upper = input.value.toUpperCase();
    if (input.value !== upper) {
      input.value = upper;
    }
    this.createForm.controls.code.setValue(upper, { emitEvent: false });
  }

  protected packagingTitle(type: PackagingType): string {
    return type === 'CRATE' ? 'Casier' : 'Carton';
  }

  protected packagingDescription(type: PackagingType): string {
    return type === 'CRATE'
      ? 'Casier : vente au casier, au demi-casier et à la bouteille'
      : 'Carton : vente au carton et à la bouteille';
  }

  protected openCreateModal(): void {
    if (!this.canManage()) return;
    this.serverErrors.set({});
    this.submitting.set(false);
    this.createForm.reset({
      name: '',
      code: '',
      packaging_type: 'CRATE',
    });
    this.createModalOpen.set(true);
  }

  protected closeCreateModal(): void {
    if (this.submitting()) return;
    this.createModalOpen.set(false);
    this.serverErrors.set({});
  }

  protected openEditModal(category: CategoryItem): void {
    if (!this.canManage()) return;
    this.serverErrors.set({});
    this.submitting.set(false);
    this.editingCategory.set(category);
    this.editForm.reset({
      name: category.name,
    });
  }

  protected closeEditModal(): void {
    if (this.submitting()) return;
    this.editingCategory.set(null);
    this.serverErrors.set({});
  }

  protected createNameError(): string | null {
    const srv = this.serverErrors()['name'];
    if (srv) return srv;
    const ctrl = this.createForm.controls.name;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'Le nom de la catégorie est obligatoire.';
    }
    return null;
  }

  protected createCodeError(): string | null {
    const srv = this.serverErrors()['code'];
    if (srv) return srv;
    const ctrl = this.createForm.controls.code;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'Le code est obligatoire.';
    }
    if (ctrl.touched && ctrl.hasError('pattern')) {
      return 'Le code doit contenir entre 2 et 4 lettres majuscules (A-Z).';
    }
    return null;
  }

  protected createPackagingError(): string | null {
    const srv = this.serverErrors()['packaging_type'];
    if (srv) return srv;
    const ctrl = this.createForm.controls.packaging_type;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'Le type de conditionnement est obligatoire.';
    }
    return null;
  }

  protected editNameError(): string | null {
    const srv = this.serverErrors()['name'];
    if (srv) return srv;
    const ctrl = this.editForm.controls.name;
    if (ctrl.touched && ctrl.hasError('required')) {
      return 'Le nom de la catégorie est obligatoire.';
    }
    return null;
  }

  protected submitCreate(): void {
    if (!this.canManage() || this.submitting()) return;

    this.serverErrors.set({});

    const normalizedCode = this.createForm.controls.code.value.trim().toUpperCase();
    this.createForm.controls.code.setValue(normalizedCode, { emitEvent: false });

    if (this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      return;
    }

    const raw = this.createForm.getRawValue();
    this.submitting.set(true);

    this.catalogApi
      .createCategory(
        {
          name: raw.name.trim(),
          code: raw.code.trim().toUpperCase(),
          packaging_type: raw.packaging_type,
        },
        this.depotId(),
      )
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.createModalOpen.set(false);
          this.toast.success('Catégorie créée.');
          this.loadCategories(this.statusFilter());
        },
        error: (err: ApiError) => {
          this.submitting.set(false);
          if (isDepotMissing(err)) {
            this.serverErrors.set({});
            return;
          }
          this.applyServerErrors(err);
        },
      });
  }

  protected submitEdit(): void {
    const current = this.editingCategory();
    if (!current || !this.canManage() || this.submitting()) return;

    this.serverErrors.set({});

    if (this.editForm.invalid) {
      this.editForm.markAllAsTouched();
      return;
    }

    const nextName = this.editForm.controls.name.value.trim();
    if (!nextName) {
      this.editForm.controls.name.setValue('');
      this.editForm.controls.name.markAsTouched();
      return;
    }

    this.submitting.set(true);

    this.catalogApi.updateCategory(current.id, { name: nextName }, this.depotId()).subscribe({
      next: () => {
        this.submitting.set(false);
        this.editingCategory.set(null);
        this.toast.success('Catégorie modifiée.');
        this.loadCategories(this.statusFilter());
      },
      error: (err: ApiError) => {
        this.submitting.set(false);
        if (isDepotMissing(err)) {
          this.serverErrors.set({});
          return;
        }
        this.applyServerErrors(err);
      },
    });
  }

  protected requestDeactivate(category: CategoryItem): void {
    if (!this.canManage()) return;
    this.pendingDeactivate.set(category);
  }

  protected cancelDeactivate(): void {
    if (this.togglingId() !== null) return;
    this.pendingDeactivate.set(null);
  }

  protected confirmDeactivate(): void {
    const target = this.pendingDeactivate();
    if (!target || !this.canManage() || this.togglingId() !== null) return;

    this.togglingId.set(target.id);
    this.catalogApi.updateCategory(target.id, { is_active: false }, this.depotId()).subscribe({
      next: () => {
        this.togglingId.set(null);
        this.pendingDeactivate.set(null);
        this.toast.success('Catégorie désactivée.');
        this.loadCategories(this.statusFilter());
      },
      error: () => {
        this.togglingId.set(null);
        this.pendingDeactivate.set(null);
      },
    });
  }

  protected activateCategory(category: CategoryItem): void {
    if (!this.canManage() || this.togglingId() !== null) return;

    this.togglingId.set(category.id);
    this.catalogApi.updateCategory(category.id, { is_active: true }, this.depotId()).subscribe({
      next: () => {
        this.togglingId.set(null);
        this.toast.success('Catégorie activée.');
        this.loadCategories(this.statusFilter());
      },
      error: () => {
        this.togglingId.set(null);
      },
    });
  }

  private applyServerErrors(err: ApiError): void {
    if (!err.errors) return;
    const mapped: Record<string, string> = {};
    for (const [key, messages] of Object.entries(err.errors)) {
      if (Array.isArray(messages) && messages.length > 0) {
        mapped[key] = messages[0];
      }
    }
    this.serverErrors.set(mapped);
  }

  private loadCategories(isActive: StatusFilterValue): void {
    if (this.needsDepot()) return;

    this.loading.set(true);
    this.loadError.set(null);

    this.catalogApi.listCategories({ is_active: isActive }, this.depotId()).subscribe({
      next: (list) => {
        this.categories.set(Array.isArray(list) ? list : []);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.categories.set([]);
        this.loading.set(false);
        this.loadError.set(
          isDepotMissing(err)
            ? 'Veuillez sélectionner un dépôt pour afficher les données.'
            : err.message || 'Impossible de charger les catégories.',
        );
      },
    });
  }
}