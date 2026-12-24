import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, Subscription, debounceTime, of, switchMap, tap } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  BrandItem,
  CatalogService,
  CategoryItem,
  PackagingType,
  ProductDetail,
  SubcategoryPreviewResponse,
  UpdateProductPayload,
  isDepotMissing,
} from '../../core/catalog/catalog.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { NavigationService } from '../../core/navigation/navigation.service';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';

interface ApiErrorLike {
  message?: string;
  errors?: Record<string, string[] | string> | null;
  error?: {
    message?: string;
    errors?: Record<string, string[] | string> | null;
  };
  status?: number;
}

type FieldKey =
  | 'name'
  | 'brand'
  | 'volume_cl'
  | 'category'
  | 'packaging_type'
  | 'units_per_pack'
  | 'purchase_price_pack'
  | 'sale_price_pack'
  | 'sale_price_half_pack'
  | 'sale_price_unit'
  | 'empty_return_required'
  | 'is_active'
  | 'change_note';

function formatThousands(val: number): string {
  const n = Math.trunc(val);
  if (!Number.isFinite(n)) return '';
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function parseStrictPositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

function coerceId(raw: string): number | string {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isSafeInteger(num)) return num;
  }
  return trimmed;
}

/**
 * Extrait un ID (number | string) d'une valeur qui pourrait être :
 *   - un number ou string direct (ID brut)
 *   - un objet { id: number | string, ... } (référence dénormalisée)
 *   - null / undefined
 */
function toId(val: unknown): number | string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' || typeof val === 'string') return val;
  if (typeof val === 'object' && 'id' in val) {
    const id = (val as { id: unknown }).id;
    if (typeof id === 'number' || typeof id === 'string') return id;
  }
  return null;
}

