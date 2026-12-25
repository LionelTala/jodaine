import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';

import { AuthService } from '../../core/auth/auth.service';
import { CatalogApiService } from '../../core/catalog/catalog.api';
import {
  CustomerCreatePayload,
  CustomerItem,
  CustomerType,
  CustomersApiService,
} from '../../core/customers/customers.api';
import {
  ApiError,
  OrderCreateLinePayload,
  OrderLineFormat,
  OrdersApiService,
} from '../../core/orders/orders.api';
import { StockApiService } from '../../core/stock/stock.api';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';

interface CustomerTypeOption {
  value: CustomerType;
  label: string;
}

interface CatalogProductRecord {
  id: number;
  reference?: string;
  name: string;
  is_active?: boolean;
  brand?: { id?: number; name?: string } | string | null;
  brand_name?: string;
  category?: {
    id?: number;
    name?: string;
    code?: string;
    slug?: string;
    is_crate?: boolean;
    has_returnable_crate?: boolean;
    returnable_empties?: boolean;
    plastic_packaging?: boolean;
  } | null;
  packaging_type?: string;
  packaging_label?: string;
  pack_label?: string;
  // --- Champs backend réels (contrat Laravel /catalog/products) ---
  sale_price_pack?: string | number | null;
  sale_price_half_pack?: string | number | null;
  sale_price_unit?: string | number | null;
  sells_half_pack?: boolean;
  units_per_pack?: number | string | null;
  pack_size?: number | string | null;
  has_half_pack?: boolean;
  allow_half_pack?: boolean;
  pack_price?: string | number | null;
  catalogue_pack_price?: string | number | null;
  unit_price_pack?: string | number | null;
  half_pack_price?: string | number | null;
  half_price?: string | number | null;
  catalogue_half_price?: string | number | null;
  unit_price_half?: string | number | null;
  unit_price?: string | number | null;
  catalogue_unit_price?: string | number | null;
  price_unit?: string | number | null;
  returnable_container?: boolean;
  has_returnable_container?: boolean;
  is_returnable?: boolean;
  container_type_name?: string;
  container_name?: string;
  empty_container_name?: string;
  available_stock?: number | string | null;
  stock_quantity?: number | string | null;
  quantity_in_stock?: number | string | null;
}

interface FormatChoice {
  format: OrderLineFormat;
  label: string;
  cataloguePrice: string;
  unitsMultiplier: number;
}

interface DraftOrderLine {
  uid: string;
  productId: number;
  productName: string;
  productReference: string;
  brandName: string;
  packagingLabel: string;
  unitsPerPack: number;
  availableStock: number | null;
  allowedFormats: FormatChoice[];
  format: OrderLineFormat;
  formatLabel: string;
  quantity: number;
  catalogueUnitPrice: string;
  appliedUnitPriceInput: string;
  emptyReturnLabel: string | null;
  emptyReturnBottles: number;
}

const QUICK_CUSTOMER_TYPES: CustomerTypeOption[] = [
  { value: 'BAR', label: 'Bar' },
  { value: 'RESTAURANT', label: 'Restaurant' },
  { value: 'BOUTIQUE', label: 'Boutique' },
  { value: 'HOTEL', label: 'Hôtel' },
  { value: 'PARTICULIER', label: 'Particulier' },
  { value: 'AUTRE', label: 'Autre' },
];

function parseDecimalToScaled(raw: string | number | null | undefined, scale = 2): bigint | null {
  if (raw === null || raw === undefined) return null;
  const normalized = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!normalized || !/^[+-]?\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }
  const negative = normalized.startsWith('-');
  const unsigned = normalized.replace(/^[+-]/, '');
  const [intPart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '0'.repeat(scale)).slice(0, scale);
  const digits = `${intPart || '0'}${paddedFrac}`.replace(/^0+(?=\d)/, '');
  const val = BigInt(digits || '0');
  return negative ? -val : val;
}

function formatScaled(scaled: bigint, scale = 2): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = 10n ** BigInt(scale);
  const intPart = abs / factor;
  const fracPart = (abs % factor).toString().padStart(scale, '0').replace(/0+$/, '');
  const groupedInt = intPart.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const prefix = negative ? '-' : '';
  return fracPart ? `${prefix}${groupedInt},${fracPart}` : `${prefix}${groupedInt}`;
}

function formatDecimalDisplay(raw: string | number | null | undefined): string {
  const scaled = parseDecimalToScaled(raw, 2);
  if (scaled === null) return '0';
  return formatScaled(scaled, 2);
}

