import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Subject, Subscription, debounceTime } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  CatalogProductSearchItem,
  EmptiesApiService,
  EmptyContainerItem,
} from '../../core/stock/empties.api';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { EmptiesShellHeaderComponent } from './empties-parts';

@Component({
  selector: 'app-empties-containers',
  imports: [EmptiesShellHeaderComponent, ModalComponent],
  template: `
    <section class="empties-page">
      <app-empties-shell-header>
        @if (canManage()) {
          <button actions type="button" class="btn-primary" (click)="openCreateModal()">
            Nouveau type de contenant
          </button>
        }
      </app-empties-shell-header>

      <p class="help-banner">
        Regroupez les produits dont les bouteilles vides sont interchangeables (même brasserie, même contenance).
      </p>

      @if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      }

      @if (loading()) {
        <div class="list-card">
          <p class="muted-text">Chargement des types de contenant...</p>
        </div>
      } @else if (containers().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucun type de contenant configuré.</p>
        </div>
      } @else {
        <div class="list-card desktop-only">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Produits regroupés</th>
                  <th>Statut</th>
                  @if (canManage()) {
                    <th>Actions</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (c of containers(); track c.id) {
                  <tr>
                    <td class="container-name">{{ c.name }}</td>
                    <td>
                      @if (c.products.length === 0) {
                        <span class="muted-text">Aucun produit</span>
                      } @else {
                        <div class="chips-row">
                          @for (prod of c.products; track prod.id) {
                            <span class="prod-chip">{{ prod.name }}</span>
                          }
                        </div>
                      }
                    </td>
                    <td>
                      <span
                        class="status-pill"
                        [class.is-active]="c.is_active"
                        [class.is-inactive]="!c.is_active"
                      >
                        {{ c.is_active ? 'Actif' : 'Inactif' }}
                      </span>
                    </td>
                    @if (canManage()) {
                      <td>
                        <div class="row-actions">
                          <button type="button" class="btn-sm" (click)="openRenameModal(c)">
                            Renommer
                          </button>
                          <button type="button" class="btn-sm" (click)="openAssignModal(c)">
                            Regrouper des produits
                          </button>
                          @if (c.is_active) {
                            <button type="button" class="btn-sm-danger" (click)="openDeactivateConfirm(c)">
                              Désactiver
                            </button>
                          } @else {
                            <button type="button" class="btn-sm" (click)="toggleActive(c, true)">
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
        </div>

        <div class="cards-list mobile-only">
          @for (c of containers(); track c.id) {
            <article class="mobile-card">
              <div class="mobile-card-top">
                <strong class="container-name">{{ c.name }}</strong>
                <span
                  class="status-pill"
                  [class.is-active]="c.is_active"
                  [class.is-inactive]="!c.is_active"
                >
                  {{ c.is_active ? 'Actif' : 'Inactif' }}
                </span>
              </div>
              <div class="chips-row">
                @for (prod of c.products; track prod.id) {
                  <span class="prod-chip">{{ prod.name }}</span>
                }
              </div>
              @if (canManage()) {
                <div class="row-actions">
                  <button type="button" class="btn-sm" (click)="openRenameModal(c)">
                    Renommer
                  </button>
                  <button type="button" class="btn-sm" (click)="openAssignModal(c)">
                    Regrouper des produits
                  </button>
                  @if (c.is_active) {
                    <button type="button" class="btn-sm-danger" (click)="openDeactivateConfirm(c)">
                      Désactiver
                    </button>
                  } @else {
                    <button type="button" class="btn-sm" (click)="toggleActive(c, true)">
                      Activer
                    </button>
                  }
                </div>
              }
            </article>
          }
        </div>
      }

      @if (createModalOpen()) {
        <app-modal
          title="Nouveau type de contenant"
          [open]="true"
          (close)="closeCreateModal()"
        >
          <form class="modal-form" (submit)="submitCreate($event)" novalidate>
            <div class="field">
              <label class="label" for="container-create-name">Nom*</label>
              <input
                id="container-create-name"
                type="text"
                class="input"
                [value]="createName()"
                (input)="createName.set($any($event.target).value)"
              />
              @if (createError()) {
                <p class="field-error" role="alert">{{ createError() }}</p>
              }
            </div>
            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeCreateModal()">
                Annuler
              </button>
              <button type="submit" class="btn-primary" [disabled]="savingCreate()">
                {{ savingCreate() ? 'Création...' : 'Créer' }}
              </button>
            </div>
          </form>
        </app-modal>
      }

      @if (renamingContainer(); as ren) {
        <app-modal
          [title]="'Renommer — ' + ren.name"
          [open]="true"
          (close)="closeRenameModal()"
        >
          <form class="modal-form" (submit)="submitRename($event)" novalidate>
            <div class="field">
              <label class="label" for="container-rename-name">Nouveau nom*</label>
              <input
                id="container-rename-name"
                type="text"
                class="input"
                [value]="renameName()"
                (input)="renameName.set($any($event.target).value)"
              />
              @if (renameError()) {
                <p class="field-error" role="alert">{{ renameError() }}</p>
              }
            </div>
            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeRenameModal()">
                Annuler
              </button>
              <button type="submit" class="btn-primary" [disabled]="savingRename()">
                {{ savingRename() ? 'Enregistrement...' : 'Enregistrer' }}
              </button>
            </div>
          </form>
        </app-modal>
      }

      @if (deactivatingContainer(); as deact) {
        <app-modal
          title="Confirmation de désactivation"
          [open]="true"
          (close)="deactivatingContainer.set(null)"
        >
          <div class="modal-form">
            <p class="muted-text">
              Voulez-vous vraiment désactiver le type de contenant « {{ deact.name }} » ?
            </p>
            <div class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                (click)="deactivatingContainer.set(null)"
              >
                Annuler
              </button>
              <button type="button" class="btn-danger" (click)="confirmDeactivate()">
                Confirmer la désactivation
              </button>
            </div>
          </div>
        </app-modal>
      }

      @if (assigningContainer(); as asn) {
        <app-modal
          [title]="'Regrouper des produits — ' + asn.name"
          [open]="true"
          (close)="closeAssignModal()"
        >
          <form class="modal-form" (submit)="submitAssign($event)" novalidate>
            <p class="reminder-note">
              Un produit ne peut être regroupé que si son type de contenant actuel n'a encore aucun mouvement.
            </p>

            <div class="field">
              <label class="label" for="assign-product-search">
                Rechercher un produit (au moins 2 caractères)
              </label>
              <input
                id="assign-product-search"
                type="search"
                class="input"
                placeholder="Ex. Castel, 33cl..."
                [value]="productSearch()"
                (input)="onProductSearchInput($event)"
              />
            </div>

            @if (searchingProducts()) {
              <p class="muted-text">Recherche des produits...</p>
            } @else if (productSearch().trim().length >= 2) {
              @if (searchResults().length === 0) {
                <p class="muted-text">Aucun produit éligible (retour exigé) trouvé.</p>
              } @else {
                <div class="product-checklist">
                  @for (prod of searchResults(); track prod.id) {
                    <label class="check-row">
                      <input
                        type="checkbox"
                        [checked]="isProductSelected(prod.id)"
                        (change)="toggleProductSelection(prod)"
                      />
                      <span>{{ prod.name }}</span>
                      @if (prod.reference) {
                        <span class="sub-meta">({{ prod.reference }})</span>
                      }
                    </label>
                  }
                </div>
              }
            }

            @if (selectedProducts().length > 0) {
              <div class="selected-box">
                <span class="label">Produits sélectionnés :</span>
                <div class="chips-row">
                  @for (sp of selectedProducts(); track sp.id) {
                    <span class="prod-chip">{{ sp.name }}</span>
                  }
                </div>
              </div>
            }

            @if (assignGeneralError()) {
              <div class="alert-error" role="alert">{{ assignGeneralError() }}</div>
            }

            @if (assignProductErrors().length > 0) {
              <ul class="product-error-list" role="alert">
                @for (errItem of assignProductErrors(); track $index) {
                  <li>{{ errItem }}</li>
                }
              </ul>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeAssignModal()">
                Annuler
              </button>
              <button type="submit" class="btn-primary" [disabled]="savingAssign()">
                {{ savingAssign() ? 'Enregistrement...' : 'Enregistrer le regroupement' }}
              </button>
            </div>
          </form>
        </app-modal>
      }
    </section>
  `,
  styles: [`
    .empties-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .help-banner {
      margin: 0;
      font-size: 0.86rem;
      color: var(--jd-muted, #5b6b82);
    }

    .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.05rem 1.25rem;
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
      font-size: 0.85rem;
      vertical-align: middle;
    }

    .data-table th {
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .container-name {
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .sub-meta {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }

    .chips-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }

    .prod-chip {
      display: inline-block;
      padding: 0.16rem 0.52rem;
      border-radius: 999px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--jd-text, #1f2a44);
    }

    .status-pill {
      display: inline-block;
      padding: 0.2rem 0.58rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
    }

    .status-pill.is-active {
      background: #e6f6ec;
      color: #166534;
    }

    .status-pill.is-inactive {
      background: #f1f5f9;
      color: #64748b;
    }

    .row-actions {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
    }

    .btn-sm {
      padding: 0.35rem 0.65rem;
      border-radius: 7px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-sm-danger {
      padding: 0.35rem 0.65rem;
      border-radius: 7px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-primary {
      padding: 0.5rem 1.05rem;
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

    .btn-danger {
      padding: 0.5rem 0.95rem;
      border: 1px solid #fecaca;
      border-radius: 8px;
      background: #dc2626;
      color: #ffffff;
      font-weight: 600;
      cursor: pointer;
    }

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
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
      font-family: inherit;
    }

    .reminder-note {
      margin: 0;
      padding: 0.65rem 0.8rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      font-size: 0.82rem;
      color: var(--jd-text, #1f2a44);
    }

    .product-checklist {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      max-height: 200px;
      overflow-y: auto;
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 8px;
      padding: 0.55rem 0.7rem;
    }

    .check-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.85rem;
      cursor: pointer;
    }

    .selected-box {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .alert-error {
      padding: 0.8rem 0.95rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.85rem;
    }

    .product-error-list {
      margin: 0;
      padding: 0.75rem 0.95rem 0.75rem 1.65rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.84rem;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .field-error {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 500;
      color: #b91c1c;
    }

    .muted-text,
    .empty-text {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-muted, #5b6b82);
    }

    .modal-form {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.6rem;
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
      align-items: center;
      gap: 0.5rem;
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
export class EmptiesContainersComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly api = inject(EmptiesApiService);
  private readonly toast = inject(ToastService);

  protected readonly canManage = computed(() =>
    this.auth.hasPermission('stock.empties_manage'),
  );

  protected readonly containers = signal<EmptyContainerItem[]>([]);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly createModalOpen = signal<boolean>(false);
  protected readonly createName = signal<string>('');
  protected readonly createError = signal<string | null>(null);
  protected readonly savingCreate = signal<boolean>(false);

  protected readonly renamingContainer = signal<EmptyContainerItem | null>(null);
  protected readonly renameName = signal<string>('');
  protected readonly renameError = signal<string | null>(null);
  protected readonly savingRename = signal<boolean>(false);

  protected readonly deactivatingContainer = signal<EmptyContainerItem | null>(null);

  protected readonly assigningContainer = signal<EmptyContainerItem | null>(null);
  protected readonly productSearch = signal<string>('');
  protected readonly searchingProducts = signal<boolean>(false);
  protected readonly searchResults = signal<CatalogProductSearchItem[]>([]);
  protected readonly selectedProducts = signal<CatalogProductSearchItem[]>([]);
  protected readonly assignGeneralError = signal<string | null>(null);
  protected readonly assignProductErrors = signal<string[]>([]);
  protected readonly savingAssign = signal<boolean>(false);

  private readonly search$ = new Subject<string>();
  private searchSub?: Subscription;

  ngOnInit(): void {
    this.searchSub = this.search$.pipe(debounceTime(300)).subscribe((q) => {
      const trimmed = q.trim();
      if (trimmed.length < 2) {
        this.searchResults.set([]);
        this.searchingProducts.set(false);
        return;
      }
      this.searchingProducts.set(true);
      this.api.searchReturnableProducts(trimmed).subscribe({
        next: (list) => {
          this.searchResults.set(list ?? []);
          this.searchingProducts.set(false);
        },
        error: () => {
          this.searchingProducts.set(false);
        },
      });
    });

    this.loadContainers();
  }

  ngOnDestroy(): void {
    this.searchSub?.unsubscribe();
  }

  protected loadContainers(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.api.listContainers().subscribe({
      next: (list) => {
        this.containers.set(list ?? []);
        this.loading.set(false);
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.loading.set(false);
        this.errorMsg.set(
          err?.message ?? err?.error?.message ?? 'Impossible de charger les types de contenant.',
        );
      },
    });
  }

  protected openCreateModal(): void {
    this.createName.set('');
    this.createError.set(null);
    this.createModalOpen.set(true);
  }

  protected closeCreateModal(): void {
    if (this.savingCreate()) return;
    this.createModalOpen.set(false);
  }

  protected submitCreate(event: Event): void {
    event.preventDefault();
    if (this.savingCreate()) return;

    const name = this.createName().trim();
    if (!name) {
      this.createError.set('Le nom est obligatoire.');
      return;
    }

    this.createError.set(null);
    this.savingCreate.set(true);
    this.api.createContainer({ name }).subscribe({
      next: () => {
        this.savingCreate.set(false);
        this.createModalOpen.set(false);
        this.toast.success('Type de contenant créé.');
        this.loadContainers();
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.savingCreate.set(false);
        this.createError.set(
          err?.message ?? err?.error?.message ?? 'Impossible de créer le type de contenant.',
        );
      },
    });
  }

  protected openRenameModal(item: EmptyContainerItem): void {
    this.renamingContainer.set(item);
    this.renameName.set(item.name);
    this.renameError.set(null);
  }

  protected closeRenameModal(): void {
    if (this.savingRename()) return;
    this.renamingContainer.set(null);
  }

  protected submitRename(event: Event): void {
    event.preventDefault();
    const item = this.renamingContainer();
    if (!item || this.savingRename()) return;

    const name = this.renameName().trim();
    if (!name) {
      this.renameError.set('Le nom est obligatoire.');
      return;
    }

    this.renameError.set(null);
    this.savingRename.set(true);
    this.api.updateContainer(item.id, { name }).subscribe({
      next: () => {
        this.savingRename.set(false);
        this.renamingContainer.set(null);
        this.toast.success('Type de contenant renommé.');
        this.loadContainers();
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.savingRename.set(false);
        this.renameError.set(
          err?.message ?? err?.error?.message ?? 'Impossible de renommer ce type de contenant.',
        );
      },
    });
  }

  protected openDeactivateConfirm(item: EmptyContainerItem): void {
    this.deactivatingContainer.set(item);
  }

  protected confirmDeactivate(): void {
    const item = this.deactivatingContainer();
    if (!item) return;
    this.deactivatingContainer.set(null);
    this.toggleActive(item, false);
  }

  protected toggleActive(item: EmptyContainerItem, isActive: boolean): void {
    this.api.updateContainer(item.id, { is_active: isActive }).subscribe({
      next: () => {
        this.toast.success(
          isActive ? 'Type de contenant activé.' : 'Type de contenant désactivé.',
        );
        this.loadContainers();
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.errorMsg.set(
          err?.message ?? err?.error?.message ?? 'Impossible de mettre à jour le statut.',
        );
      },
    });
  }

  protected openAssignModal(item: EmptyContainerItem): void {
    this.assigningContainer.set(item);
    this.productSearch.set('');
    this.searchResults.set([]);
    this.selectedProducts.set(
      (item.products ?? []).map((p) => ({
        id: p.id,
        reference: p.reference,
        name: p.name,
        empty_return_required: true,
      })),
    );
    this.assignGeneralError.set(null);
    this.assignProductErrors.set([]);
  }

  protected closeAssignModal(): void {
    if (this.savingAssign()) return;
    this.assigningContainer.set(null);
  }

  protected onProductSearchInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.productSearch.set(val);
    this.search$.next(val);
  }

  protected isProductSelected(id: number | string): boolean {
    return this.selectedProducts().some((p) => String(p.id) === String(id));
  }

  protected toggleProductSelection(prod: CatalogProductSearchItem): void {
    const cur = this.selectedProducts();
    if (cur.some((p) => String(p.id) === String(prod.id))) {
      this.selectedProducts.set(cur.filter((p) => String(p.id) !== String(prod.id)));
    } else {
      this.selectedProducts.set([...cur, prod]);
    }
  }

  protected submitAssign(event: Event): void {
    event.preventDefault();
    const item = this.assigningContainer();
    if (!item || this.savingAssign()) return;

    this.assignGeneralError.set(null);
    this.assignProductErrors.set([]);
    this.savingAssign.set(true);

    const productIds = this.selectedProducts().map((p) => p.id);

    this.api.assignProducts(item.id, { products: productIds }).subscribe({
      next: () => {
        this.savingAssign.set(false);
        this.assigningContainer.set(null);
        this.toast.success('Produits regroupés.');
        this.loadContainers();
      },
      error: (err: {
        message?: string;
        errors?: Record<string, unknown> | null;
        error?: { message?: string; errors?: Record<string, unknown> | null };
      }) => {
        this.savingAssign.set(false);
        this.parseAssignErrors(err);
      },
    });
  }

  private parseAssignErrors(err: unknown): void {
    const root = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
    const nested = (root['error'] && typeof root['error'] === 'object' ? root['error'] : {}) as Record<string, unknown>;
    const candidate =
      (root['errors'] && typeof root['errors'] === 'object' ? root['errors'] : null) ??
      (nested['errors'] && typeof nested['errors'] === 'object' ? nested['errors'] : null) ??
      (root['details'] && typeof root['details'] === 'object' ? root['details'] : null) ??
      (nested['details'] && typeof nested['details'] === 'object' ? nested['details'] : null) ??
      null;
    const rawErrors = candidate as Record<string, unknown> | null;
    const perProduct: string[] = [];

    if (rawErrors && typeof rawErrors === 'object') {
      for (const [key, val] of Object.entries(rawErrors)) {
        if (key === 'products' && val && typeof val === 'object' && !Array.isArray(val)) {
          for (const [prodId, msgVal] of Object.entries(val as Record<string, unknown>)) {
            const matched = this.selectedProducts().find((p) => String(p.id) === String(prodId));
            const label = matched ? matched.name : `Produit #${prodId}`;
            const text = Array.isArray(msgVal) ? msgVal.join(', ') : String(msgVal);
            perProduct.push(`${label} : ${text}`);
          }
        } else if (key === 'products' && Array.isArray(val)) {
          const summaryNames = this.selectedProducts().map((p) => p.name).join(', ');
          for (const entry of val) {
            perProduct.push(summaryNames ? `${summaryNames} : ${String(entry)}` : String(entry));
          }
        } else if (Array.isArray(val)) {
          for (const entry of val) {
            perProduct.push(`${key} : ${String(entry)}`);
          }
        } else if (val) {
          perProduct.push(`${key} : ${String(val)}`);
        }
      }
    }

    this.assignProductErrors.set(perProduct);
    const rootMsg = typeof root['message'] === 'string' ? root['message'] : '';
    const nestedMsg = typeof nested['message'] === 'string' ? nested['message'] : '';
    const mainMsg = rootMsg || nestedMsg;
    if (mainMsg) {
      this.assignGeneralError.set(mainMsg);
    } else if (perProduct.length === 0) {
      this.assignGeneralError.set('Impossible de regrouper les produits sélectionnés.');
    }
  }
}