@Component({
  selector: 'app-product-form',
  imports: [PageHeaderComponent],
  template: `
    <section class="product-form-page">
      <app-page-header
        [title]="pageTitle()"
        [subtitle]="isEditMode() ? '' : 'Renseignez le produit et ses prix : ils sont tous obligatoires.'"
      >
        <div actions class="depot-slot">
          @if (isEditMode()) {
            @if (auth.user()?.depot; as empDepot) {
              <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
            } @else if (existingProduct()?.depot; as prodDepot) {
              <span class="depot-badge" title="Dépôt du produit">
                {{ prodDepot.code }} — {{ prodDepot.name }}
              </span>
            }
          } @else if (showDepotSelector()) {
            <label for="form-depot" class="depot-label">Dépôt</label>
            <select
              id="form-depot"
              class="depot-select"
              [value]="depotId() ?? ''"
              (change)="onDepotChange($event)"
            >
              <option value="">— Sélectionner —</option>
              @for (d of depots(); track d.id) {
                <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
              }
            </select>
          } @else if (auth.user()?.depot; as empDepot) {
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          }
        </div>
      </app-page-header>

      @if (needsDepot()) {
        <div class="card-section">
          <p class="muted-text" role="status">
            Veuillez sélectionner un dépôt pour accéder au formulaire.
          </p>
        </div>
      } @else if (!canManage()) {
        <div class="alert-error" role="alert">
          Vous ne disposez pas de la permission requise (products.manage) pour accéder à ce formulaire.
        </div>
      } @else if (loadingInitial()) {
        <div class="card-section">
          <p class="muted-text">Chargement des données du produit...</p>
        </div>
      } @else if (loadError()) {
        <div class="alert-error" role="alert">{{ loadError() }}</div>
      } @else {
        @if (generalError()) {
          <div class="alert-error" role="alert">{{ generalError() }}</div>
        }

        <form class="form-layout" (submit)="onSubmit($event)" novalidate>
          <!-- Carte 1 : Identification -->
          <div class="card-section">
            <h2 class="section-title">Identification</h2>
            <div class="grid-2">
              <div class="field">
                <label class="label" for="prod-name">Nom *</label>
                <input
                  id="prod-name"
                  type="text"
                  class="input"
                  [value]="nameInput()"
                  (input)="onNameInput($event)"
                  (blur)="onFieldBlur('name')"
                />
                @if (fieldError('name')) {
                  <p class="field-error" role="alert">{{ fieldError('name') }}</p>
                }
              </div>

              <div class="field">
                <label class="label" for="prod-brand">Marque *</label>
                <select
                  id="prod-brand"
                  class="input"
                  (change)="onBrandChange($event)"
                  (blur)="onFieldBlur('brand')"
                >
                  <option value="" [selected]="!brandId()">Sélectionner une marque</option>
                  @for (b of selectableBrands(); track b.id) {
                    <option [value]="b.id" [selected]="String(b.id) === brandId()">
                      {{ b.name }}{{ b.is_active ? '' : ' (inactive)' }}
                    </option>
                  }
                </select>
                @if (fieldError('brand')) {
                  <p class="field-error" role="alert">{{ fieldError('brand') }}</p>
                }
              </div>

              <div class="field">
                <label class="label" for="prod-category">Catégorie *</label>
                @if (isEditMode()) {
                  <div class="locked-box" id="prod-category">
                    <span>{{ selectedCategory()?.name ?? '—' }}</span>
                    <span class="locked-tag">Non modifiable</span>
                  </div>
                } @else {
                  <select
                    id="prod-category"
                    class="input"
                    (change)="onCategoryChange($event)"
                    (blur)="onFieldBlur('category')"
                  >
                    <option value="" [selected]="!categoryId()">Sélectionner une catégorie</option>
                    @for (c of selectableCategories(); track c.id) {
                      <option [value]="c.id" [selected]="String(c.id) === categoryId()">
                        {{ c.name }}
                      </option>
                    }
                  </select>
                }
                @if (fieldError('category')) {
                  <p class="field-error" role="alert">{{ fieldError('category') }}</p>
                }
              </div>

              <div class="field">
                <label class="label" for="prod-volume">Contenance (cl) *</label>
                <input
                  id="prod-volume"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [value]="volumeInput()"
                  (input)="onVolumeInput($event)"
                  (blur)="onFieldBlur('volume_cl')"
                />
                @if (volumePreview()) {
                  <p class="hint-text">Aperçu : {{ volumePreview() }}</p>
                }
                @if (fieldError('volume_cl')) {
                  <p class="field-error" role="alert">{{ fieldError('volume_cl') }}</p>
                }
              </div>
            </div>
          </div>

          <!-- Carte 2 : Conditionnement -->
          <div class="card-section">
            <h2 class="section-title">Conditionnement</h2>
            <div class="grid-2">
              <div class="field">
                <label class="label" for="prod-packaging">Type de conditionnement *</label>
                @if (!isEditMode() && selectedCategory()?.allow_mixed_packaging) {
                  <select
                    id="prod-packaging"
                    class="input"
                    (change)="onPackagingChange($event)"
                    (blur)="onFieldBlur('packaging_type')"
                  >
                    <option value="CRATE" [selected]="packagingType() === 'CRATE'">Casier</option>
                    <option value="CARTON" [selected]="packagingType() === 'CARTON'">Carton</option>
                  </select>
                } @else {
                  <div class="locked-box" id="prod-packaging">
                    <span>{{ packNounCapitalized() }}</span>
                    @if (isEditMode()) {
                      <span class="locked-tag">Non modifiable</span>
                    }
                  </div>
                }
                @if (fieldError('packaging_type')) {
                  <p class="field-error" role="alert">{{ fieldError('packaging_type') }}</p>
                }
              </div>

              <div class="field">
                <label class="label" for="prod-units">Bouteilles par {{ packNounLower() }} *</label>
                <input
                  id="prod-units"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [disabled]="unitsLocked()"
                  [value]="unitsInput()"
                  (input)="onUnitsInput($event)"
                  (blur)="onFieldBlur('units_per_pack')"
                />
                @if (isCrate()) {
                  <p class="hint-text">Le demi-casier correspond exactement à la moitié.</p>
                }
                @if (fieldError('units_per_pack')) {
                  <p class="field-error" role="alert">{{ fieldError('units_per_pack') }}</p>
                }
              </div>
            </div>

            @if (subcategoryPreview(); as prev) {
              <div class="subcat-banner" aria-live="polite">
                <span>
                  Sous-catégorie : <strong>{{ prev.name }}</strong>
                </span>
                <span class="badge-state">
                  {{ prev.exists ? 'existante' : 'sera créée' }}
                </span>
              </div>
            }

            @if (subcategoryShiftMessage(); as shiftMsg) {
              <div class="alert-warning" role="alert">
                {{ shiftMsg }}
              </div>
            }
          </div>

          <!-- Carte 3 : Prix -->
          <div class="card-section">
            <h2 class="section-title">Prix</h2>
            @if (isBelowPurchasePrice()) {
              <div class="alert-warning" role="alert">
                Le prix de vente est inférieur au prix d'achat.
              </div>
            }

            <div class="grid-2">
              <div class="field">
                <label class="label" for="prod-purchase-price">
                  Prix d'achat du {{ packNounLower() }} *
                </label>
                <input
                  id="prod-purchase-price"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [value]="purchasePriceInput()"
                  (input)="onPurchasePriceInput($event)"
                  (blur)="onFieldBlur('purchase_price_pack')"
                />
                @if (parsedPurchasePrice() !== null) {
                  <p class="hint-text">{{ formatThousands(parsedPurchasePrice()!) }} FCFA</p>
                }
                @if (fieldError('purchase_price_pack')) {
                  <p class="field-error" role="alert">{{ fieldError('purchase_price_pack') }}</p>
                }
              </div>

              <div class="field">
                <label class="label" for="prod-sale-pack">
                  Prix de vente du {{ packNounLower() }} *
                </label>
                <input
                  id="prod-sale-pack"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [value]="salePackInput()"
                  (input)="onSalePackInput($event)"
                  (blur)="onFieldBlur('sale_price_pack')"
                />
                @if (parsedSalePack() !== null) {
                  <p class="hint-text">{{ formatThousands(parsedSalePack()!) }} FCFA</p>
                }
                @if (fieldError('sale_price_pack')) {
                  <p class="field-error" role="alert">{{ fieldError('sale_price_pack') }}</p>
                }
              </div>

              @if (isCrate()) {
                <div class="field">
                  <label class="label" for="prod-sale-half">
                    Prix de vente du demi-casier *
                  </label>
                  <input
                    id="prod-sale-half"
                    type="text"
                    inputmode="numeric"
                    class="input"
                    [value]="saleHalfInput()"
                    (input)="onSaleHalfInput($event)"
                    (blur)="onFieldBlur('sale_price_half_pack')"
                  />
                  @if (parsedSaleHalf() !== null) {
                    <p class="hint-text">{{ formatThousands(parsedSaleHalf()!) }} FCFA</p>
                  }
                  @if (fieldError('sale_price_half_pack')) {
                    <p class="field-error" role="alert">{{ fieldError('sale_price_half_pack') }}</p>
                  }
                </div>
              }

              <div class="field">
                <label class="label" for="prod-sale-unit">
                  Prix de vente de la bouteille *
                </label>
                <input
                  id="prod-sale-unit"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [value]="saleUnitInput()"
                  (input)="onSaleUnitInput($event)"
                  (blur)="onFieldBlur('sale_price_unit')"
                />
                @if (parsedSaleUnit() !== null) {
                  <p class="hint-text">{{ formatThousands(parsedSaleUnit()!) }} FCFA</p>
                }
                @if (fieldError('sale_price_unit')) {
                  <p class="field-error" role="alert">{{ fieldError('sale_price_unit') }}</p>
                }
              </div>
            </div>
          </div>

          <!-- Carte 4 : Options -->
          <div class="card-section">
            <h2 class="section-title">Options</h2>

            <div class="field">
              <label class="switch-row" for="prod-empty-return">
                <input
                  id="prod-empty-return"
                  type="checkbox"
                  [disabled]="emptyReturnLocked()"
                  [checked]="emptyReturnRequired()"
                  (change)="onEmptyReturnChange($event)"
                />
                <span>Retour des bouteilles vides exigé</span>
              </label>
              <p class="hint-text">
                Pour les casiers, le client rapporte les bouteilles vides correspondantes. Aucun paiement de consigne.
              </p>
              @if (fieldError('empty_return_required')) {
                <p class="field-error" role="alert">{{ fieldError('empty_return_required') }}</p>
              }
            </div>

            @if (isEditMode()) {
              <div class="field">
                <label class="switch-row" for="prod-is-active">
                  <input
                    id="prod-is-active"
                    type="checkbox"
                    [checked]="isActive()"
                    (change)="onIsActiveChange($event)"
                  />
                  <span>Produit actif</span>
                </label>
              </div>

              @if (showChangeNote()) {
                <div class="field">
                  <label class="label" for="prod-change-note">
                    Motif de la modification des prix
                  </label>
                  <input
                    id="prod-change-note"
                    type="text"
                    maxlength="200"
                    class="input"
                    [value]="changeNote()"
                    (input)="onChangeNoteInput($event)"
                  />
                  <p class="hint-text">{{ changeNote().length }}/200 caractères</p>
                </div>
              }
            }
          </div>

          @if (pendingSubcategoryConfirm()) {
            <div class="confirm-box" role="dialog" aria-label="Confirmation changement de sous-catégorie">
              <p class="confirm-text">
                Confirmez-vous l'enregistrement avec ce changement de sous-catégorie ?
              </p>
              <div class="actions-row">
                <button
                  type="button"
                  class="btn-secondary"
                  [disabled]="submitting()"
                  (click)="cancelSubcategoryConfirm()"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  class="btn-primary"
                  [disabled]="submitting()"
                  (click)="confirmAndSubmit()"
                >
                  Confirmer
                </button>
              </div>
            </div>
          }

          @if (pendingCancelConfirm()) {
            <div class="confirm-box" role="dialog" aria-label="Confirmation abandon des modifications">
              <p class="confirm-text">
                Des modifications ne sont pas enregistrées. Voulez-vous quitter sans enregistrer ?
              </p>
              <div class="actions-row">
                <button
                  type="button"
                  class="btn-secondary"
                  (click)="pendingCancelConfirm.set(false)"
                >
                  Continuer l'édition
                </button>
                <button
                  type="button"
                  class="btn-danger"
                  (click)="executeCancelNavigation()"
                >
                  Quitter
                </button>
              </div>
            </div>
          }

          <div class="actions-row">
            <button
              type="button"
              class="btn-secondary"
              [disabled]="submitting()"
              (click)="onCancel()"
            >
              Annuler
            </button>
            <button
              type="submit"
              class="btn-primary"
              [disabled]="submitting()"
            >
              {{ submitting() ? 'Enregistrement...' : 'Enregistrer' }}
            </button>
          </div>
        </form>
      }
    </section>
  `,
  styles: [`
    .product-form-page {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .depot-slot {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 14rem;
    }

    .depot-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
    }

    .depot-select {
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
      padding: 0.45rem 0.7rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
    }

    .form-layout {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .card-section {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.35rem 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .section-title {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1rem 1.25rem;
    }

    @media (max-width: 767px) {
      .grid-2 {
        grid-template-columns: 1fr;
      }
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .label {
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--jd-text, #1f2a44);
    }

    .input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-size: 0.925rem;
    }

    .input:disabled {
      background: var(--jd-bg, #f4f7fc);
      color: var(--jd-muted, #5b6b82);
    }

    .locked-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      color: var(--jd-text, #1f2a44);
      font-size: 0.925rem;
    }

    .locked-tag {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
    }

    .hint-text {
      margin: 0;
      font-size: 0.8rem;
      color: var(--jd-muted, #5b6b82);
    }

    .muted-text {
      margin: 0;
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

    .alert-warning {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fde68a;
      background: #fffbeb;
      color: #92400e;
      font-size: 0.875rem;
    }

    .subcat-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.7rem 0.9rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      font-size: 0.875rem;
    }

    .badge-state {
      font-size: 0.75rem;
      font-weight: 600;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      background: #e2e8f0;
      color: #1e293b;
    }

    .switch-row {
      display: inline-flex;
      align-items: center;
      gap: 0.55rem;
      font-size: 0.9rem;
      font-weight: 600;
      cursor: pointer;
    }

    .confirm-box {
      padding: 1rem 1.25rem;
      border-radius: 12px;
      border: 1px solid #f59e0b;
      background: #fffbeb;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .confirm-text {
      margin: 0;
      font-size: 0.9rem;
      font-weight: 600;
      color: #78350f;
    }

    .actions-row {
      display: flex;
      justify-content: flex-end;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .btn-primary {
      padding: 0.6rem 1.25rem;
      border: none;
      border-radius: 8px;
      background: var(--jd-orange, #f7941d);
      color: #ffffff;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-secondary {
      padding: 0.6rem 1.15rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
      font-weight: 600;
      cursor: pointer;
    }

    .btn-danger {
      padding: 0.6rem 1.15rem;
      border: none;
      border-radius: 8px;
      background: #dc2626;
      color: #ffffff;
      font-weight: 600;
      cursor: pointer;
    }

    button:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
  `],
})
export class ProductFormComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  private readonly catalogApi = inject(CatalogService);
  private readonly depotService = inject(DepotService);
  private readonly nav = inject(NavigationService);
  private readonly toast = inject(ToastService);

  protected readonly formatThousands = formatThousands;
  /**
   * Exposé au template pour utiliser String(...) dans les expressions
   * (le global JS String n'est pas dans le scope Angular du template).
   */
  protected readonly String = String;
  protected readonly canManage = computed(() => this.auth.hasPermission('products.manage'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => !this.isEditMode() && this.showDepotSelector() && this.depotId() === null,
  );

  private productId: string | null = null;
  protected readonly isEditMode = computed(() => this.productId !== null);
  protected readonly existingProduct = signal<ProductDetail | null>(null);

  protected readonly loadingInitial = signal<boolean>(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly generalError = signal<string | null>(null);
  protected readonly submitting = signal<boolean>(false);

  protected readonly brands = signal<BrandItem[]>([]);
  protected readonly categories = signal<CategoryItem[]>([]);

  protected readonly nameInput = signal<string>('');
  protected readonly brandId = signal<string>('');
  protected readonly categoryId = signal<string>('');
  protected readonly packagingType = signal<PackagingType>('CRATE');
  protected readonly volumeInput = signal<string>('');
  protected readonly unitsInput = signal<string>('');
  protected readonly purchasePriceInput = signal<string>('');
  protected readonly salePackInput = signal<string>('');
  protected readonly saleHalfInput = signal<string>('');
  protected readonly saleUnitInput = signal<string>('');
  protected readonly emptyReturnRequired = signal<boolean>(true);
  protected readonly isActive = signal<boolean>(true);
  protected readonly changeNote = signal<string>('');

  private emptyReturnTouchedByUser = false;
  private initialSnapshot: {
    name: string;
    brandId: string;
    volumeCl: number;
    unitsPerPack: number;
    purchasePricePack: number;
    salePack: number;
    saleHalf: number | null;
    saleUnit: number;
    emptyReturnRequired: boolean;
    isActive: boolean;
    subcategoryName: string;
  } | null = null;

  protected readonly touchedFields = signal<Set<FieldKey>>(new Set());
  protected readonly submittedAttempt = signal<boolean>(false);
  protected readonly serverErrors = signal<Partial<Record<FieldKey, string>>>({});
  protected readonly unitsLocked = signal<boolean>(false);
  protected readonly emptyReturnLocked = signal<boolean>(false);

  protected readonly subcategoryPreview = signal<SubcategoryPreviewResponse | null>(null);
  protected readonly subcategoryShiftMessage = signal<string | null>(null);
  protected readonly pendingSubcategoryConfirm = signal<boolean>(false);
  protected readonly pendingCancelConfirm = signal<boolean>(false);

  private readonly previewTrigger$ = new Subject<void>();
  private previewSub?: Subscription;
  private previewSeq = 0;

  protected readonly selectableBrands = computed(() => {
    const active = this.brands().filter((b) => b.is_active);
    const currentId = this.brandId();
    if (!currentId) return active;
    const found = this.brands().find((b) => String(b.id) === String(currentId));
    if (found && !active.some((a) => String(a.id) === String(found.id))) {
      return [found, ...active];
    }
    return active;
  });

  protected readonly selectableCategories = computed(() =>
    this.categories().filter((c) => c.is_active),
  );

  protected readonly selectedCategory = computed<CategoryItem | null>(() => {
    const id = this.categoryId();
    if (!id) return null;
    return this.categories().find((c) => String(c.id) === String(id)) ?? null;
  });

  protected readonly isCrate = computed(() => this.packagingType() === 'CRATE');
  protected readonly packNounLower = computed(() => (this.isCrate() ? 'casier' : 'carton'));
  protected readonly packNounCapitalized = computed(() =>
    this.isCrate() ? 'Casier' : 'Carton',
  );

  protected readonly pageTitle = computed(() => {
    if (!this.isEditMode()) return 'Nouveau produit';
    const currentName = this.nameInput().trim() || this.existingProduct()?.name || '';
    return currentName ? `Modifier ${currentName}` : 'Modifier le produit';
  });

  protected readonly parsedVolume = computed(() => parseStrictPositiveInt(this.volumeInput()));
  protected readonly parsedUnits = computed(() => parseStrictPositiveInt(this.unitsInput()));
  protected readonly parsedPurchasePrice = computed(() =>
    parseStrictPositiveInt(this.purchasePriceInput()),
  );
  protected readonly parsedSalePack = computed(() => parseStrictPositiveInt(this.salePackInput()));
  protected readonly parsedSaleHalf = computed(() => parseStrictPositiveInt(this.saleHalfInput()));
  protected readonly parsedSaleUnit = computed(() => parseStrictPositiveInt(this.saleUnitInput()));

  protected readonly volumePreview = computed<string | null>(() => {
    const vol = this.parsedVolume();
    if (vol === null) return null;
    if (vol < 100) return `${vol} cl`;
    const liters = vol / 100;
    const formatted = Number.isInteger(liters)
      ? String(liters)
      : liters.toFixed(2).replace(/0+$/, '').replace('.', ',');
    return `${formatted} L`;
  });

  protected readonly isBelowPurchasePrice = computed<boolean>(() => {
    const purch = this.parsedPurchasePrice();
    const sale = this.parsedSalePack();
    if (purch === null || sale === null) return false;
    return sale < purch;
  });

  protected readonly showChangeNote = computed<boolean>(() => {
    if (!this.isEditMode() || !this.initialSnapshot) return false;
    const s = this.initialSnapshot;
    const u = this.parsedUnits();
    const pp = this.parsedPurchasePrice();
    const sp = this.parsedSalePack();
    const sh = this.isCrate() ? this.parsedSaleHalf() : null;
    const su = this.parsedSaleUnit();

    return (
      (u !== null && u !== s.unitsPerPack) ||
      (pp !== null && pp !== s.purchasePricePack) ||
      (sp !== null && sp !== s.salePack) ||
      (this.isCrate() && sh !== null && sh !== s.saleHalf) ||
      (su !== null && su !== s.saleUnit)
    );
  });

  constructor() {
    this.previewSub = this.previewTrigger$
      .pipe(
        debounceTime(400),
        switchMap(() => {
          const catId = this.categoryId();
          const price = this.parsedSalePack();
          const pkg = this.packagingType();
          if (!catId || price === null) {
            this.subcategoryPreview.set(null);
            this.subcategoryShiftMessage.set(null);
            return of(null);
          }
          const reqId = ++this.previewSeq;
          return this.catalogApi.previewSubcategory(catId, price, pkg, this.depotId()).pipe(
            tap((res) => {
              if (reqId !== this.previewSeq) return;
              this.subcategoryPreview.set(res);
              if (
                this.isEditMode() &&
                this.initialSnapshot &&
                price !== this.initialSnapshot.salePack &&
                res.name
              ) {
                this.subcategoryShiftMessage.set(
                  `Ce produit passera de ${this.initialSnapshot.subcategoryName} à ${res.name}`,
                );
              } else {
                this.subcategoryShiftMessage.set(null);
              }
            }),
          );
        }),
      )
      .subscribe();
  }

  ngOnInit(): void {
    const rawId = this.route.snapshot.paramMap.get('id');
    this.productId = rawId ? String(rawId) : null;

    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    // Résolution du depot_id, par ordre de priorité :
    //   1) ?depot= dans l'URL (source de vérité des écrans liste/create)
    //   2) user.depot (EMPLOYEE)
    //   3) product.depot_id (sera résolu plus bas en édition)
    const qDepotRaw = this.route.snapshot.queryParamMap.get('depot');
    const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
    const urlDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
    const empDepotId = this.auth.user()?.depot?.id ?? null;
    this.depotId.set(urlDepotId ?? empDepotId ?? null);

    if (!this.canManage()) {
      return;
    }

    if (this.isEditMode()) {
      // En édition : on charge le produit D'ABORD pour connaître son depot_id,
      // PUIS les listes dépendantes du dépôt (catégories, marques).
      this.loadingInitial.set(true);
      this.loadExistingProduct(this.productId!);
      return;
    }

    // En création : un dépôt est obligatoire pour un ADMIN (needsDepot()).
    if (this.needsDepot()) {
      return;
    }
    this.loadInitialData();
  }

  ngOnDestroy(): void {
    this.previewSub?.unsubscribe();
  }

  protected onDepotChange(event: Event): void {
    if (this.isEditMode()) {
      // Le depot d'un produit existant est immuable : on ignore tout changement.
      return;
    }
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);

    // Met a jour l'URL (?depot=) pour rester coherent entre les ecrans.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { depot: valid },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });

    if (valid === null) {
      // On efface les donnees deja chargees pour eviter toute confusion.
      this.categories.set([]);
      this.brands.set([]);
      this.subcategoryPreview.set(null);
      this.subcategoryShiftMessage.set(null);
      return;
    }
    // Recharge les donnees dependantes du depot.
    if (!this.loadingInitial()) {
      this.loadInitialData();
    }
  }

  private loadInitialData(): void {
    if (this.needsDepot() || !this.canManage()) return;

    this.loadingInitial.set(true);
    this.loadError.set(null);

    this.catalogApi.listCategories({ is_active: 'true' }, this.depotId()).subscribe({
      next: (cats) => {
        this.categories.set(cats ?? []);
        this.catalogApi
          .listBrands({ is_active: 'true', page_size: 100 }, this.depotId())
          .subscribe({
            next: (brandsRes) => {
              this.brands.set(brandsRes.results ?? []);
              // Mode création uniquement (l'édition passe par loadExistingProduct)
              this.emptyReturnRequired.set(this.packagingType() === 'CRATE');
              this.loadingInitial.set(false);
            },
            error: (err: ApiErrorLike) => {
              this.loadingInitial.set(false);
              this.loadError.set(
                isDepotMissing(err as never)
                  ? 'Veuillez sélectionner un dépôt pour accéder au formulaire.'
                  : err.message || 'Impossible de charger les marques.',
              );
            },
          });
      },
      error: (err: ApiErrorLike) => {
        this.loadingInitial.set(false);
        this.loadError.set(
          isDepotMissing(err as never)
            ? 'Veuillez sélectionner un dépôt pour accéder au formulaire.'
            : err.message ?? err.error?.message ?? 'Impossible de charger les catégories.',
        );
      },
    });
  }

  private loadExistingProduct(id: string): void {
    // GET /catalog/products/{id} : PAS de ?depot= (le produit porte son depot_id).
    this.catalogApi.getProduct(id).subscribe({
      next: (prod) => {
        this.existingProduct.set(prod);

        // Résolution finale du depot_id :
        //   URL > product.depot_id > user.depot
        // En édition, product.depot_id est la source de vérité.
        const prodDepotId =
          prod.depot_id !== null && prod.depot_id !== undefined
            ? Number(prod.depot_id)
            : null;
        const resolvedDepotId =
          prodDepotId ??
          this.depotId() ??
          (this.auth.user()?.depot?.id ?? null);

        if (resolvedDepotId !== null && resolvedDepotId > 0) {
          this.depotId.set(resolvedDepotId);
        }

        // Maintenant qu'on a le depot_id, on charge les listes dépendantes.
        this.catalogApi.listCategories({ is_active: 'true' }, this.depotId()).subscribe({
          next: (cats) => {
            this.categories.set(cats ?? []);
            this.catalogApi
              .listBrands({ is_active: 'true', page_size: 100 }, this.depotId())
              .subscribe({
                next: (brandsRes) => {
                  this.brands.set(brandsRes.results ?? []);
                  this.hydrateFormFromProduct(prod);
                  this.loadingInitial.set(false);
                  this.previewTrigger$.next();
                },
                error: (err: ApiErrorLike) => {
                  this.loadingInitial.set(false);
                  this.loadError.set(
                    isDepotMissing(err as never)
                      ? 'Impossible de déterminer le dépôt du produit. Rechargez la page.'
                      : err.message || 'Impossible de charger les marques.',
                  );
                },
              });
          },
          error: (err: ApiErrorLike) => {
            this.loadingInitial.set(false);
            this.loadError.set(
              isDepotMissing(err as never)
                ? 'Impossible de déterminer le dépôt du produit. Rechargez la page.'
                : err.message || 'Impossible de charger les catégories.',
            );
          },
        });
      },
      error: (err: ApiErrorLike) => {
        this.loadingInitial.set(false);
        this.loadError.set(
          isDepotMissing(err as never)
            ? 'Veuillez sélectionner un dépôt pour accéder au formulaire.'
            : err.message || 'Impossible de charger le produit.',
        );
      },
    });
  }

  /**
   * Remplit le formulaire à partir du produit chargé.
   * Suppose que categories() et brands() sont déjà chargées (ou complétées
   * par fallback si la catégorie/marque du produit n'est pas dans la liste).
   */
  private hydrateFormFromProduct(prod: ProductDetail): void {
    const catObj = typeof prod.category === 'object' && prod.category ? prod.category : null;
    const brandObj = typeof prod.brand === 'object' && prod.brand ? prod.brand : null;
    const subObj =
      typeof prod.subcategory === 'object' && prod.subcategory ? prod.subcategory : null;

    // Résolution de l'ID catégorie (objet OU id simple)
    const rawCatId = toId(catObj ?? prod.category);
    const resolvedCatId = rawCatId !== null ? String(rawCatId) : '';

    // Résolution de l'ID marque (objet OU id simple)
    const rawBrandId = toId(brandObj ?? prod.brand);
    const resolvedBrandId = rawBrandId !== null ? String(rawBrandId) : '';

    const resolvedPkg: PackagingType =
      prod.packaging_type ?? catObj?.packaging_type ?? 'CRATE';
    const volNum =
      prod.volume_cl !== undefined && prod.volume_cl !== null
        ? Number(prod.volume_cl)
        : 1;
    const unitsNum = Number(prod.units_per_pack);
    const purchNum =
      prod.purchase_price_pack !== null && prod.purchase_price_pack !== undefined
        ? Number(prod.purchase_price_pack)
        : 1;
    const salePackNum = Number(prod.sale_price_pack);
    const saleHalfNum =
      prod.sale_price_half_pack !== null && prod.sale_price_half_pack !== undefined
        ? Number(prod.sale_price_half_pack)
        : null;
    const saleUnitNum = Number(prod.sale_price_unit);
    const emptyReturnVal =
      prod.empty_return_required !== undefined
        ? Boolean(prod.empty_return_required)
        : resolvedPkg === 'CRATE';
    const activeVal = Boolean(prod.is_active);
    const subName =
      prod.subcategory_name || subObj?.name || 'la sous-catégorie actuelle';

    // --- Fallback CATÉGORIE : injecter dans categories() si absente ---
    // Gère les deux formes : category = { id, name, ... } OU category = id + category_name.
    const fallbackCatId: number | string | null = catObj
      ? catObj.id
      : toId(prod.category);
    const fallbackCatName: string | null = catObj?.name ?? prod.category_name ?? null;

    if (
      fallbackCatId !== null &&
      fallbackCatName !== null &&
      !this.categories().some((c) => String(c.id) === String(fallbackCatId))
    ) {
      this.categories.update((list) => [
        ...list,
        {
          id: fallbackCatId,
          name: fallbackCatName,
          code: catObj?.code ?? '',
          packaging_type: resolvedPkg,
          pack_label:
            prod.pack_label ??
            catObj?.pack_label ??
            (resolvedPkg === 'CRATE' ? 'Casier' : 'Carton'),
          sells_half_pack: Boolean(
            prod.sells_half_pack ?? catObj?.sells_half_pack ?? resolvedPkg === 'CRATE',
          ),
          allow_mixed_packaging: Boolean(catObj?.allow_mixed_packaging),
          is_active: true,
          product_count: 0,
          subcategory_count: 0,
        },
      ]);
    }

    // --- Fallback MARQUE : injecter dans brands() si absente ---
    // Gère les deux formes : brand = { id, name, is_active } OU brand = id + brand_name.
    const fallbackBrandId: number | string | null = brandObj
      ? brandObj.id
      : toId(prod.brand);
    const fallbackBrandName: string | null = brandObj?.name ?? prod.brand_name ?? null;

    if (
      fallbackBrandId !== null &&
      fallbackBrandName !== null &&
      !this.brands().some((b) => String(b.id) === String(fallbackBrandId))
    ) {
      this.brands.update((list) => [
        ...list,
        {
          id: fallbackBrandId,
          name: fallbackBrandName,
          is_active: brandObj?.is_active ?? false,
          product_count: 0,
        },
      ]);
    }

    this.nameInput.set(prod.name ?? '');
    this.brandId.set(resolvedBrandId);
    this.categoryId.set(resolvedCatId);
    this.packagingType.set(resolvedPkg);
    this.volumeInput.set(String(volNum));
    this.unitsInput.set(String(unitsNum));
    this.purchasePriceInput.set(String(purchNum));
    this.salePackInput.set(String(salePackNum));
    this.saleHalfInput.set(saleHalfNum !== null ? String(saleHalfNum) : '');
    this.saleUnitInput.set(String(saleUnitNum));
    this.emptyReturnRequired.set(emptyReturnVal);
    this.isActive.set(activeVal);

    this.initialSnapshot = {
      name: prod.name ?? '',
      brandId: resolvedBrandId,
      volumeCl: volNum,
      unitsPerPack: unitsNum,
      purchasePricePack: purchNum,
      salePack: salePackNum,
      saleHalf: saleHalfNum,
      saleUnit: saleUnitNum,
      emptyReturnRequired: emptyReturnVal,
      isActive: activeVal,
      subcategoryName: subName,
    };

    if (prod.name) {
      this.nav.setBreadcrumbLabel('product', String(prod.id), `Modifier ${prod.name}`);
    }
  }

  protected onNameInput(event: Event): void {
    this.nameInput.set((event.target as HTMLInputElement).value);
    this.clearServerError('name');
  }

  protected onBrandChange(event: Event): void {
    this.brandId.set((event.target as HTMLSelectElement).value);
    this.clearServerError('brand');
  }

  protected onCategoryChange(event: Event): void {
    if (this.isEditMode()) return;
    const val = (event.target as HTMLSelectElement).value;
    this.categoryId.set(val);
    this.clearServerError('category');

    const cat = this.categories().find((c) => String(c.id) === String(val));
    if (cat) {
      this.packagingType.set(cat.packaging_type);
      if (!this.emptyReturnTouchedByUser) {
        this.emptyReturnRequired.set(cat.packaging_type === 'CRATE');
      }
      if (cat.packaging_type !== 'CRATE') {
        this.saleHalfInput.set('');
      }
    }
    this.previewTrigger$.next();
  }

  protected onPackagingChange(event: Event): void {
    if (this.isEditMode()) return;
    const val = (event.target as HTMLSelectElement).value as PackagingType;
    this.packagingType.set(val);
    this.clearServerError('packaging_type');
    if (!this.emptyReturnTouchedByUser) {
      this.emptyReturnRequired.set(val === 'CRATE');
    }
    if (val !== 'CRATE') {
      this.saleHalfInput.set('');
    }
    this.previewTrigger$.next();
  }

  protected onVolumeInput(event: Event): void {
    this.volumeInput.set((event.target as HTMLInputElement).value);
    this.clearServerError('volume_cl');
  }

  protected onUnitsInput(event: Event): void {
    this.unitsInput.set((event.target as HTMLInputElement).value);
    this.clearServerError('units_per_pack');
  }

  protected onPurchasePriceInput(event: Event): void {
    this.purchasePriceInput.set((event.target as HTMLInputElement).value);
    this.clearServerError('purchase_price_pack');
  }

  protected onSalePackInput(event: Event): void {
    this.salePackInput.set((event.target as HTMLInputElement).value);
    this.clearServerError('sale_price_pack');
    this.previewTrigger$.next();
  }

  protected onSaleHalfInput(event: Event): void {
    this.saleHalfInput.set((event.target as HTMLInputElement).value);
    this.clearServerError('sale_price_half_pack');
  }

  protected onSaleUnitInput(event: Event): void {
    this.saleUnitInput.set((event.target as HTMLInputElement).value);
    this.clearServerError('sale_price_unit');
  }

  protected onEmptyReturnChange(event: Event): void {
    this.emptyReturnTouchedByUser = true;
    this.emptyReturnRequired.set((event.target as HTMLInputElement).checked);
    this.clearServerError('empty_return_required');
  }

  protected onIsActiveChange(event: Event): void {
    this.isActive.set((event.target as HTMLInputElement).checked);
    this.clearServerError('is_active');
  }

  protected onChangeNoteInput(event: Event): void {
    this.changeNote.set((event.target as HTMLInputElement).value.slice(0, 200));
    this.clearServerError('change_note');
  }

  protected onFieldBlur(field: FieldKey): void {
    this.touchedFields.update((set) => {
      const next = new Set(set);
      next.add(field);
      return next;
    });
  }

  private clearServerError(field: FieldKey): void {
    this.serverErrors.update((current) => {
      if (!current[field]) return current;
      const copy = { ...current };
      delete copy[field];
      return copy;
    });
  }

  protected fieldError(field: FieldKey): string | null {
    const srv = this.serverErrors()[field];
    if (srv) return srv;

    const show = this.submittedAttempt() || this.touchedFields().has(field);
    if (!show) return null;

    switch (field) {
      case 'name':
        return this.nameInput().trim().length === 0 ? 'Le nom est obligatoire.' : null;
      case 'brand':
        return !this.brandId() ? 'La marque est obligatoire.' : null;
      case 'category':
        return !this.categoryId() ? 'La catégorie est obligatoire.' : null;
      case 'volume_cl':
        return this.parsedVolume() === null
          ? 'La contenance doit être un entier supérieur ou égal à 1.'
          : null;
      case 'units_per_pack': {
        const u = this.parsedUnits();
        if (u === null || u < 2) {
          return `Le nombre d'unités par ${this.packNounLower()} doit être un entier supérieur ou égal à 2.`;
        }
        if (this.isCrate() && u % 2 !== 0) {
          return 'Pour un casier, le nombre de bouteilles doit être pair.';
        }
        return null;
      }
      case 'purchase_price_pack':
        return this.parsedPurchasePrice() === null
          ? "Le prix d'achat doit être un entier supérieur à 0."
          : null;
      case 'sale_price_pack':
        return this.parsedSalePack() === null
          ? 'Le prix de vente doit être un entier supérieur à 0.'
          : null;
      case 'sale_price_half_pack':
        if (!this.isCrate()) return null;
        return this.parsedSaleHalf() === null
          ? 'Le prix de vente du demi-casier doit être un entier supérieur à 0.'
          : null;
      case 'sale_price_unit':
        return this.parsedSaleUnit() === null
          ? 'Le prix de vente de la bouteille doit être un entier supérieur à 0.'
          : null;
      default:
        return null;
    }
  }

  private validateAll(): boolean {
    this.submittedAttempt.set(true);
    const fields: FieldKey[] = [
      'name',
      'brand',
      'category',
      'volume_cl',
      'units_per_pack',
      'purchase_price_pack',
      'sale_price_pack',
      'sale_price_unit',
    ];
    if (this.isCrate()) {
      fields.push('sale_price_half_pack');
    }
    return fields.every((f) => this.fieldError(f) === null);
  }

  private hasUnsavedChanges(): boolean {
    if (!this.isEditMode()) {
      return Boolean(
        this.nameInput().trim() ||
          this.brandId() ||
          this.categoryId() ||
          this.volumeInput().trim() ||
          this.unitsInput().trim() ||
          this.purchasePriceInput().trim() ||
          this.salePackInput().trim() ||
          this.saleHalfInput().trim() ||
          this.saleUnitInput().trim() ||
          this.emptyReturnTouchedByUser,
      );
    }

    const s = this.initialSnapshot;
    if (!s) return false;
    return (
      this.nameInput().trim() !== s.name ||
      String(this.brandId()) !== String(s.brandId) ||
      this.parsedVolume() !== s.volumeCl ||
      this.parsedUnits() !== s.unitsPerPack ||
      this.parsedPurchasePrice() !== s.purchasePricePack ||
      this.parsedSalePack() !== s.salePack ||
      (this.isCrate() ? this.parsedSaleHalf() : null) !== s.saleHalf ||
      this.parsedSaleUnit() !== s.saleUnit ||
      this.emptyReturnRequired() !== s.emptyReturnRequired ||
      this.isActive() !== s.isActive ||
      Boolean(this.changeNote().trim())
    );
  }

  protected onCancel(): void {
    if (this.hasUnsavedChanges()) {
      this.pendingCancelConfirm.set(true);
      return;
    }
    this.executeCancelNavigation();
  }

  protected executeCancelNavigation(): void {
    this.pendingCancelConfirm.set(false);
    const queryParams = this.depotId() ? { depot: this.depotId() } : {};
    if (this.isEditMode() && this.productId) {
      void this.router.navigate(['/catalogue/produits', this.productId], { queryParams });
    } else {
      void this.router.navigate(['/catalogue/produits'], { queryParams });
    }
  }

  protected cancelSubcategoryConfirm(): void {
    this.pendingSubcategoryConfirm.set(false);
  }

  protected confirmAndSubmit(): void {
    this.pendingSubcategoryConfirm.set(false);
    this.performSave();
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.submitting()) return;
    this.generalError.set(null);

    if (!this.validateAll()) return;

    if (
      this.isEditMode() &&
      this.initialSnapshot &&
      this.parsedSalePack() !== null &&
      this.parsedSalePack() !== this.initialSnapshot.salePack &&
      this.subcategoryShiftMessage()
    ) {
      this.pendingSubcategoryConfirm.set(true);
      return;
    }

    this.performSave();
  }

  private performSave(): void {
    if (this.submitting()) return;
    this.submitting.set(true);
    this.generalError.set(null);

    if (!this.isEditMode()) {
      const cat = this.selectedCategory();
      const pkg = this.packagingType();
      const payload: {
        name: string;
        brand: number | string;
        volume_cl: number;
        category: number | string;
        packaging_type?: PackagingType;
        units_per_pack: number;
        purchase_price_pack: number;
        sale_price_pack: number;
        sale_price_half_pack?: number | null;
        sale_price_unit: number;
        empty_return_required: boolean;
      } = {
        name: this.nameInput().trim(),
        brand: coerceId(this.brandId()),
        volume_cl: this.parsedVolume()!,
        category: coerceId(this.categoryId()),
        units_per_pack: this.parsedUnits()!,
        purchase_price_pack: this.parsedPurchasePrice()!,
        sale_price_pack: this.parsedSalePack()!,
        sale_price_unit: this.parsedSaleUnit()!,
        empty_return_required: this.emptyReturnRequired(),
      };

      if (cat?.allow_mixed_packaging) {
        payload.packaging_type = pkg;
      }
      if (pkg === 'CRATE') {
        payload.sale_price_half_pack = this.parsedSaleHalf()!;
      }

      this.catalogApi.createProduct(payload, this.depotId()).subscribe({
        next: (created) => {
          this.submitting.set(false);
          const subChangedName = this.extractSubcategoryChangedName(created);
          const msg = subChangedName
            ? `Produit créé. Nouvelle sous-catégorie : ${subChangedName}.`
            : 'Produit créé.';
          this.toast.success(msg);
          const queryParams = this.depotId() ? { depot: this.depotId() } : {};
          void this.router.navigate(['/catalogue/produits', created.id], { queryParams });
        },
        error: (err: ApiErrorLike) => {
          this.submitting.set(false);
          this.applyServerErrors(err);
        },
      });
      return;
    }

    const s = this.initialSnapshot;
    const id = this.productId!;
    const patch: UpdateProductPayload = {};

    const trimmedName = this.nameInput().trim();
    if (s && trimmedName !== s.name) patch.name = trimmedName;
    if (s && String(this.brandId()) !== String(s.brandId)) patch.brand = coerceId(this.brandId());
    if (s && this.parsedVolume() !== null && this.parsedVolume() !== s.volumeCl) {
      patch.volume_cl = this.parsedVolume()!;
    }
    if (s && this.parsedUnits() !== null && this.parsedUnits() !== s.unitsPerPack) {
      patch.units_per_pack = this.parsedUnits()!;
    }
    if (
      s &&
      this.parsedPurchasePrice() !== null &&
      this.parsedPurchasePrice() !== s.purchasePricePack
    ) {
      patch.purchase_price_pack = this.parsedPurchasePrice()!;
    }
    if (s && this.parsedSalePack() !== null && this.parsedSalePack() !== s.salePack) {
      patch.sale_price_pack = this.parsedSalePack()!;
    }
    if (this.isCrate() && s) {
      const half = this.parsedSaleHalf();
      if (half !== null && half !== s.saleHalf) {
        patch.sale_price_half_pack = half;
      }
    }
    if (s && this.parsedSaleUnit() !== null && this.parsedSaleUnit() !== s.saleUnit) {
      patch.sale_price_unit = this.parsedSaleUnit()!;
    }
    if (s && this.emptyReturnRequired() !== s.emptyReturnRequired) {
      patch.empty_return_required = this.emptyReturnRequired();
    }
    if (s && this.isActive() !== s.isActive) {
      patch.is_active = this.isActive();
    }
    const note = this.changeNote().trim();
    if (this.showChangeNote() && note) {
      patch.change_note = note;
    }

    // PATCH : pas de depot_id dans le body (le backend utilise le dépôt du produit).
    this.catalogApi.updateProduct(id, patch).subscribe({
      next: (updated) => {
        this.submitting.set(false);
        const subChangedName = this.extractSubcategoryChangedName(updated);
        const msg = subChangedName
          ? `Produit modifié. Nouvelle sous-catégorie : ${subChangedName}.`
          : 'Produit modifié.';
        this.toast.success(msg);
        const queryParams = this.depotId() ? { depot: this.depotId() } : {};
        void this.router.navigate(['/catalogue/produits', updated.id ?? id], { queryParams });
      },
      error: (err: ApiErrorLike) => {
        this.submitting.set(false);
        this.applyServerErrors(err);
      },
    });
  }

  private extractSubcategoryChangedName(res: ProductDetail): string | null {
    const sc = res.subcategory_changed;
    if (!sc) return null;
    if (typeof sc === 'object' && sc.to && typeof sc.to === 'object' && sc.to.name) {
      return sc.to.name;
    }
    if (sc === true) {
      return this.subcategoryPreview()?.name ?? 'mise à jour';
    }
    return null;
  }

  private applyServerErrors(err: ApiErrorLike): void {
    const mapped: Partial<Record<FieldKey, string>> = {};
    const rawErrors = err.errors ?? err.error?.errors;
    if (rawErrors && typeof rawErrors === 'object') {
      for (const [key, val] of Object.entries(rawErrors)) {
        const msg = Array.isArray(val) ? String(val[0] ?? '') : String(val ?? '');
        if (!msg) continue;
        if (
          key === 'name' ||
          key === 'brand' ||
          key === 'volume_cl' ||
          key === 'category' ||
          key === 'packaging_type' ||
          key === 'units_per_pack' ||
          key === 'purchase_price_pack' ||
          key === 'sale_price_pack' ||
          key === 'sale_price_half_pack' ||
          key === 'sale_price_unit' ||
          key === 'empty_return_required' ||
          key === 'is_active' ||
          key === 'change_note'
        ) {
          mapped[key] = msg;
          if (key === 'units_per_pack' && /mouvement|stock|verrouill|interdit|modifi/i.test(msg)) {
            this.unitsLocked.set(true);
          }
          if (
            key === 'empty_return_required' &&
            /mouvement|stock|verrouill|interdit|modifi/i.test(msg)
          ) {
            this.emptyReturnLocked.set(true);
          }
        }
      }
    }
    this.serverErrors.set(mapped);
    const errMsg = err.message ?? err.error?.message;
    this.generalError.set(
      errMsg ||
        (Object.keys(mapped).length === 0 ? "Impossible d'enregistrer le produit." : null),
    );
  }
}