function normalizeDecimalString(raw: string | number | null | undefined): string | null {
  const scaled = parseDecimalToScaled(raw, 2);
  if (scaled === null) return null;
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const intPart = (abs / 100n).toString();
  const fracPart = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${intPart}.${fracPart}`;
}

@Component({
  selector: 'app-order-create',
  imports: [RouterLink, PageHeaderComponent],
  template: `
    <section class="order-create-page">
      <app-page-header
        title="Nouvelle commande"
        subtitle="Sélectionnez un client actif, composez le panier et confirmez le paiement intégral."
      >
        <div actions class="header-actions">
          @if (showDepotSelector() && !needsDepot()) {
            <div class="depot-slot">
              <label for="order-depot" class="depot-label">Dépôt</label>
              <select id="order-depot" class="depot-select" [value]="depotId() ?? ''" (change)="onDepotChange($event)">
                <option value="">— Sélectionner —</option>
                @for (d of depots(); track d.id) {
                  <option [value]="d.id">{{ d.code }} — {{ d.name }}</option>
                }
              </select>
            </div>
          } @else if (!showDepotSelector() && auth.user()?.depot; as empDepot) {
            <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
          }
          <a [routerLink]="['/commandes']" [queryParams]="{ depot: depotId() ?? null }" class="btn-secondary">
            Retour aux commandes
          </a>
        </div>
      </app-page-header>

      @if (needsDepot()) { <div class="state-card" role="status"><p class="state-title">Veuillez sélectionner un dépôt pour créer une commande.</p><p class="state-desc">Utilisez le sélecteur « Dépôt » ci-dessus.</p></div> } @else if (!canCreate()) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Accès non autorisé</p>
          <p class="state-desc">
            Vous ne disposez pas de la permission requise (<code>orders.create</code>) pour créer une commande.
          </p>
          <a routerLink="/commandes" class="btn-secondary">Retour aux commandes</a>
        </div>
      } @else {
        @if (submitGlobalError(); as subErr) {
          <div class="alert-banner alert-banner--page" role="alert">
            <strong>Enregistrement refusé :</strong> {{ subErr }}
          </div>
        }

        @if (stockOrEmptiesErrors().length > 0 || emptiesErrorMessages().length > 0) {
          <div class="alert-banner alert-banner--page" role="alert">
            <strong>Contrôle stock / emballages :</strong>
            <ul class="error-bullet-list">
              @for (item of stockOrEmptiesErrors(); track item) {
                <li>{{ item }}</li>
              }
              @for (empMsg of emptiesErrorMessages(); track empMsg) {
                <li>{{ empMsg }}</li>
              }
            </ul>
            @if (emptiesErrorMessages().length > 0) {
              <div class="empties-fix-link">
                <a routerLink="/stock/emballages" class="btn-link">
                  Ouvrir le module Emballages vides (correction administrateur)
                </a>
              </div>
            }
          </div>
        }

        <div class="create-layout">
          <div class="main-column">
            <section class="panel-card" aria-labelledby="client-section-title">
              <div class="panel-head">
                <div>
                  <h2 id="client-section-title" class="panel-title">1. Sélection du client</h2>
                  <p class="panel-subtitle">
                    Recherchez parmi les clients actifs ou créez-en un rapidement sans quitter la commande.
                  </p>
                </div>
                <button
                  type="button"
                  class="btn-primary-orange btn-sm"
                  (click)="openQuickCustomerModal()"
                >
                  + Nouveau client
                </button>
              </div>

              <div class="search-row">
                <div class="field field--grow">
                  <label class="label" for="order-customer-search">Rechercher un client actif</label>
                  <input
                    id="order-customer-search"
                    type="search"
                    class="input"
                    placeholder="Nom, téléphone, ville ou quartier..."
                    [value]="customerQuery()"
                    (input)="onCustomerSearchInput($event)"
                  />
                </div>
                <button
                  type="button"
                  class="btn-secondary"
                  [disabled]="loadingCustomers()"
                  (click)="loadActiveCustomers(customerQuery())"
                >
                  Rechercher
                </button>
              </div>

              @if (customerFieldError(); as cErr) {
                <p class="field-error" role="alert">{{ cErr }}</p>
              }

              @if (selectedCustomer(); as chosen) {
                <div class="selected-customer-box" role="status">
                  <div class="selected-customer-box__info">
                    <span class="selected-badge">Client sélectionné</span>
                    <strong class="selected-name">{{ chosen.name }}</strong>
                    <span class="selected-meta">
                      {{ chosen.customer_type_label }} · {{ chosen.phone }} · {{ chosen.city }}
                      @if (chosen.district) {
                        ({{ chosen.district }})
                      }
                    </span>
                  </div>
                  <button
                    type="button"
                    class="btn-link"
                    (click)="clearSelectedCustomer()"
                  >
                    Changer
                  </button>
                </div>
              }

              @if (loadingCustomers()) {
                <div class="inline-state" role="status" aria-live="polite">
                  <div class="spinner" aria-hidden="true"></div>
                  <span>Chargement des clients actifs…</span>
                </div>
              } @else if (customersError(); as loadErr) {
                <div class="inline-error" role="alert">
                  <span>{{ loadErr }}</span>
                  <button type="button" class="btn-link" (click)="loadActiveCustomers(customerQuery())">
                    Réessayer
                  </button>
                </div>
              } @else if (activeCustomers().length === 0) {
                <div class="empty-box">
                  <p class="empty-box__text">Aucun client actif trouvé pour cette recherche.</p>
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    (click)="openQuickCustomerModal()"
                  >
                    + Nouveau client
                  </button>
                </div>
              } @else {
                <ul class="customer-results" role="listbox" aria-label="Clients actifs">
                  @for (cust of activeCustomers(); track cust.id) {
                    <li
                      class="customer-option"
                      [class.customer-option--selected]="selectedCustomer()?.id === cust.id"
                    >
                      <div class="customer-option__main">
                        <span class="customer-option__name">{{ cust.name }}</span>
                        <span class="customer-option__sub">
                          {{ cust.customer_type_label }} · {{ cust.phone }} · {{ cust.city }}
                          @if (cust.district) {
                            · {{ cust.district }}
                          }
                        </span>
                      </div>
                      <button
                        type="button"
                        class="btn-select"
                        (click)="selectCustomer(cust)"
                      >
                        {{ selectedCustomer()?.id === cust.id ? 'Sélectionné' : 'Choisir' }}
                      </button>
                    </li>
                  }
                </ul>
              }
            </section>

            <section class="panel-card" aria-labelledby="products-section-title">
              <div class="panel-head">
                <div>
                  <h2 id="products-section-title" class="panel-title">2. Ajout des produits</h2>
                  <p class="panel-subtitle">
                    Seuls les conditionnements autorisés par le catalogue sont proposés pour chaque produit.
                  </p>
                </div>
              </div>

              <div class="search-row">
                <div class="field field--grow">
                  <label class="label" for="order-product-search">Rechercher un produit</label>
                  <input
                    id="order-product-search"
                    type="search"
                    class="input"
                    placeholder="Nom, marque ou référence produit..."
                    [value]="productQuery()"
                    (input)="onProductSearchInput($event)"
                  />
                </div>
              </div>

              @if (loadingProducts()) {
                <div class="inline-state" role="status" aria-live="polite">
                  <div class="spinner" aria-hidden="true"></div>
                  <span>Chargement du catalogue et des stocks…</span>
                </div>
              } @else if (productsError(); as pErr) {
                <div class="inline-error" role="alert">
                  <span>{{ pErr }}</span>
                  <button type="button" class="btn-link" (click)="loadCatalogAndStock()">
                    Réessayer
                  </button>
                </div>
              } @else if (filteredProducts().length === 0) {
                <div class="empty-box">
                  <p class="empty-box__text">Aucun produit actif ne correspond à la recherche.</p>
                </div>
              } @else {
                <ul class="product-results" aria-label="Produits disponibles">
                  @for (prod of filteredProducts(); track prod.id) {
                    <li
                      class="product-option"
                      [class.product-option--selected]="stagedProduct()?.id === prod.id"
                    >
                      <div class="product-option__main">
                        <span class="product-option__name">
                          {{ prod.name }}
                          @if (prod.reference) {
                            <span class="product-ref">({{ prod.reference }})</span>
                          }
                        </span>
                        <span class="product-option__sub">
                          Marque : {{ brandLabel(prod) }} · Conditionnement : {{ packagingLabel(prod) }} · Stock disponible :
                          <strong>{{ stockDisplay(prod) }}</strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        class="btn-select"
                        (click)="stageProduct(prod)"
                      >
                        {{ stagedProduct()?.id === prod.id ? 'Sélectionné' : 'Sélectionner' }}
                      </button>
                    </li>
                  }
                </ul>
              }

              @if (stagedProduct(); as chosenProd) {
                <div class="staged-box">
                  <div class="staged-box__header">
                    <div>
                      <span class="selected-badge">Produit sélectionné</span>
                      <h3 class="staged-title">
                        {{ chosenProd.name }} — {{ brandLabel(chosenProd) }}
                      </h3>
                      <p class="staged-meta">
                        Format catalogue : <strong>{{ packagingLabel(chosenProd) }}</strong> ·
                        Stock disponible : <strong>{{ stockDisplay(chosenProd) }}</strong>
                      </p>
                    </div>
                  </div>

                  <div class="staged-controls">
                    <div class="field">
                      <label class="label" for="staged-format">Conditionnement autorisé</label>
                      <select
                        id="staged-format"
                        class="select"
                        [value]="stagedFormat()"
                        (change)="onStagedFormatChange($event)"
                      >
                        @for (fmt of stagedAllowedFormats(); track fmt.format) {
                          <option [value]="fmt.format">
                            {{ fmt.label }} ({{ formatAmount(fmt.cataloguePrice) }} FCFA)
                          </option>
                        }
                      </select>
                    </div>

                    <div class="field">
                      <label class="label" for="staged-qty">Quantité</label>
                      <input
                        id="staged-qty"
                        type="number"
                        min="1"
                        step="1"
                        class="input"
                        [value]="stagedQty()"
                        (input)="onStagedQtyInput($event)"
                      />
                    </div>

                    <div class="field">
                      <label class="label" for="staged-price">Prix accordé (FCFA)</label>
                      <input
                        id="staged-price"
                        type="text"
                        inputmode="decimal"
                        class="input"
                        [value]="stagedPriceInput()"
                        (input)="onStagedPriceInput($event)"
                      />
                    </div>

                    <div class="field field--action">
                      <button
                        type="button"
                        class="btn-primary-orange"
                        (click)="addStagedLineToCart()"
                      >
                        Ajouter au panier
                      </button>
                    </div>
                  </div>

                  @if (stagedError(); as sErr) {
                    <p class="field-error" role="alert">{{ sErr }}</p>
                  }

                  <div class="staged-preview">
                    <span>Prix réel : <strong>{{ formatAmount(stagedCataloguePrice()) }} FCFA</strong></span>
                    <span>Remise unitaire : <strong>{{ formatAmount(stagedUnitDiscount()) }} FCFA</strong></span>
                    <span>Total ligne : <strong>{{ formatAmount(stagedLineTotal()) }} FCFA</strong></span>
                    @if (stagedPriceInput() !== stagedCataloguePrice()) {
                      <button
                        type="button"
                        class="btn-link"
                        (click)="resetStagedPriceToReal()"
                      >
                        Remettre le prix réel
                      </button>
                    }
                  </div>
                </div>
              }
            </section>

            <section class="panel-card" aria-labelledby="cart-section-title">
              <div class="panel-head">
                <div>
                  <h2 id="cart-section-title" class="panel-title">3. Panier de commande</h2>
                  <p class="panel-subtitle">
                    Ajustez les quantités ou le prix accordé par ligne. Les remises et emballages se mettent à jour instantanément.
                  </p>
                </div>
                <span class="cart-badge">
                  {{ cartLines().length }} {{ cartLines().length > 1 ? 'lignes' : 'ligne' }}
                </span>
              </div>

              @if (cartFieldError(); as cartErr) {
                <p class="field-error" role="alert">{{ cartErr }}</p>
              }

              @if (cartLines().length === 0) {
                <div class="empty-box">
                  <p class="empty-box__text">Votre panier est vide. Sélectionnez un produit ci-dessus pour l'ajouter.</p>
                </div>
              } @else {
                <div class="cart-list">
                  @for (line of cartLines(); track line.uid) {
                    <article class="cart-line">
                      <div class="cart-line__top">
                        <div>
                          <strong class="cart-line__title">{{ line.productName }}</strong>
                          <span class="cart-line__sub">
                            {{ line.brandName }}
                            @if (line.productReference) {
                              · Réf. {{ line.productReference }}
                            }
                            @if (line.availableStock !== null) {
                              · Stock : {{ line.availableStock }}
                            }
                          </span>
                        </div>
                        <button
                          type="button"
                          class="btn-remove"
                          (click)="removeCartLine(line.uid)"
                        >
                          Retirer
                        </button>
                      </div>

                      <div class="cart-line__controls">
                        <div class="field">
                          <label class="label" [for]="'line-fmt-' + line.uid">Format</label>
                          <select
                            [id]="'line-fmt-' + line.uid"
                            class="select"
                            [value]="line.format"
                            (change)="onLineFormatChange(line.uid, $event)"
                          >
                            @for (fmt of line.allowedFormats; track fmt.format) {
                              <option [value]="fmt.format">{{ fmt.label }}</option>
                            }
                          </select>
                        </div>

                        <div class="field">
                          <label class="label" [for]="'line-qty-' + line.uid">Quantité</label>
                          <input
                            [id]="'line-qty-' + line.uid"
                            type="number"
                            min="1"
                            step="1"
                            class="input"
                            [value]="line.quantity"
                            (input)="onLineQtyInput(line.uid, $event)"
                          />
                        </div>

                        <div class="field">
                          <label class="label" [for]="'line-price-' + line.uid">Prix accordé (FCFA)</label>
                          <input
                            [id]="'line-price-' + line.uid"
                            type="text"
                            inputmode="decimal"
                            class="input"
                            [value]="line.appliedUnitPriceInput"
                            (input)="onLinePriceInput(line.uid, $event)"
                          />
                        </div>
                      </div>

                      @if (lineValidationMessage(line); as lMsg) {
                        <p class="field-error" role="alert">{{ lMsg }}</p>
                      }

                      <div class="cart-line__metrics">
                        <span>Prix catalogue : <strong>{{ formatAmount(line.catalogueUnitPrice) }} FCFA</strong></span>
                        <span>Prix accordé : <strong>{{ formatAmount(line.appliedUnitPriceInput) }} FCFA</strong></span>
                        <span>Réduction unitaire : <strong>{{ formatAmount(lineUnitDiscount(line)) }} FCFA</strong></span>
                        <span>Réduction ligne : <strong>{{ formatAmount(lineDiscountTotal(line)) }} FCFA</strong></span>
                        <span class="cart-line__total">
                          Total ligne : <strong>{{ formatAmount(lineTotal(line)) }} FCFA</strong>
                        </span>
                      </div>

                      <div class="cart-line__empties">
                        <span class="empty-return-label">Emballage consigné :</span>
                        @if (line.emptyReturnBottles > 0 && line.emptyReturnLabel) {
                          <span class="return-pill">
                            {{ line.emptyReturnBottles }} {{ line.emptyReturnLabel }} à retourner (lecture seule)
                          </span>
                        } @else {
                          <span class="no-return-pill">Aucun retour exigé</span>
                        }
                      </div>
                    </article>
                  }
                </div>
              }
            </section>

            <section class="panel-card" aria-labelledby="empties-section-title">
              <div class="panel-head">
                <div>
                  <h2 id="empties-section-title" class="panel-title">4. Retours d'emballages consignés</h2>
                  <p class="panel-subtitle">
                    Quantités calculées automatiquement selon les produits et conditionnements du panier. Aucun paiement de consigne n'est ajouté.
                  </p>
                </div>
              </div>

              @if (emptyReturnsSummary().length === 0) {
                <p class="muted-note">
                  Aucun retour d'emballage consigné requis pour les lignes actuelles (emballages plastiques ou panier vide).
                </p>
              } @else {
                <ul class="empties-summary-list">
                  @for (item of emptyReturnsSummary(); track item.label) {
                    <li class="empties-summary-item">
                      <span>{{ item.label }}</span>
                      <strong>{{ item.bottles }}</strong>
                    </li>
                  }
                </ul>
              }

              <div class="field">
                <label class="label" for="empty-returns-note">
                  Observation sur les retours constatés (facultatif)
                </label>
                <input
                  id="empty-returns-note"
                  type="text"
                  class="input"
                  placeholder="Ex. Retours vérifiés avec le client au dépôt..."
                  [value]="emptyReturnObservation()"
                  (input)="onEmptyReturnObservationInput($event)"
                />
              </div>
            </section>
          </div>

          <aside class="panel-card panel-card--side" aria-labelledby="order-summary-title">
            <h2 id="order-summary-title" class="panel-title">Récapitulatif et validation</h2>

            <dl class="summary-list">
              <div class="summary-row">
                <dt>Client</dt>
                <dd>{{ selectedCustomer()?.name || 'Non sélectionné' }}</dd>
              </div>
              <div class="summary-row">
                <dt>Téléphone</dt>
                <dd>{{ selectedCustomer()?.phone || '—' }}</dd>
              </div>
              <div class="summary-row">
                <dt>Localisation</dt>
                <dd>
                  @if (selectedCustomer(); as c) {
                    {{ c.city }}{{ c.district ? ' — ' + c.district : '' }}
                  } @else {
                    —
                  }
                </dd>
              </div>
              <div class="summary-row">
                <dt>Nombre de lignes</dt>
                <dd>{{ cartLines().length }}</dd>
              </div>
              <div class="summary-row">
                <dt>Total catalogue</dt>
                <dd>{{ totalCatalogueFormatted() }} FCFA</dd>
              </div>
              <div class="summary-row">
                <dt>Total réductions</dt>
                <dd>{{ totalDiscountFormatted() }} FCFA</dd>
              </div>
              <div class="summary-row summary-row--highlight">
                <dt>Total à payer</dt>
                <dd>{{ totalPaidFormatted() }} FCFA</dd>
              </div>
              <div class="summary-row">
                <dt>Statut à l'enregistrement</dt>
                <dd><span class="badge badge--validated">VALIDÉ</span></dd>
              </div>
              <div class="summary-row">
                <dt>Paiement</dt>
                <dd><span class="badge badge--paid">PAYÉ</span></dd>
              </div>
            </dl>

            <div class="payment-init-section">
  <h3 class="payment-init-title">Paiement</h3>
  <div class="field">
    <label class="label" for="order-advance-amount">Montant avancé (laisser vide si tout payé)</label>
    <input
      id="order-advance-amount"
      type="text"
      inputmode="decimal"
      class="input"
      placeholder="Ex. 50 000"
      [value]="advanceAmountInput()"
      (input)="onAdvanceAmountInput($event)"
    />
    @if (advanceAmountError(); as aErr) {
      <p class="field-error" role="alert">{{ aErr }}</p>
    }
  </div>
  <button
    type="button"
    class="btn-primary-orange btn-submit-order"
    [disabled]="submittingOrder()"
    (click)="submitOrder()"
  >
    {{ submittingOrder() ? 'Enregistrement en cours…' : 'Confirmer' }}
  </button>
</div>
          </aside>
        </div>
      }

      @if (quickModalOpen()) {
        <div
          class="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-customer-title"
        >
          <div class="modal-card">
            <div class="modal-head">
              <h2 id="quick-customer-title" class="modal-title">Création rapide d'un client</h2>
              <button
                type="button"
                class="modal-close"
                aria-label="Fermer"
                [disabled]="creatingCustomer()"
                (click)="closeQuickCustomerModal()"
              >
                ×
              </button>
            </div>

            @if (quickGlobalError(); as qErr) {
              <div class="alert-banner" role="alert">{{ qErr }}</div>
            }

            <form class="quick-form" (submit)="onCreateQuickCustomer($event)" novalidate>
              <div class="field">
                <label class="label" for="qc-name">
                  Nom du client ou établissement <span class="req">*</span>
                </label>
                <input
                  id="qc-name"
                  type="text"
                  class="input"
                  [class.input--invalid]="hasQuickError('name')"
                  [value]="qcName()"
                  (input)="onQuickInput('name', $event)"
                  placeholder="Ex. Bar Le Refuge"
                />
                @for (msg of quickFieldErrors('name'); track msg) {
                  <span class="field-error" role="alert">{{ msg }}</span>
                }
              </div>

              <div class="quick-grid">
                <div class="field">
                  <label class="label" for="qc-type">
                    Type <span class="req">*</span>
                  </label>
                  <select
                    id="qc-type"
                    class="select"
                    [value]="qcType()"
                    (change)="onQuickTypeChange($event)"
                  >
                    @for (t of customerTypes; track t.value) {
                      <option [value]="t.value">{{ t.label }}</option>
                    }
                  </select>
                </div>

                <div class="field">
                  <label class="label" for="qc-phone">
                    Téléphone <span class="req">*</span>
                  </label>
                  <input
                    id="qc-phone"
                    type="tel"
                    class="input"
                    [class.input--invalid]="hasQuickError('phone')"
                    [value]="qcPhone()"
                    (input)="onQuickInput('phone', $event)"
                    placeholder="Ex. +237 6XX XXX XXX"
                  />
                  @for (msg of quickFieldErrors('phone'); track msg) {
                    <span class="field-error" role="alert">{{ msg }}</span>
                  }
                </div>

                <div class="field">
                  <label class="label" for="qc-city">
                    Ville <span class="req">*</span>
                  </label>
                  <input
                    id="qc-city"
                    type="text"
                    class="input"
                    [class.input--invalid]="hasQuickError('city')"
                    [value]="qcCity()"
                    (input)="onQuickInput('city', $event)"
                    placeholder="Ex. Douala"
                  />
                  @for (msg of quickFieldErrors('city'); track msg) {
                    <span class="field-error" role="alert">{{ msg }}</span>
                  }
                </div>

                <div class="field">
                  <label class="label" for="qc-district">
                    Quartier <span class="opt">(facultatif)</span>
                  </label>
                  <input
                    id="qc-district"
                    type="text"
                    class="input"
                    [class.input--invalid]="hasQuickError('district')"
                    [value]="qcDistrict()"
                    (input)="onQuickInput('district', $event)"
                    placeholder="Ex. Bonabéri"
                  />
                  @for (msg of quickFieldErrors('district'); track msg) {
                    <span class="field-error" role="alert">{{ msg }}</span>
                  }
                </div>
              </div>

              <div class="modal-actions">
                <button
                  type="button"
                  class="btn-secondary"
                  [disabled]="creatingCustomer()"
                  (click)="closeQuickCustomerModal()"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  class="btn-primary-orange"
                  [disabled]="creatingCustomer()"
                >
                  {{ creatingCustomer() ? 'Enregistrement…' : 'Enregistrer et sélectionner' }}
                </button>
              </div>
            </form>
          </div>
        </div>
      }
    </section>
  `,
  styles: [`
    .order-create-page {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .header-actions { display: flex; align-items: flex-end; gap: 0.6rem; flex-wrap: wrap; }
    .depot-slot { display: flex; flex-direction: column; gap: 0.25rem; min-width: 14rem; }
    .depot-label { font-size: 0.75rem; font-weight: 600; color: var(--jd-muted, #5b6b82); }
    .depot-select { border: 1px solid var(--jd-border, #e3e8f0); border-radius: 8px; background: #ffffff; color: var(--jd-text, #1f2a44); padding: 0.5rem 0.7rem; font-size: 0.88rem; font-family: inherit; cursor: pointer; }
    .depot-badge { display: inline-flex; align-items: center; padding: 0.42rem 0.65rem; border-radius: 8px; background: var(--jd-bg, #f4f7fc); border: 1px solid var(--jd-border, #e3e8f0); font-size: 0.82rem; font-weight: 600; color: var(--jd-navy, #0a2a66); white-space: nowrap; }

    .create-layout {
      display: grid;
      grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr);
      gap: 1.25rem;
      align-items: start;
    }

    .main-column {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
      min-width: 0;
    }

    .panel-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 1.2rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }

    .panel-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .panel-title {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .panel-subtitle {
      margin: 0.2rem 0 0;
      font-size: 0.84rem;
      color: #64748b;
    }

    .btn-primary-orange {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.58rem 1rem;
      border-radius: 8px;
      border: 1px solid var(--jd-orange, #f97316);
      background: var(--jd-orange, #f97316);
      color: #ffffff;
      font-weight: 600;
      font-size: 0.88rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-primary-orange:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .btn-submit-order {
      width: 100%;
      padding: 0.72rem 1.1rem;
      font-size: 0.94rem;
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.54rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.86rem;
      text-decoration: none;
      cursor: pointer;
    }

    .btn-secondary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .btn-sm {
      padding: 0.45rem 0.85rem;
      font-size: 0.82rem;
    }

    .btn-link {
      border: none;
      background: transparent;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.84rem;
      text-decoration: underline;
      cursor: pointer;
      padding: 0;
    }

    .btn-remove {
      border: 1px solid #fecaca;
      background: #fff5f5;
      color: #b91c1c;
      border-radius: 6px;
      padding: 0.32rem 0.65rem;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
    }

    .btn-remove:hover {
      background: #fee2e2;
    }

    .search-row {
      display: flex;
      gap: 0.65rem;
      align-items: flex-end;
      flex-wrap: wrap;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.32rem;
      min-width: 0;
      flex: 1 1 150px;
    }

    .field--grow {
      flex: 1 1 220px;
    }

    .field--action {
      flex: 0 0 auto;
    }

    .label {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
    }

    .req {
      color: #dc2626;
    }

    .opt {
      color: #64748b;
      font-weight: 400;
      font-size: 0.76rem;
    }

    .input,
    .select,
    .textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.5rem 0.68rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.86rem;
      font-family: inherit;
    }

    .textarea {
      resize: vertical;
    }

    .input:focus,
    .select:focus,
    .textarea:focus {
      outline: none;
      border-color: var(--jd-navy, #0a2a66);
      box-shadow: 0 0 0 2px rgba(10, 42, 102, 0.12);
    }

    .input--invalid {
      border-color: #dc2626;
      background: #fffafa;
    }

    .field-error {
      margin: 0;
      font-size: 0.8rem;
      color: #dc2626;
      font-weight: 500;
    }

    .selected-customer-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.75rem 0.9rem;
      border-radius: 10px;
      border: 1px solid #bfdbfe;
      background: #eff6ff;
    }

    .selected-customer-box__info {
      display: flex;
      flex-direction: column;
      gap: 0.12rem;
      min-width: 0;
    }

    .selected-badge {
      font-size: 0.7rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-navy, #0a2a66);
      letter-spacing: 0.04em;
    }

    .selected-name {
      font-size: 0.94rem;
      color: #0f172a;
    }

    .selected-meta {
      font-size: 0.8rem;
      color: #475569;
    }

    .customer-results,
    .product-results {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      max-height: 240px;
      overflow-y: auto;
    }

    .customer-option,
    .product-option {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.6rem 0.8rem;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      background: #f8fafc;
    }

    .customer-option--selected,
    .product-option--selected {
      border-color: var(--jd-navy, #0a2a66);
      background: #eff6ff;
    }

    .customer-option__main,
    .product-option__main {
      display: flex;
      flex-direction: column;
      gap: 0.12rem;
      min-width: 0;
    }

    .customer-option__name,
    .product-option__name {
      font-weight: 700;
      font-size: 0.86rem;
      color: #0f172a;
    }

    .product-ref {
      color: #64748b;
      font-weight: 500;
      font-size: 0.8rem;
    }

    .customer-option__sub,
    .product-option__sub {
      font-size: 0.78rem;
      color: #64748b;
    }

    .btn-select {
      padding: 0.36rem 0.7rem;
      border-radius: 6px;
      border: 1px solid var(--jd-navy, #0a2a66);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }

    .btn-select:hover {
      background: var(--jd-navy, #0a2a66);
      color: #ffffff;
    }

    .staged-box {
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      background: #f8fafc;
      padding: 0.9rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .staged-title {
      margin: 0.15rem 0 0;
      font-size: 0.95rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .staged-meta {
      margin: 0.2rem 0 0;
      font-size: 0.8rem;
      color: #475569;
    }

    .staged-controls {
      display: flex;
      gap: 0.65rem;
      align-items: flex-end;
      flex-wrap: wrap;
    }

    .staged-preview {
      display: flex;
      gap: 1rem;
      flex-wrap: wrap;
      font-size: 0.8rem;
      color: #334155;
      padding-top: 0.45rem;
      border-top: 1px solid #e2e8f0;
    }

    .cart-badge {
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      background: #eff6ff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.78rem;
      font-weight: 700;
    }

    .cart-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .cart-line {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 0.85rem 1rem;
      background: #ffffff;
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .cart-line__top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.6rem;
    }

    .cart-line__title {
      display: block;
      font-size: 0.9rem;
      color: #0f172a;
    }

    .cart-line__sub {
      display: block;
      font-size: 0.78rem;
      color: #64748b;
      margin-top: 0.1rem;
    }

    .cart-line__controls {
      display: flex;
      gap: 0.65rem;
      flex-wrap: wrap;
    }

    .cart-line__metrics {
      display: flex;
      gap: 0.85rem 1.2rem;
      flex-wrap: wrap;
      font-size: 0.8rem;
      color: #334155;
      padding-top: 0.5rem;
      border-top: 1px solid #f1f5f9;
    }

    .cart-line__total {
      color: var(--jd-navy, #0a2a66);
    }

    .cart-line__empties {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
      font-size: 0.78rem;
    }

    .empty-return-label {
      color: #64748b;
      font-weight: 600;
    }

    .return-pill {
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      background: #fff7ed;
      border: 1px solid #fed7aa;
      color: #9a3412;
      font-weight: 600;
    }

    .no-return-pill {
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
      background: #f1f5f9;
      color: #475569;
      font-weight: 500;
    }

    .empties-summary-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    .empties-summary-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.5rem 0.75rem;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      font-size: 0.85rem;
    }

    .muted-note {
      margin: 0;
      font-size: 0.84rem;
      color: #64748b;
    }

    .summary-list {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
    }

    .summary-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding-bottom: 0.45rem;
      border-bottom: 1px solid #f1f5f9;
      font-size: 0.86rem;
    }

    .summary-row--highlight {
      padding-top: 0.2rem;
      font-size: 0.96rem;
    }

    .summary-row--highlight dt,
    .summary-row--highlight dd {
      color: var(--jd-navy, #0a2a66);
      font-weight: 700;
    }

    .summary-row dt {
      color: #64748b;
      font-weight: 600;
    }

    .payment-init-section {
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
      padding: 0.75rem 0.9rem;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
    }
    .payment-init-title {
      margin: 0 0 0.3rem;
      font-size: 0.85rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .payment-buttons-row {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .payment-advance-box {
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
      padding: 0.75rem 0.9rem;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
    }

    .btn-success {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.56rem 1rem;
      border-radius: 8px;
      border: 1px solid #16a34a;
      background: #16a34a;
      color: #ffffff;
      font-weight: 600;
      font-size: 0.88rem;
      cursor: pointer;
    }
    .btn-success:hover:not(:disabled) { filter: brightness(0.95); }
    .btn-success:disabled { opacity: 0.55; cursor: not-allowed; }

    .summary-row dd {
      margin: 0;
      color: #0f172a;
      font-weight: 600;
      text-align: right;
    }

    .badge {
      display: inline-block;
      padding: 0.18rem 0.5rem;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 700;
    }

    .badge--paid {
      background: #dcfce7;
      color: #166534;
    }

    .badge--validated {
      background: #eff6ff;
      color: var(--jd-navy, #0a2a66);
    }

    .alert-banner {
      padding: 0.75rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.86rem;
      font-weight: 600;
    }

    .alert-banner--page {
      background: #fff5f5;
    }

    .error-bullet-list {
      margin: 0.35rem 0 0;
      padding-left: 1.25rem;
      font-weight: 500;
    }

    .empties-fix-link {
      margin-top: 0.5rem;
    }

    .inline-state,
    .inline-error,
    .empty-box {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.8rem 0.95rem;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      font-size: 0.85rem;
      color: #475569;
    }

    .inline-error {
      border-color: #fecaca;
      background: #fef2f2;
      color: #991b1b;
      justify-content: space-between;
    }

    .empty-box {
      flex-direction: column;
      align-items: center;
      text-align: center;
    }

    .empty-box__text {
      margin: 0;
    }

    .state-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 2rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
    }

    .state-card--error {
      border-color: #fecaca;
      background: #fffafa;
    }

    .state-title {
      margin: 0;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .state-desc {
      margin: 0;
      max-width: 480px;
      font-size: 0.88rem;
      color: #64748b;
    }

    .spinner {
      width: 20px;
      height: 20px;
      border: 2.5px solid #e2e8f0;
      border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px;
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 9500;
      background: rgba(15, 23, 42, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }

    .modal-card {
      width: min(100%, 520px);
      background: #ffffff;
      border-radius: 12px;
      padding: 1.25rem 1.4rem;
      box-shadow: 0 20px 35px rgba(15, 23, 42, 0.22);
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .modal-title {
      margin: 0;
      font-size: 1.02rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .modal-close {
      border: none;
      background: transparent;
      font-size: 1.35rem;
      line-height: 1;
      color: #64748b;
      cursor: pointer;
      padding: 0.15rem 0.35rem;
    }

    .quick-form {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .quick-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem 0.9rem;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.65rem;
      padding-top: 0.35rem;
      flex-wrap: wrap;
    }

    @media (max-width: 960px) {
      .create-layout {
        grid-template-columns: 1fr;
      }
    }

    @media (max-width: 560px) {
      .quick-grid {
        grid-template-columns: 1fr;
      }
    }
  `],
})
export class OrderCreateComponent implements OnInit, OnDestroy {
  private readonly customersApi = inject(CustomersApiService);
  private readonly ordersApi = inject(OrdersApiService);
  private readonly catalogApi = inject(CatalogApiService) as unknown as {
    getProducts?: (params?: Record<string, unknown>, depotId?: number | null) => unknown;
    listProducts?: (params?: Record<string, unknown>, depotId?: number | null) => unknown;
  };
  private readonly stockApi = inject(StockApiService) as unknown as {
    getStockLevels?: (params?: Record<string, unknown>, depotId?: number | null) => unknown;
    listStock?: (params?: Record<string, unknown>, depotId?: number | null) => unknown;
  };
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly customerTypes = QUICK_CUSTOMER_TYPES;
  protected readonly formatAmount = formatDecimalDisplay;

  protected readonly canCreate = computed<boolean>(() =>
    this.auth.hasPermission('orders.create'),
  );

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly paymentMode = signal<'NONE' | 'AVANCE'>('NONE');
  protected readonly advanceAmountInput = signal<string>('');
  protected readonly advanceAmountError = signal<string | null>(null);

  protected readonly initialPaymentInput = signal<string>('');
  protected readonly initialPaymentError = signal<string | null>(null);
  protected readonly paymentMethodInput = signal<string>('');
  protected readonly paymentNoteInput = signal<string>('');

  private readonly destroy$ = new Subject<void>();
  private readonly depotService = inject(DepotService);
  private readonly route = inject(ActivatedRoute);

  protected readonly customerQuery = signal<string>('');
  protected readonly activeCustomers = signal<CustomerItem[]>([]);
  protected readonly selectedCustomer = signal<CustomerItem | null>(null);
  protected readonly loadingCustomers = signal<boolean>(false);
  protected readonly customersError = signal<string | null>(null);
  protected readonly customerFieldError = signal<string | null>(null);
  
  // Plus de signal notes()
  
  protected readonly products = signal<CatalogProductRecord[]>([]);
  protected readonly productQuery = signal<string>('');
  protected readonly loadingProducts = signal<boolean>(false);
  protected readonly productsError = signal<string | null>(null);

  protected readonly stagedProduct = signal<CatalogProductRecord | null>(null);
  protected readonly stagedFormat = signal<OrderLineFormat>('PACK');
  protected readonly stagedQty = signal<number>(1);
  protected readonly stagedPriceInput = signal<string>('0');
  protected readonly stagedError = signal<string | null>(null);

  protected readonly cartLines = signal<DraftOrderLine[]>([]);
  protected readonly cartFieldError = signal<string | null>(null);
  protected readonly emptyReturnObservation = signal<string>('');

  // Plus de paymentConfirmed ni paymentConfirmError
  protected readonly submittingOrder = signal<boolean>(false);
  protected readonly submitGlobalError = signal<string | null>(null);
  protected readonly stockOrEmptiesErrors = signal<string[]>([]);
  protected readonly emptiesErrorMessages = signal<string[]>([]);

  protected readonly quickModalOpen = signal<boolean>(false);
  protected readonly creatingCustomer = signal<boolean>(false);
  protected readonly quickGlobalError = signal<string | null>(null);
  protected readonly quickErrors = signal<Record<string, string[]>>({});

  protected readonly qcName = signal<string>('');
  protected readonly qcType = signal<CustomerType>('AUTRE');
  protected readonly qcPhone = signal<string>('');
  protected readonly qcCity = signal<string>('');
  protected readonly qcDistrict = signal<string>('');

  protected readonly filteredProducts = computed<CatalogProductRecord[]>(() => {
    const q = this.productQuery().trim().toLowerCase();
    const list = this.products().filter((p) => p.is_active !== false);
    if (!q) return list;
    return list.filter((p) => {
      const hay = `${p.name} ${p.reference ?? ''} ${this.brandLabel(p)}`.toLowerCase();
      return hay.includes(q);
    });
  });

  protected readonly stagedAllowedFormats = computed<FormatChoice[]>(() => {
    const p = this.stagedProduct();
    return p ? this.computeAllowedFormats(p) : [];
  });

  protected readonly stagedCataloguePrice = computed<string>(() => {
    const chosen = this.stagedAllowedFormats().find((f) => f.format === this.stagedFormat());
    return chosen?.cataloguePrice ?? '0.00';
  });

  protected readonly stagedUnitDiscount = computed<string>(() => {
    const cat = parseDecimalToScaled(this.stagedCataloguePrice(), 2);
    const app = parseDecimalToScaled(this.stagedPriceInput(), 2);
    if (cat === null || app === null) return '0.00';
    const diff = cat - app;
    return formatScaled(diff > 0n ? diff : 0n, 2);
  });

  protected readonly stagedLineTotal = computed<string>(() => {
    const qty = Math.max(0, Math.floor(this.stagedQty() || 0));
    const app = parseDecimalToScaled(this.stagedPriceInput(), 2);
    if (qty <= 0 || app === null) return '0.00';
    return formatScaled(BigInt(qty) * app, 2);
  });

  protected readonly emptyReturnsSummary = computed<Array<{ label: string; bottles: number }>>(() => {
    const map = new Map<string, number>();
    for (const line of this.cartLines()) {
      if (line.emptyReturnBottles > 0 && line.emptyReturnLabel) {
        const current = map.get(line.emptyReturnLabel) ?? 0;
        map.set(line.emptyReturnLabel, current + line.emptyReturnBottles);
      }
    }
    return Array.from(map.entries()).map(([label, bottles]) => ({ label, bottles }));
  });

  protected readonly totalCatalogueFormatted = computed<string>(() => {
    let sum = 0n;
    for (const line of this.cartLines()) {
      const qty = Math.max(0, Math.floor(line.quantity || 0));
      const cat = parseDecimalToScaled(line.catalogueUnitPrice, 2);
      if (qty > 0 && cat !== null) {
        sum += BigInt(qty) * cat;
      }
    }
    return formatScaled(sum, 2);
  });

  protected readonly totalPaidFormatted = computed<string>(() => {
    let sum = 0n;
    for (const line of this.cartLines()) {
      const qty = Math.max(0, Math.floor(line.quantity || 0));
      const app = parseDecimalToScaled(line.appliedUnitPriceInput, 2);
      if (qty > 0 && app !== null) {
        sum += BigInt(qty) * app;
      }
    }
    return formatScaled(sum, 2);
  });

  protected readonly totalDiscountFormatted = computed<string>(() => {
    const cat = parseDecimalToScaled(this.totalCatalogueFormatted(), 2) ?? 0n;
    const paid = parseDecimalToScaled(this.totalPaidFormatted(), 2) ?? 0n;
    const diff = cat - paid;
    return formatScaled(diff > 0n ? diff : 0n, 2);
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

      if (this.needsDepot()) {
        this.activeCustomers.set([]);
        this.products.set([]);
        return;
      }

      if (this.canCreate()) {
        this.loadActiveCustomers(this.customerQuery());
        this.loadCatalogAndStock();
      }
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
      queryParams: { depot: valid },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    this.selectedCustomer.set(null);
    this.stagedProduct.set(null);
    this.cartLines.set([]);
    this.initialPaymentInput.set('');
    this.initialPaymentError.set(null);
    this.paymentMethodInput.set('');
    this.paymentNoteInput.set('');
  }

  protected onInitialPaymentInput(event: Event): void {
    this.initialPaymentInput.set((event.target as HTMLInputElement).value);
    this.initialPaymentError.set(null);
  }

  protected onPaymentMethodInput(event: Event): void {
    this.paymentMethodInput.set((event.target as HTMLInputElement).value);
  }

  protected onPaymentNoteInput(event: Event): void {
    this.paymentNoteInput.set((event.target as HTMLInputElement).value);
  }

  protected enterAdvanceMode(): void {
    this.paymentMode.set('AVANCE');
    this.advanceAmountInput.set('');
    this.advanceAmountError.set(null);
  }

  protected cancelAdvanceMode(): void {
    this.paymentMode.set('NONE');
    this.advanceAmountInput.set('');
    this.advanceAmountError.set(null);
  }

  protected onAdvanceAmountInput(event: Event): void {
    this.advanceAmountInput.set((event.target as HTMLInputElement).value);
    this.advanceAmountError.set(null);
  }

  protected submitOrderUnpaid(): void {
    this.submitOrderWithMode('none');
  }

  protected submitOrderPaidFull(): void {
    this.submitOrderWithMode('paid_full');
  }

  protected submitOrderWithAdvance(): void {
    const raw = this.advanceAmountInput().trim();
    if (!raw || !/^\\d+(\\.\\d+)?$/.test(raw)) {
      this.advanceAmountError.set('Le montant doit etre un nombre strictement positif.');
      return;
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      this.advanceAmountError.set('Le montant doit etre un nombre strictement positif.');
      return;
    }
    this.submitOrderWithMode('advance');
  }

  protected submitOrder(): void {
  if (this.submittingOrder()) return;
  this.submitGlobalError.set(null);
  this.stockOrEmptiesErrors.set([]);
  this.emptiesErrorMessages.set([]);
  this.customerFieldError.set(null);
  this.cartFieldError.set(null);
  this.advanceAmountError.set(null);

  let hasClientError = false;
  const customer = this.selectedCustomer();
  if (!customer) {
    this.customerFieldError.set('Veuillez sélectionner un client actif.');
    hasClientError = true;
  }
  const lines = this.cartLines();
  if (lines.length === 0) {
    this.cartFieldError.set('Ajoutez au moins un produit au panier avant d’enregistrer.');
    hasClientError = true;
  }

  const payloadLines: OrderCreateLinePayload[] = [];
  for (const line of lines) {
    const qty = Math.floor(line.quantity);
    const priceScaled = parseDecimalToScaled(line.appliedUnitPriceInput, 2);
    const priceStr = normalizeDecimalString(line.appliedUnitPriceInput);
    if (!Number.isFinite(qty) || qty <= 0 || priceScaled === null || priceScaled <= 0n || !priceStr) {
      this.cartFieldError.set('Vérifiez la quantité et le prix accordé sur « ' + line.productName + ' ».');
      hasClientError = true;
      break;
    }
    payloadLines.push({ product: line.productId, format: line.format, quantity: qty, applied_unit_price: priceStr });
  }

  if (hasClientError || !customer) {
    this.submitGlobalError.set('Veuillez corriger les éléments signalés avant d’enregistrer.');
    return;
  }

  const combinedNotes = this.emptyReturnObservation().trim()
    ? 'Retours : ' + this.emptyReturnObservation().trim()
    : '';

  const rawAdv = this.advanceAmountInput().trim();
  let paidFull = false;
  let initialPayment: number | undefined;
  if (rawAdv !== '') {
    if (!/^\d+(\.\d+)?$/.test(rawAdv)) {
      this.advanceAmountError.set('Le montant doit être un nombre strictement positif.');
      return;
    }
    const advNum = Number(rawAdv);
    if (!Number.isFinite(advNum) || advNum <= 0) {
      this.advanceAmountError.set('Le montant doit être un nombre strictement positif.');
      return;
    }
    const totalScaled = parseDecimalToScaled(this.totalPaidFormatted(), 2) ?? 0n;
    const advScaled = BigInt(Math.round(advNum * 100));
    if (advScaled >= totalScaled) {
      paidFull = true;
    } else {
      initialPayment = advNum;
    }
  } else {
    paidFull = true;
  }

  const method = this.paymentMethodInput().trim();
  const payNote = this.paymentNoteInput().trim();

  this.submittingOrder.set(true);
  const payload = {
    customer: customer.id,
    notes: combinedNotes || undefined,
    lines: payloadLines,
    ...(paidFull ? { paid_full: true } : {}),
    ...(initialPayment !== undefined ? { initial_payment: initialPayment } : {}),
    ...(method ? { payment_method: method } : {}),
    ...(payNote ? { payment_note: payNote } : {}),
  };

  this.ordersApi.create(payload, this.depotId()).subscribe({
    next: (createdOrder) => {
      this.submittingOrder.set(false);
      this.advanceAmountInput.set('');
      this.advanceAmountError.set(null);
      this.toast.success('Commande ' + createdOrder.reference + ' enregistrée.');
      void this.router.navigate(['/commandes', createdOrder.id], { queryParams: { depot: this.depotId() ?? null }, queryParamsHandling: 'merge' });
    },
    error: (err: ApiError) => {
      this.submittingOrder.set(false);
      const msg = err?.message || 'Erreur lors de l’enregistrement de la commande.';
      this.submitGlobalError.set(msg);
      this.toast.error(msg);
      if (err?.errors && typeof err.errors === 'object') {
        if (Array.isArray(err.errors['customer']) && err.errors['customer'].length > 0) {
          this.customerFieldError.set(err.errors['customer'].join(' '));
        }
        const extra: string[] = [];
        for (const key of ['stock', 'empties', 'lines', 'product', 'format', 'quantity', 'applied_unit_price']) {
          const msgs = err.errors[key];
          if (Array.isArray(msgs) && msgs.length > 0) extra.push(key + ' : ' + msgs.join(' '));
        }
        this.stockOrEmptiesErrors.set(extra);
      }
    },
  });
}

  protected submitOrderWithMode(mode: 'none' | 'paid_full' | 'advance'): void {
    if (this.submittingOrder()) return;

    this.submitGlobalError.set(null);
    this.stockOrEmptiesErrors.set([]);
    this.emptiesErrorMessages.set([]);
    this.customerFieldError.set(null);
    this.cartFieldError.set(null);

    let hasClientError = false;
    const customer = this.selectedCustomer();
    if (!customer) {
      this.customerFieldError.set('Veuillez sélectionner un client actif.');
      hasClientError = true;
    }

    const lines = this.cartLines();
    if (lines.length === 0) {
      this.cartFieldError.set('Ajoutez au moins un produit au panier avant d’enregistrer.');
      hasClientError = true;
    }

    const payloadLines: OrderCreateLinePayload[] = [];
    for (const line of lines) {
      if (line.format === 'HALF') {
        const prod = this.products().find((p) => p.id === line.productId);
        if (prod && !this.isCrateWithHalfPack(prod)) {
          this.cartFieldError.set(
            `Demi-conditionnement indisponible pour « ${line.productName} ». ` +
            `Choisissez PACK ou UNIT pour cette ligne.`,
          );
          hasClientError = true;
          break;
        }
      }
      const qty = Math.floor(line.quantity);
      const priceScaled = parseDecimalToScaled(line.appliedUnitPriceInput, 2);
      const priceStr = normalizeDecimalString(line.appliedUnitPriceInput);
      if (!Number.isFinite(qty) || qty <= 0 || priceScaled === null || priceScaled <= 0n || !priceStr) {
        this.cartFieldError.set(
          `Vérifiez la quantité et le prix accordé (strictement positif) sur « ${line.productName} ».`,
        );
        hasClientError = true;
        break;
      }
      payloadLines.push({
        product: line.productId,
        format: line.format,
        quantity: qty,
        applied_unit_price: priceStr,
      });
    }

    if (hasClientError || !customer) {
      this.submitGlobalError.set('Veuillez corriger les éléments signalés avant d’enregistrer.');
      return;
    }

    const combinedNotes = this.emptyReturnObservation().trim()
      ? `Retours : ${this.emptyReturnObservation().trim()}`
      : '';

    this.initialPaymentError.set(null);
    const rawInitPay = this.initialPaymentInput().trim();
    let initPayValue: number | undefined;
    if (rawInitPay !== '') {
      if (!/^\d+(\.\d+)?$/.test(rawInitPay)) {
        this.initialPaymentError.set('Le montant du paiement initial doit être un nombre positif.');
        return;
      }
      const parsed = Number(rawInitPay);
      if (!Number.isFinite(parsed) || parsed < 0) {
        this.initialPaymentError.set('Le montant du paiement initial doit être un nombre positif.');
        return;
      }
      if (parsed > 0) { initPayValue = parsed; }
    }
    const method = this.paymentMethodInput().trim();
    const payNote = this.paymentNoteInput().trim();

    let paidFull = false;
    if (mode === 'paid_full') {
      paidFull = true;
      initPayValue = undefined;
    } else if (mode === 'advance') {
      const advRaw = this.advanceAmountInput().trim();
      const advNum = Number(advRaw);
      if (!Number.isFinite(advNum) || advNum <= 0) {
        this.advanceAmountError.set('Le montant doit etre un nombre strictement positif.');
        this.submittingOrder.set(false);
        return;
      }
      initPayValue = advNum;
    } else {
      initPayValue = undefined;
    }

    this.submittingOrder.set(true);
    const payload = {
      customer: customer.id,
      notes: combinedNotes || undefined,
      lines: payloadLines,
      ...(paidFull ? { paid_full: true } : {}),
      ...(initPayValue !== undefined ? { initial_payment: initPayValue } : {}),
      ...(method ? { payment_method: method } : {}),
      ...(payNote ? { payment_note: payNote } : {}),
    };

    this.ordersApi
      .create(payload, this.depotId())
      .subscribe({
        next: (createdOrder) => {
          this.submittingOrder.set(false);
          this.toast.success(`Commande ${createdOrder.reference} enregistrée (VALIDÉ / PAYÉ).`);
          void this.router.navigate(['/commandes', createdOrder.id], { queryParams: { depot: this.depotId() ?? null }, queryParamsHandling: 'merge' });
        },
        error: (err: ApiError) => {
          this.submittingOrder.set(false);
          const msg = err?.message || 'Erreur lors de l’enregistrement de la commande.';
          this.submitGlobalError.set(msg);
          this.toast.error(msg);

          if (err?.errors && typeof err.errors === 'object') {
            if (Array.isArray(err.errors['customer']) && err.errors['customer'].length > 0) {
              this.customerFieldError.set(err.errors['customer'].join(' '));
            }
            const extraMessages: string[] = [];
            for (const key of ['stock', 'empties', 'lines', 'product', 'format', 'quantity', 'applied_unit_price']) {
              const msgs = err.errors[key];
              if (Array.isArray(msgs) && msgs.length > 0) {
                extraMessages.push(`${key === 'stock' ? 'Stock' : key === 'empties' ? 'Emballages' : key} : ${msgs.join(' ')}`);
              }
            }
            this.stockOrEmptiesErrors.set(extraMessages);
          }
        },
      });
  }

  protected brandLabel(p: CatalogProductRecord): string {
    if (typeof p.brand_name === 'string' && p.brand_name.trim()) {
      return p.brand_name.trim();
    }
    if (typeof p.brand === 'string' && p.brand.trim()) {
      return p.brand.trim();
    }
    if (p.brand && typeof p.brand === 'object' && p.brand.name) {
      return p.brand.name;
    }
    return '—';
  }

  protected packagingLabel(p: CatalogProductRecord): string {
    if (typeof p.packaging_label === 'string' && p.packaging_label.trim()) {
      return p.packaging_label.trim();
    }
    const raw = (p.packaging_type ?? '').toUpperCase();
    if (raw.includes('CRATE') || raw.includes('CASIER')) return 'Casier';
    if (raw.includes('CARTON')) return 'Carton';
    if (raw.includes('PLASTIC')) return 'Emballage plastique';
    return raw || 'Conditionnement standard';
  }

  protected unitsPerPackValue(p: CatalogProductRecord): number {
    const raw = p.units_per_pack ?? p.pack_size ?? 1;
    const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
  }

  protected stockDisplay(p: CatalogProductRecord): string {
    const val = this.extractAvailableStock(p);
    return val === null ? '—' : String(val);
  }

  private extractAvailableStock(p: CatalogProductRecord): number | null {
    const raw = p.available_stock ?? p.stock_quantity ?? p.quantity_in_stock;
    if (raw === null || raw === undefined || raw === '') return null;
    const n = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  private isCrate(p: CatalogProductRecord): boolean {
    const packType = (p.packaging_type ?? '').toUpperCase();
    return packType.includes('CRATE') || packType.includes('CASIER');
  }

  /**
   * Contrat backend strict (cf. contexte) :
   *   packaging_type === 'CRATE' ET sale_price_half_pack !== null
   *   → sinon le backend renverra 400 "Demi-conditionnement indisponible".
   * On ne se base PAS sur des flags inventés (has_half_pack/allow_half_pack).
   */
  private isCrateWithHalfPack(p: CatalogProductRecord): boolean {
    if (!this.isCrate(p)) return false;
    const halfPriceRaw = p.sale_price_half_pack;
    if (halfPriceRaw === null || halfPriceRaw === undefined) return false;
    if (String(halfPriceRaw).trim() === '') return false;
    const scaled = parseDecimalToScaled(halfPriceRaw, 2);
    return scaled !== null && scaled > 0n;
  }

  private pickPositivePrice(...candidates: unknown[]): string | null {
    for (const raw of candidates) {
      if (raw === null || raw === undefined || String(raw).trim() === '') continue;
      const scaled = parseDecimalToScaled(raw as string | number, 2);
      if (scaled !== null && scaled > 0n) {
        return normalizeDecimalString(raw as string | number);
      }
    }
    return null;
  }

  /**
   * Résolution des prix catalogue par format.
   * PRIORITÉ 1 : les noms backend réels (sale_price_pack / sale_price_half_pack / sale_price_unit).
   * FALLBACK   : les anciens noms legacy (pack_price / half_price / unit_price, etc.)
   *              pour rester compatible avec d'éventuels écrans/endpoints qui les exposent encore.
   *
   * ⚠️ Pas de fallback "pack/2" pour halfPrice : si sale_price_half_pack est absent
   *    OU nul, le format HALF ne doit PAS être proposé (cf. contrat backend).
   */
  private resolveProductPrices(p: CatalogProductRecord): {
    packPrice: string;
    halfPrice: string;
    unitPrice: string;
  } {
    const rec = p as unknown as Record<string, unknown>;
    const subcat = (rec['subcategory'] ?? rec['sub_category'] ?? {}) as Record<string, unknown>;
    const cat = (rec['category'] ?? {}) as Record<string, unknown>;
    const nested = (rec['prices'] ?? rec['pricing'] ?? rec['tarifs'] ?? {}) as Record<string, unknown>;

    const refPrice = this.pickPositivePrice(
      rec['reference_price'],
      subcat['reference_price'],
      cat['reference_price'],
      rec['price'],
      rec['selling_price'],
      rec['sale_price'],
      rec['base_price'],
      rec['public_price'],
      rec['retail_price'],
      nested['price'],
      nested['default'],
    );

    // ---- PACK ----
    const directPack = this.pickPositivePrice(
      p.sale_price_pack,          // ← nom backend réel (priorité 1)
      p.pack_price,
      p.catalogue_pack_price,
      p.unit_price_pack,
      rec['crate_price'],
      rec['casier_price'],
      rec['pack_unit_price'],
      nested['pack'],
      nested['crate'],
      nested['PACK'],
    );

    // ---- UNIT ----
    const directUnit = this.pickPositivePrice(
      p.sale_price_unit,          // ← nom backend réel (priorité 1)
      p.unit_price,
      p.catalogue_unit_price,
      p.price_unit,
      rec['bottle_price'],
      rec['unit_sale_price'],
      nested['unit'],
      nested['bottle'],
      nested['UNIT'],
    );

    // ---- HALF ----
    // On NE calcule PAS de fallback : si sale_price_half_pack n'est pas fourni
    // par le backend, le format HALF ne doit pas être proposé.
    const directHalf = this.pickPositivePrice(
      p.sale_price_half_pack,     // ← nom backend réel (priorité 1)
      p.half_pack_price,
      p.half_price,
      p.catalogue_half_price,
      p.unit_price_half,
      rec['half_crate_price'],
      rec['demi_casier_price'],
      nested['half'],
      nested['HALF'],
    );

    const packPrice =
      directPack ??
      refPrice ??
      (() => {
        const uScaled = directUnit ? parseDecimalToScaled(directUnit, 2) : null;
        const unitsPerPack = this.unitsPerPackValue(p);
        return uScaled !== null && uScaled > 0n
          ? formatScaled(uScaled * BigInt(unitsPerPack), 2).replace(/\s+/g, '').replace(',', '.')
          : '0.00';
      })();

    const unitPrice =
      directUnit ??
      (() => {
        const pScaled = parseDecimalToScaled(packPrice, 2);
        const unitsPerPack = this.unitsPerPackValue(p);
        return pScaled !== null && pScaled > 0n && unitsPerPack > 0
          ? formatScaled(pScaled / BigInt(unitsPerPack), 2).replace(/\s+/g, '').replace(',', '.')
          : (refPrice ?? '0.00');
      })();

    return {
      packPrice: normalizeDecimalString(packPrice) ?? '0.00',
      halfPrice: directHalf
        ? normalizeDecimalString(directHalf) ?? '0.00'
        : '0.00',
      unitPrice: normalizeDecimalString(unitPrice) ?? '0.00',
    };
  }

  private computeAllowedFormats(p: CatalogProductRecord): FormatChoice[] {
    const { packPrice, halfPrice, unitPrice } = this.resolveProductPrices(p);
    const unitsPerPack = this.unitsPerPackValue(p);
    const halfBottles = Math.max(1, Math.floor(unitsPerPack / 2));

    const packLabel = p.pack_label ?? (this.isCrate(p) ? 'Casier' : 'Carton');

    const choices: FormatChoice[] = [
      {
        format: 'PACK',
        label: `${packLabel} (${unitsPerPack} u.)`,
        cataloguePrice: packPrice,
        unitsMultiplier: unitsPerPack,
      },
    ];

    // HALF : uniquement si packaging_type === 'CRATE' ET sale_price_half_pack défini
    if (this.isCrateWithHalfPack(p)) {
      choices.push({
        format: 'HALF',
        label: `Demi-casier (${halfBottles} u.)`,
        cataloguePrice: halfPrice,
        unitsMultiplier: halfBottles,
      });
    }

    choices.push({
      format: 'UNIT',
      label: 'Bouteille (1 u.)',
      cataloguePrice: unitPrice,
      unitsMultiplier: 1,
    });

    return choices;
  }

  private computeEmptyReturn(
    p: CatalogProductRecord,
    format: OrderLineFormat,
    quantity: number,
  ): { label: string | null; bottles: number } {
    const qty = Math.max(0, Math.floor(quantity || 0));
    if (qty <= 0) return { label: null, bottles: 0 };

    const packType = (p.packaging_type ?? '').toUpperCase();
    const catCode = (p.category?.code ?? p.category?.slug ?? '').toUpperCase();
    const catName = (p.category?.name ?? '').toLowerCase();

    if (
      packType.includes('PLASTIC') ||
      catCode.includes('PLASTIC') ||
      p.category?.plastic_packaging === true
    ) {
      return { label: null, bottles: 0 };
    }

    const isBeer =
      catCode.includes('BEER') ||
      catCode.includes('BIERE') ||
      catName.includes('bière') ||
      catName.includes('biere');
    const isJuice =
      catCode.includes('JUICE') ||
      catCode.includes('JUS') ||
      catName.includes('jus');
    const isReturnableCrate =
      p.category?.is_crate === true ||
      p.category?.has_returnable_crate === true ||
      p.category?.returnable_empties === true ||
      p.returnable_container === true ||
      p.has_returnable_container === true ||
      p.is_returnable === true ||
      packType.includes('CRATE') ||
      packType.includes('CASIER');

    if (isJuice && !isReturnableCrate) {
      return { label: null, bottles: 0 };
    }

    if (!isBeer && !isReturnableCrate && format !== 'UNIT') {
      return { label: null, bottles: 0 };
    }

    const containerLabel =
      p.container_type_name ||
      p.container_name ||
      p.empty_container_name ||
      (isBeer ? 'bouteilles vides (bière)' : 'bouteilles vides consignées');

    const unitsPerPack = this.unitsPerPackValue(p);
    if (format === 'PACK') {
      return { label: containerLabel, bottles: qty * unitsPerPack };
    }
    if (format === 'HALF') {
      return { label: containerLabel, bottles: qty * Math.max(1, Math.floor(unitsPerPack / 2)) };
    }
    return { label: containerLabel, bottles: qty };
  }

  protected loadCatalogAndStock(): void {
    this.loadingProducts.set(true);
    this.productsError.set(null);

    const fetchFn = this.catalogApi.getProducts ?? this.catalogApi.listProducts;
    if (typeof fetchFn !== 'function') {
      this.products.set([]);
      this.loadingProducts.set(false);
      return;
    }

    const obs = (fetchFn as Function).call(this.catalogApi, { page: 1, page_size: 100 }, this.depotId()) as {
      subscribe: (handlers: {
        next: (res: unknown) => void;
        error: (err: unknown) => void;
      }) => void;
    };

    obs.subscribe({
      next: (res) => {
        const list = Array.isArray(res)
          ? (res as CatalogProductRecord[])
          : Array.isArray((res as { results?: unknown[] })?.results)
            ? ((res as { results: CatalogProductRecord[] }).results)
            : [];
        this.products.set(list);
        this.loadingProducts.set(false);
        this.enrichStockLevels();
      },
      error: (err: unknown) => {
        const apiErr = err as ApiError;
        this.productsError.set(
          apiErr?.message || 'Impossible de charger les produits du catalogue.',
        );
        this.loadingProducts.set(false);
      },
    });
  }

  private enrichStockLevels(): void {
    const stockFn = this.stockApi.getStockLevels ?? this.stockApi.listStock;
    if (typeof stockFn !== 'function') return;

    const obs = (stockFn as Function).call(this.stockApi, { page: 1, page_size: 200 }, this.depotId()) as {
      subscribe: (handlers: {
        next: (res: unknown) => void;
        error: () => void;
      }) => void;
    };

    obs.subscribe({
      next: (res) => {
        const entries = Array.isArray(res)
          ? (res as Array<Record<string, unknown>>)
          : Array.isArray((res as { results?: unknown[] })?.results)
            ? ((res as { results: Array<Record<string, unknown>> }).results)
            : [];

        const byProductId = new Map<number, number>();
        for (const entry of entries) {
          const prodObj = entry['product'] as Record<string, unknown> | number | undefined;
          const pidRaw =
            typeof prodObj === 'number'
              ? prodObj
              : typeof prodObj === 'object' && prodObj !== null
                ? prodObj['id']
                : entry['product_id'];
          const pid = typeof pidRaw === 'number' ? pidRaw : Number(pidRaw);
          const qtyRaw =
            entry['available_stock'] ??
            entry['stock_quantity'] ??
            entry['quantity'] ??
            entry['current_stock'];
          const qty = typeof qtyRaw === 'number' ? qtyRaw : Number(qtyRaw);
          if (Number.isFinite(pid) && pid > 0 && Number.isFinite(qty)) {
            byProductId.set(pid, qty);
          }
        }

        if (byProductId.size > 0) {
          this.products.update((curr) =>
            curr.map((p) => {
              const stockQty = byProductId.get(p.id);
              return stockQty !== undefined ? { ...p, available_stock: stockQty } : p;
            }),
          );
        }
      },
      error: () => {
        // Stock détaillé optionnel avant validation serveur.
      },
    });
  }

  protected onProductSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.productQuery.set(target.value);
  }

  protected stageProduct(product: CatalogProductRecord): void {
    this.stagedProduct.set(product);
    this.stagedError.set(null);
    const formats = this.computeAllowedFormats(product);
    const defaultFormat = formats[0];
    const realPrice = defaultFormat ? defaultFormat.cataloguePrice : '0.00';
    this.stagedFormat.set(defaultFormat ? defaultFormat.format : 'PACK');
    this.stagedQty.set(1);
    this.stagedPriceInput.set(realPrice);
  }

  protected resetStagedPriceToReal(): void {
    this.stagedPriceInput.set(this.stagedCataloguePrice());
    this.stagedError.set(null);
  }

  protected onStagedFormatChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const fmt = target.value as OrderLineFormat;
    const allowed = this.stagedAllowedFormats();
    const chosen = allowed.find((f) => f.format === fmt) ?? allowed[0];
    if (!chosen) return;
    this.stagedFormat.set(chosen.format);
    this.stagedPriceInput.set(chosen.cataloguePrice);
    this.stagedError.set(null);
  }

  protected onStagedQtyInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    const parsed = Number.parseInt(target.value, 10);
    this.stagedQty.set(Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
    this.stagedError.set(null);
  }

  protected onStagedPriceInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.stagedPriceInput.set(target.value);
    this.stagedError.set(null);
  }

  protected addStagedLineToCart(): void {
    const prod = this.stagedProduct();
    if (!prod) return;

    const allowed = this.computeAllowedFormats(prod);
    const fmtChoice = allowed.find((f) => f.format === this.stagedFormat()) ?? allowed[0];
    const qty = Math.floor(this.stagedQty());
    const priceScaled = parseDecimalToScaled(this.stagedPriceInput(), 2);

    if (!fmtChoice || !Number.isFinite(qty) || qty <= 0) {
      this.stagedError.set('La quantité doit être un entier strictement positif.');
      return;
    }

    if (priceScaled === null || priceScaled <= 0n) {
      this.stagedError.set('Le prix accordé doit être un montant strictement positif.');
      return;
    }

    const ret = this.computeEmptyReturn(prod, fmtChoice.format, qty);
    const uid = `${prod.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const newLine: DraftOrderLine = {
      uid,
      productId: prod.id,
      productName: prod.name,
      productReference: prod.reference ?? '',
      brandName: this.brandLabel(prod),
      packagingLabel: this.packagingLabel(prod),
      unitsPerPack: this.unitsPerPackValue(prod),
      availableStock: this.extractAvailableStock(prod),
      allowedFormats: allowed,
      format: fmtChoice.format,
      formatLabel: fmtChoice.label,
      quantity: qty,
      catalogueUnitPrice: fmtChoice.cataloguePrice,
      appliedUnitPriceInput: this.stagedPriceInput().trim(),
      emptyReturnLabel: ret.label,
      emptyReturnBottles: ret.bottles,
    };

    this.cartLines.update((curr) => [...curr, newLine]);
    this.cartFieldError.set(null);
    this.stagedError.set(null);
  }

  protected removeCartLine(uid: string): void {
    this.cartLines.update((curr) => curr.filter((l) => l.uid !== uid));
  }

  protected onLineFormatChange(uid: string, event: Event): void {
    const target = event.target as HTMLSelectElement;
    const nextFmt = target.value as OrderLineFormat;
    const prod = this.products().find((p) =>
      this.cartLines().some((l) => l.uid === uid && l.productId === p.id),
    );

    this.cartLines.update((curr) =>
      curr.map((line) => {
        if (line.uid !== uid) return line;
        const fmtObj = line.allowedFormats.find((f) => f.format === nextFmt) ?? line.allowedFormats[0];
        const ret = prod
          ? this.computeEmptyReturn(prod, fmtObj.format, line.quantity)
          : { label: line.emptyReturnLabel, bottles: line.emptyReturnBottles };
        return {
          ...line,
          format: fmtObj.format,
          formatLabel: fmtObj.label,
          catalogueUnitPrice: fmtObj.cataloguePrice,
          appliedUnitPriceInput: fmtObj.cataloguePrice,
          emptyReturnLabel: ret.label,
          emptyReturnBottles: ret.bottles,
        };
      }),
    );
  }

  protected onLineQtyInput(uid: string, event: Event): void {
    const target = event.target as HTMLInputElement;
    const parsed = Number.parseInt(target.value, 10);
    const qty = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    const prod = this.products().find((p) =>
      this.cartLines().some((l) => l.uid === uid && l.productId === p.id),
    );

    this.cartLines.update((curr) =>
      curr.map((line) => {
        if (line.uid !== uid) return line;
        const ret = prod
          ? this.computeEmptyReturn(prod, line.format, qty)
          : { label: line.emptyReturnLabel, bottles: line.emptyReturnBottles };
        return {
          ...line,
          quantity: qty,
          emptyReturnLabel: ret.label,
          emptyReturnBottles: ret.bottles,
        };
      }),
    );
  }

  protected onLinePriceInput(uid: string, event: Event): void {
    const target = event.target as HTMLInputElement;
    const val = target.value;
    this.cartLines.update((curr) =>
      curr.map((line) => (line.uid === uid ? { ...line, appliedUnitPriceInput: val } : line)),
    );
  }

  protected lineUnitDiscount(line: DraftOrderLine): string {
    const cat = parseDecimalToScaled(line.catalogueUnitPrice, 2);
    const app = parseDecimalToScaled(line.appliedUnitPriceInput, 2);
    if (cat === null || app === null) return '0.00';
    const diff = cat - app;
    return formatScaled(diff > 0n ? diff : 0n, 2);
  }

  protected lineDiscountTotal(line: DraftOrderLine): string {
    const qty = Math.max(0, Math.floor(line.quantity || 0));
    const unitDisc = parseDecimalToScaled(this.lineUnitDiscount(line), 2) ?? 0n;
    return formatScaled(BigInt(qty) * unitDisc, 2);
  }

  protected lineTotal(line: DraftOrderLine): string {
    const qty = Math.max(0, Math.floor(line.quantity || 0));
    const app = parseDecimalToScaled(line.appliedUnitPriceInput, 2);
    if (qty <= 0 || app === null) return '0.00';
    return formatScaled(BigInt(qty) * app, 2);
  }

  protected lineValidationMessage(line: DraftOrderLine): string | null {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      return 'La quantité de cette ligne doit être supérieure à 0.';
    }
    const app = parseDecimalToScaled(line.appliedUnitPriceInput, 2);
    if (app === null || app <= 0n) {
      return 'Le prix accordé doit être un montant strictement positif.';
    }
    return null;
  }

  protected onEmptyReturnObservationInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.emptyReturnObservation.set(target.value);
  }

  protected loadActiveCustomers(search: string): void {
    this.loadingCustomers.set(true);
    this.customersError.set(null);

    this.customersApi
      .list(
        {
          search: search.trim(),
          is_active: 'true',
          page: 1,
          page_size: 50,
        },
        this.depotId(),
      )
      .subscribe({
        next: (res) => {
          const items = (res.results ?? []).filter((c) => c.is_active);
          this.activeCustomers.set(items);
          this.loadingCustomers.set(false);
        },
        error: (err: ApiError) => {
          this.customersError.set(
            err?.message || 'Impossible de charger la liste des clients actifs.',
          );
          this.loadingCustomers.set(false);
        },
      });
  }

  protected onCustomerSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    const val = target.value;
    this.customerQuery.set(val);
    this.loadActiveCustomers(val);
  }

  protected selectCustomer(customer: CustomerItem): void {
    this.selectedCustomer.set(customer);
    this.customerFieldError.set(null);
  }

  protected clearSelectedCustomer(): void {
    this.selectedCustomer.set(null);
  }

  protected openQuickCustomerModal(): void {
    this.quickGlobalError.set(null);
    this.quickErrors.set({});
    this.qcName.set('');
    this.qcType.set('AUTRE');
    this.qcPhone.set('');
    this.qcCity.set('');
    this.qcDistrict.set('');
    this.quickModalOpen.set(true);
  }

  protected closeQuickCustomerModal(): void {
    if (this.creatingCustomer()) return;
    this.quickModalOpen.set(false);
  }

  protected onQuickInput(
    field: 'name' | 'phone' | 'city' | 'district',
    event: Event,
  ): void {
    const target = event.target as HTMLInputElement;
    const val = target.value;
    if (field === 'name') this.qcName.set(val);
    if (field === 'phone') this.qcPhone.set(val);
    if (field === 'city') this.qcCity.set(val);
    if (field === 'district') this.qcDistrict.set(val);

    if (this.quickErrors()[field]) {
      this.quickErrors.update((curr) => {
        const next = { ...curr };
        delete next[field];
        return next;
      });
    }
  }

  protected onQuickTypeChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    this.qcType.set((target.value || 'AUTRE') as CustomerType);
  }

  protected quickFieldErrors(field: string): string[] {
    return this.quickErrors()[field] ?? [];
  }

  protected hasQuickError(field: string): boolean {
    return this.quickFieldErrors(field).length > 0;
  }

  protected onCreateQuickCustomer(event: Event): void {
    event.preventDefault();
    if (this.creatingCustomer()) return;

    this.quickGlobalError.set(null);
    this.quickErrors.set({});

    const fieldErrs: Record<string, string[]> = {};
    const trimmedName = this.qcName().trim();
    const trimmedPhone = this.qcPhone().trim();
    const trimmedCity = this.qcCity().trim();
    const trimmedDistrict = this.qcDistrict().trim();

    if (!trimmedName) {
      fieldErrs['name'] = ['Le nom du client ou établissement est obligatoire.'];
    }
    if (!trimmedPhone) {
      fieldErrs['phone'] = ['Le numéro de téléphone est obligatoire.'];
    }
    if (!trimmedCity) {
      fieldErrs['city'] = ['La ville est obligatoire.'];
    }

    if (Object.keys(fieldErrs).length > 0) {
      this.quickErrors.set(fieldErrs);
      this.quickGlobalError.set('Veuillez renseigner les champs obligatoires.');
      return;
    }

    const payload: CustomerCreatePayload = {
      name: trimmedName,
      customer_type: this.qcType(),
      phone: trimmedPhone,
      city: trimmedCity,
      district: trimmedDistrict,
    };

    this.creatingCustomer.set(true);
    this.customersApi.create(payload, this.depotId()).subscribe({
      next: (created) => {
        this.creatingCustomer.set(false);
        this.quickModalOpen.set(false);
        this.selectedCustomer.set(created);
        this.customerFieldError.set(null);
        this.activeCustomers.update((list) => [
          created,
          ...list.filter((c) => c.id !== created.id),
        ]);
        this.toast.success(`Client « ${created.name} » créé et sélectionné.`);
      },
      error: (err: ApiError) => {
        this.creatingCustomer.set(false);
        if (err?.errors && typeof err.errors === 'object') {
          this.quickErrors.set(err.errors);
        }
        const msg = err?.message || 'Impossible de créer le client.';
        this.quickGlobalError.set(msg);
        this.toast.error(msg);
      },
    });
  }
}