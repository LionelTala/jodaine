import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, Subscription, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  StockAdjustmentDirection,
  StockApiService,
  StockLevelItem,
  StockMovementActor,
  StockMovementItem,
  StockMovementKind,
  isDepotMissing,
} from '../../core/stock/stock.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';
import { ProductPickerComponent } from './product-picker';

interface KindFilterOption {
  value: StockMovementKind | '';
  label: string;
}

const MOVEMENT_KINDS: KindFilterOption[] = [
  { value: '', label: 'Toutes les natures' },
  { value: 'RECEIPT', label: 'Entrée' },
  { value: 'OPENING', label: "Stock d'ouverture" },
  { value: 'SALE', label: 'Vente' },
  { value: 'BREAKAGE', label: 'Casse' },
  { value: 'DAMAGED', label: 'Produit endommagé' },
  { value: 'LOSS', label: 'Perte' },
  { value: 'OTHER_OUT', label: 'Autre sortie justifiée' },
  { value: 'ADJUSTMENT_IN', label: 'Ajustement (ajout)' },
  { value: 'ADJUSTMENT_OUT', label: 'Ajustement (retrait)' },
  { value: 'CORRECTION', label: 'Correction' },
];

type KindBadgeTone = 'green' | 'red' | 'blue' | 'gray';

function getKindTone(kind: string): KindBadgeTone {
  if (kind === 'RECEIPT' || kind === 'OPENING') return 'green';
  if (kind === 'SALE' || kind === 'BREAKAGE' || kind === 'DAMAGED' || kind === 'LOSS' || kind === 'OTHER_OUT') return 'red';
  if (kind === 'ADJUSTMENT_IN' || kind === 'ADJUSTMENT_OUT') return 'blue';
  return 'gray';
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(d);
}

function formatActor(actor: StockMovementActor | null | undefined): { initials: string; name: string } {
  if (!actor) return { initials: 'SY', name: 'Système' };
  const label = (actor.display_name || actor.username || '').trim();
  if (!label) return { initials: 'SY', name: 'Système' };
  const parts = label.split(/\s+/).filter(Boolean);
  const initials = parts.length >= 2
    ? `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase()
    : label.slice(0, 2).toUpperCase();
  return { initials: initials || 'SY', name: label };
}

@Component({
  selector: 'app-stock-movements',
  imports: [RouterLink, PageHeaderComponent, ModalComponent, ProductPickerComponent],
  template: `
    <section class="stock-movements">
      <app-page-header
        title="Mouvements de stock"
        subtitle="Historique complet et non modifiable des entrées, sorties et ajustements."
      >
        <div class="header-actions">
          @if (canReceiveStock()) {
            <a
              [routerLink]="['/stock/entrees']"
              [queryParams]="{ depot: depotId() ?? null }"
              class="btn-secondary"
            >
              Nouvelle entrée
            </a>
          }
          @if (canIssueStock()) {
            <a
              [routerLink]="['/stock/sorties']"
              [queryParams]="{ depot: depotId() ?? null }"
              class="btn-secondary"
            >
              Nouvelle sortie
            </a>
          }
          @if (canAdjust()) {
            <button type="button" class="btn-secondary" (click)="openOpeningModal()">
              Stock d'ouverture
            </button>
            <button type="button" class="btn-primary" (click)="openAdjustmentModal()">
              Ajustement
            </button>
          }
        </div>
      </app-page-header>

      <div class="filters-card">
        <div class="filters-grid">
          @if (showDepotSelector()) {
            <div class="field">
              <label class="label" for="mov-depot">Dépôt</label>
              <select
                id="mov-depot"
                class="input"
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
            <div class="field">
              <label class="label">Dépôt</label>
              <span class="depot-badge">{{ empDepot.code }} — {{ empDepot.name }}</span>
            </div>
          }

          <div class="field">
            <label class="label">Produit</label>
            <div class="picker-with-clear">
              <app-product-picker
                inputId="filter-product-picker"
                placeholder="Filtrer par produit..."
                [selected]="filterProduct()"
                [depotId]="depotId()"
                (selectedChange)="onFilterProductChange($event)"
              />
              @if (filterProductId()) {
                <button type="button" class="btn-clear" (click)="clearProductFilter()">
                  Effacer
                </button>
              }
            </div>
          </div>

          <div class="field">
            <label class="label" for="filter-kind">Nature</label>
            <select
              id="filter-kind"
              class="input"
              [value]="kindFilter()"
              (change)="onKindChange($event)"
            >
              @for (k of kinds; track k.value) {
                <option [value]="k.value">{{ k.label }}</option>
              }
            </select>
          </div>

          <div class="field">
            <label class="label" for="filter-date-from">Date de début</label>
            <input
              id="filter-date-from"
              type="date"
              class="input"
              [value]="dateFrom()"
              (change)="onDateFromChange($event)"
            />
          </div>

          <div class="field">
            <label class="label" for="filter-date-to">Date de fin</label>
            <input
              id="filter-date-to"
              type="date"
              class="input"
              [value]="dateTo()"
              (change)="onDateToChange($event)"
            />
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
          <p class="muted-text">Chargement des mouvements...</p>
        </div>
      } @else if (items().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucun mouvement de stock trouvé.</p>
        </div>
      } @else {
        <div class="list-card desktop-only">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date et heure</th>
                  <th>Produit</th>
                  <th>Nature</th>
                  <th>Quantité</th>
                  <th>Solde après</th>
                  <th>Motif</th>
                  <th>Auteur</th>
                  <th>Origine / État</th>
                  @if (canAdjust()) {
                    <th>Actions</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of items(); track row.id) {
                  <tr>
                    <td>{{ formatDate(row.created_at) }}</td>
                    <td>
                      <div class="prod-name">{{ row.product.name }}</div>
                      <div class="prod-meta">{{ row.product.reference }}</div>
                    </td>
                    <td>
                      <span class="kind-badge" [class]="'tone-' + kindTone(row.kind)">
                        {{ row.kind_label || row.kind }}
                      </span>
                    </td>
                    <td>
                      <span class="delta-text" [class.delta-pos]="row.bottles_delta > 0" [class.delta-neg]="row.bottles_delta < 0">
                        {{ signedQuantityLabel(row) }}
                      </span>
                    </td>
                    <td>{{ row.balance_after.label || '—' }}</td>
                    <td>{{ row.reason || '—' }}</td>
                    <td>
                      <div class="author-cell">
                        <span class="mini-avatar" aria-hidden="true">{{ actorInfo(row).initials }}</span>
                        <span>{{ actorInfo(row).name }}</span>
                      </div>
                    </td>
                    <td>
                      <div class="status-stack">
                        @if (isInventorySource(row)) {
                          <a class="source-link" [routerLink]="['/stock/inventaires', row.source_id]">
                            {{ sourceLabel(row) }}
                          </a>
                        } @else if (sourceLabel(row); as src) {
                          <span class="source-text">{{ src }}</span>
                        }
                        @if (row.reversed_by !== null && row.reversed_by !== undefined) {
                          <span class="tag-reversed">Corrigé</span>
                        }
                        @if (row.reverses !== null && row.reverses !== undefined) {
                          <span class="tag-correction">Correction du mouvement n° {{ row.reverses }}</span>
                        }
                      </div>
                    </td>
                    @if (canAdjust()) {
                      <td>
                        @if (canReverseRow(row)) {
                          <button type="button" class="btn-sm" (click)="openReverseModal(row)">
                            Corriger
                          </button>
                        }
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="cards-list mobile-only">
          @for (row of items(); track row.id) {
            <article class="mobile-card">
              <div class="mobile-card-top">
                <div>
                  <div class="prod-name">{{ row.product.name }}</div>
                  <div class="prod-meta">{{ row.product.reference }} · {{ formatDate(row.created_at) }}</div>
                </div>
                <span class="kind-badge" [class]="'tone-' + kindTone(row.kind)">
                  {{ row.kind_label || row.kind }}
                </span>
              </div>
              <div class="mobile-card-row">
                <span>Quantité :</span>
                <strong>{{ signedQuantityLabel(row) }}</strong>
              </div>
              <div class="mobile-card-row">
                <span>Solde après :</span>
                <span>{{ row.balance_after.label || '—' }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Motif :</span>
                <span>{{ row.reason || '—' }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Auteur :</span>
                <span>{{ actorInfo(row).name }}</span>
              </div>
              @if (canAdjust() && canReverseRow(row)) {
                <div class="mobile-card-actions">
                  <button type="button" class="btn-sm" (click)="openReverseModal(row)">
                    Corriger
                  </button>
                </div>
              }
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

      @if (openingModalOpen()) {
        <app-modal title="Stock d'ouverture" [open]="true" (close)="closeOpeningModal()">
          <form class="modal-form" (submit)="submitOpening($event)" novalidate>
            <p class="warning-note">
              Le stock d'ouverture ne peut être saisi qu'une seule fois par produit, pour un produit sans stock.
            </p>

            <div class="field">
              <label class="label">Produit*</label>
              <app-product-picker
                inputId="opening-product"
                [selected]="modalProduct()"
                [disabled]="savingModal()"
                [depotId]="depotId()"
                (selectedChange)="modalProduct.set($event)"
              />
              @if (modalProductError()) {
                <p class="field-error" role="alert">{{ modalProductError() }}</p>
              }
            </div>

            <div class="two-cols">
              <div class="field">
                <label class="label" for="opening-packs">Conditionnements*</label>
                <input id="opening-packs" type="text" inputmode="numeric" class="input" [value]="modalPacks()" (input)="modalPacks.set($any($event.target).value)" />
              </div>
              <div class="field">
                <label class="label" for="opening-bottles">Bouteilles*</label>
                <input id="opening-bottles" type="text" inputmode="numeric" class="input" [value]="modalBottles()" (input)="modalBottles.set($any($event.target).value)" />
              </div>
            </div>

            @if (modalError()) {
              <p class="field-error" role="alert">{{ modalError() }}</p>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeOpeningModal()">Annuler</button>
              <button type="submit" class="btn-primary" [disabled]="savingModal()">
                {{ savingModal() ? 'Enregistrement...' : 'Enregistrer' }}
              </button>
            </div>
          </form>
        </app-modal>
      }

      @if (adjustmentModalOpen()) {
        <app-modal title="Ajustement de stock" [open]="true" (close)="closeAdjustmentModal()">
          <form class="modal-form" (submit)="submitAdjustment($event)" novalidate>
            <div class="field">
              <label class="label">Produit*</label>
              <app-product-picker
                inputId="adj-product"
                [selected]="modalProduct()"
                [disabled]="savingModal()"
                [depotId]="depotId()"
                (selectedChange)="modalProduct.set($event)"
              />
              @if (modalProductError()) {
                <p class="field-error" role="alert">{{ modalProductError() }}</p>
              }
            </div>

            <div class="field">
              <label class="label" for="adj-direction">Sens*</label>
              <select id="adj-direction" class="input" [value]="modalDirection()" (change)="modalDirection.set($any($event.target).value)">
                <option value="IN">Ajout</option>
                <option value="OUT">Retrait</option>
              </select>
            </div>

            <div class="two-cols">
              <div class="field">
                <label class="label" for="adj-packs">Conditionnements*</label>
                <input id="adj-packs" type="text" inputmode="numeric" class="input" [value]="modalPacks()" (input)="modalPacks.set($any($event.target).value)" />
              </div>
              <div class="field">
                <label class="label" for="adj-bottles">Bouteilles*</label>
                <input id="adj-bottles" type="text" inputmode="numeric" class="input" [value]="modalBottles()" (input)="modalBottles.set($any($event.target).value)" />
              </div>
            </div>

            <div class="field">
              <label class="label" for="adj-reason">Justification*</label>
              <textarea id="adj-reason" rows="3" class="textarea" [value]="modalReason()" (input)="modalReason.set($any($event.target).value)"></textarea>
            </div>

            @if (modalError()) {
              <p class="field-error" role="alert">{{ modalError() }}</p>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeAdjustmentModal()">Annuler</button>
              <button type="submit" class="btn-primary" [disabled]="savingModal()">
                {{ savingModal() ? 'Enregistrement...' : 'Enregistrer' }}
              </button>
            </div>
          </form>
        </app-modal>
      }

      @if (reversingRow(); as revTarget) {
        <app-modal title="Corriger le mouvement" [open]="true" (close)="closeReverseModal()">
          <form class="modal-form" (submit)="submitReverse($event)" novalidate>
            <p class="warning-note">
              Un mouvement inverse sera enregistré ; le mouvement d'origine reste visible.
            </p>
            <p class="modal-sub">
              Mouvement n° {{ revTarget.id }} — {{ revTarget.product.name }} ({{ signedQuantityLabel(revTarget) }})
            </p>

            <div class="field">
              <label class="label" for="rev-reason">Motif obligatoire*</label>
              <textarea id="rev-reason" rows="3" class="textarea" [value]="modalReason()" (input)="modalReason.set($any($event.target).value)"></textarea>
            </div>

            @if (modalError()) {
              <p class="field-error" role="alert">{{ modalError() }}</p>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeReverseModal()">Annuler</button>
              <button type="submit" class="btn-primary" [disabled]="savingModal()">
                {{ savingModal() ? 'Enregistrement...' : 'Confirmer la correction' }}
              </button>
            </div>
          </form>
        </app-modal>
      }
    </section>
  `,
  styles: [`
    .stock-movements { display: flex; flex-direction: column; gap: 1.15rem; }
    .header-actions { display: flex; gap: 0.6rem; flex-wrap: wrap; }

    .filters-card, .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.15rem 1.35rem;
    }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 0.85rem;
    }

    @media (max-width: 1200px) {
      .filters-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }

    @media (max-width: 640px) {
      .filters-grid { grid-template-columns: 1fr; }
    }

    .picker-with-clear { display: flex; align-items: flex-start; gap: 0.45rem; }

    .btn-clear {
      padding: 0.5rem 0.7rem;
      border-radius: 8px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-muted, #5b6b82);
      font-size: 0.8rem;
      cursor: pointer;
      white-space: nowrap;
    }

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

    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.55rem 0.7rem;
      border-radius: 8px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--jd-navy, #0a2a66);
      white-space: nowrap;
      box-sizing: border-box;
      width: 100%;
    }

    .state-title {
      margin: 0 0 0.35rem;
      font-weight: 700;
      font-size: 1rem;
      color: var(--jd-navy, #0a2a66);
    }

    .two-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }

    .table-wrap { overflow-x: auto; }
    .data-table { width: 100%; border-collapse: collapse; }
    .data-table th, .data-table td {
      padding: 0.7rem 0.6rem;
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

    .prod-name { font-weight: 700; color: var(--jd-text, #1f2a44); }
    .prod-meta { font-size: 0.78rem; color: var(--jd-muted, #5b6b82); }

    .kind-badge {
      display: inline-block;
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
      white-space: nowrap;
    }
    .tone-green { background: #e6f6ec; color: #166534; }
    .tone-red { background: #fee2e2; color: #991b1b; }
    .tone-blue { background: #dbeafe; color: #1d4ed8; }
    .tone-gray { background: #f1f5f9; color: #475569; }

    .delta-text { font-weight: 700; }
    .delta-pos { color: #166534; }
    .delta-neg { color: #991b1b; }

    .author-cell { display: flex; align-items: center; gap: 0.45rem; }
    .mini-avatar {
      width: 1.65rem;
      height: 1.65rem;
      border-radius: 999px;
      background: var(--jd-bg, #f4f7fc);
      color: var(--jd-navy, #0a2a66);
      font-size: 0.72rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .status-stack { display: flex; flex-direction: column; gap: 0.2rem; }
    .source-text, .source-link { font-size: 0.8rem; color: var(--jd-navy, #0a2a66); }
    .tag-reversed { display: inline-block; font-size: 0.76rem; font-weight: 700; color: #991b1b; }
    .tag-correction { display: inline-block; font-size: 0.76rem; font-weight: 600; color: #475569; }

    .warning-note, .modal-sub { margin: 0; font-size: 0.84rem; color: var(--jd-muted, #5b6b82); }
    .field-error { margin: 0; font-size: 0.8rem; font-weight: 500; color: #b91c1c; }

    .muted-text, .empty-text { margin: 0; font-size: 0.88rem; color: var(--jd-muted, #5b6b82); }

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
    }

    .pagination-bar { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; }
    .pagination-info { font-size: 0.85rem; color: var(--jd-muted, #5b6b82); }
    .pagination-btns { display: flex; gap: 0.5rem; }

    .btn-sm {
      padding: 0.35rem 0.7rem;
      border-radius: 7px;
      border: 1px solid var(--jd-border, #cbd5e1);
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.8rem;
      font-weight: 600;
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

    button:disabled { opacity: 0.55; cursor: not-allowed; }

    .modal-form { display: flex; flex-direction: column; gap: 0.85rem; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 0.6rem; }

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
    .mobile-card-actions { display: flex; justify-content: flex-end; }
    .mobile-only { display: none; }

    @media (max-width: 767px) {
      .desktop-only { display: none; }
      .mobile-only { display: flex; }
    }
  `],
})
export class StockMovementsComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  private readonly stockApi = inject(StockApiService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);

  private readonly destroy$ = new Subject<void>();

  protected readonly kinds = MOVEMENT_KINDS;
  protected readonly kindTone = getKindTone;
  protected readonly formatDate = formatDateTime;
  protected readonly actorInfo = (row: StockMovementItem) => formatActor(row.created_by);

  protected readonly canAdjust = computed(() => this.auth.hasPermission('stock.adjust'));
  protected readonly canReceiveStock = computed(() => this.auth.hasPermission('stock.receive'));
  protected readonly canIssueStock = computed(() => this.auth.hasPermission('stock.issue'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);
  protected readonly needsDepot = computed(
    () => this.showDepotSelector() && this.depotId() === null,
  );

  protected readonly filterProductId = signal<string>('');
  protected readonly filterProduct = signal<StockLevelItem | null>(null);
  protected readonly kindFilter = signal<StockMovementKind | ''>('');
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);

  protected readonly items = signal<StockMovementItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly openingModalOpen = signal<boolean>(false);
  protected readonly adjustmentModalOpen = signal<boolean>(false);
  protected readonly reversingRow = signal<StockMovementItem | null>(null);
  protected readonly modalProduct = signal<StockLevelItem | null>(null);
  protected readonly modalDirection = signal<StockAdjustmentDirection>('IN');
  protected readonly modalPacks = signal<string>('0');
  protected readonly modalBottles = signal<string>('0');
  protected readonly modalReason = signal<string>('');
  protected readonly modalProductError = signal<string | null>(null);
  protected readonly modalError = signal<string | null>(null);
  protected readonly savingModal = signal<boolean>(false);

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

      const prodId = params.get('product') ?? '';
      const rawKind = (params.get('kind') ?? '') as StockMovementKind | '';
      const validKinds = MOVEMENT_KINDS.map((k) => k.value);
      const kind = validKinds.includes(rawKind) ? rawKind : '';
      const from = params.get('date_from') ?? '';
      const to = params.get('date_to') ?? '';
      const parsedPage = Number(params.get('page') ?? '1');
      const pageNum = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

      this.filterProductId.set(prodId);
      if (!prodId) this.filterProduct.set(null);
      this.kindFilter.set(kind);
      this.dateFrom.set(from);
      this.dateTo.set(to);
      this.page.set(pageNum);

      if (this.needsDepot()) {
        this.items.set([]);
        this.totalCount.set(0);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }

      this.fetchMovements();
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

  protected fetchMovements(): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);

    this.stockApi
      .listMovements(
        {
          product: this.filterProductId() || undefined,
          kind: this.kindFilter(),
          date_from: this.dateFrom() || undefined,
          date_to: this.dateTo() || undefined,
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
              : err?.message ?? err?.error?.message ?? 'Impossible de charger les mouvements.',
          );
        },
      });
  }

  protected onFilterProductChange(item: StockLevelItem | null): void {
    this.filterProduct.set(item);
    const idStr = item ? String(item.product.id) : '';
    this.filterProductId.set(idStr);
    this.page.set(1);
    this.syncUrl({ product: idStr, page: 1 });
  }

  protected clearProductFilter(): void {
    this.filterProduct.set(null);
    this.filterProductId.set('');
    this.page.set(1);
    this.syncUrl({ product: '', page: 1 });
  }

  protected onKindChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as StockMovementKind | '';
    this.kindFilter.set(val);
    this.page.set(1);
    this.syncUrl({ kind: val, page: 1 });
  }

  protected onDateFromChange(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.dateFrom.set(val);
    this.page.set(1);
    this.syncUrl({ date_from: val, page: 1 });
  }

  protected onDateToChange(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.dateTo.set(val);
    this.page.set(1);
    this.syncUrl({ date_to: val, page: 1 });
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    this.syncUrl({ page: targetPage });
  }

  protected signedQuantityLabel(row: StockMovementItem): string {
    const base = row.quantity?.label || '—';
    if (row.bottles_delta > 0) return `+ ${base}`;
    if (row.bottles_delta < 0) return `− ${base}`;
    return base;
  }

  protected isInventorySource(row: StockMovementItem): boolean {
    return String(row.source_type ?? '').toLowerCase() === 'inventory'
      && row.source_id !== null
      && row.source_id !== undefined;
  }

  protected sourceLabel(row: StockMovementItem): string | null {
    if (!row.source_type) return null;
    if (
      String(row.source_type).toLowerCase() === 'inventory' ||
      row.source_type === 'INVENTORY' ||
      /inventaire/i.test(row.source_type)
    ) {
      return row.source_id !== null && row.source_id !== undefined
        ? `Inventaire ${row.source_id}`
        : 'Inventaire';
    }
    return row.source_id !== null && row.source_id !== undefined
      ? `${row.source_type} ${row.source_id}`
      : String(row.source_type);
  }

  protected canReverseRow(row: StockMovementItem): boolean {
    const alreadyReversed = row.reversed_by !== null && row.reversed_by !== undefined;
    const isCorrection = (row.reverses !== null && row.reverses !== undefined) || row.kind === 'CORRECTION';
    return !alreadyReversed && !isCorrection;
  }

  protected openOpeningModal(): void {
    this.modalProduct.set(null);
    this.modalPacks.set('0');
    this.modalBottles.set('0');
    this.modalReason.set('');
    this.modalProductError.set(null);
    this.modalError.set(null);
    this.openingModalOpen.set(true);
  }

  protected closeOpeningModal(): void {
    if (this.savingModal()) return;
    this.openingModalOpen.set(false);
  }

  protected submitOpening(event: Event): void {
    event.preventDefault();
    if (this.savingModal()) return;
    this.modalProductError.set(null);
    this.modalError.set(null);

    const prod = this.modalProduct();
    if (!prod) {
      this.modalProductError.set('Veuillez sélectionner un produit.');
      return;
    }

    const packs = Number(this.modalPacks().trim() === '' ? '0' : this.modalPacks().trim());
    const bottles = Number(this.modalBottles().trim() === '' ? '0' : this.modalBottles().trim());
    if (!Number.isInteger(packs) || packs < 0 || !Number.isInteger(bottles) || bottles < 0) {
      this.modalError.set('Les quantités doivent être des entiers positifs ou nuls.');
      return;
    }

    this.savingModal.set(true);
    this.stockApi.createOpening({ product: prod.product.id, packs, bottles }, this.depotId()).subscribe({
      next: () => {
        this.savingModal.set(false);
        this.openingModalOpen.set(false);
        this.toast.success("Stock d'ouverture enregistré.");
        this.fetchMovements();
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.savingModal.set(false);
        this.modalError.set(
          err?.message ?? err?.error?.message ?? "Impossible d'enregistrer le stock d'ouverture.",
        );
      },
    });
  }

  protected openAdjustmentModal(): void {
    this.modalProduct.set(null);
    this.modalDirection.set('IN');
    this.modalPacks.set('0');
    this.modalBottles.set('0');
    this.modalReason.set('');
    this.modalProductError.set(null);
    this.modalError.set(null);
    this.adjustmentModalOpen.set(true);
  }

  protected closeAdjustmentModal(): void {
    if (this.savingModal()) return;
    this.adjustmentModalOpen.set(false);
  }

  protected submitAdjustment(event: Event): void {
    event.preventDefault();
    if (this.savingModal()) return;
    this.modalProductError.set(null);
    this.modalError.set(null);

    const prod = this.modalProduct();
    if (!prod) {
      this.modalProductError.set('Veuillez sélectionner un produit.');
      return;
    }

    const packs = Number(this.modalPacks().trim() === '' ? '0' : this.modalPacks().trim());
    const bottles = Number(this.modalBottles().trim() === '' ? '0' : this.modalBottles().trim());
    const reason = this.modalReason().trim();

    if (!Number.isInteger(packs) || packs < 0 || !Number.isInteger(bottles) || bottles < 0) {
      this.modalError.set('Les quantités doivent être des entiers positifs ou nuls.');
      return;
    }
    if (!reason) {
      this.modalError.set('La justification est obligatoire.');
      return;
    }

    this.savingModal.set(true);
    this.stockApi
      .createAdjustment(
        {
          product: prod.product.id,
          direction: this.modalDirection(),
          packs,
          bottles,
          reason,
        },
        this.depotId(),
      )
      .subscribe({
        next: () => {
          this.savingModal.set(false);
          this.adjustmentModalOpen.set(false);
          this.toast.success('Ajustement enregistré.');
          this.fetchMovements();
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.savingModal.set(false);
          this.modalError.set(
            err?.message ?? err?.error?.message ?? "Impossible d'enregistrer l'ajustement.",
          );
        },
      });
  }

  protected openReverseModal(row: StockMovementItem): void {
    this.reversingRow.set(row);
    this.modalReason.set('');
    this.modalError.set(null);
  }

  protected closeReverseModal(): void {
    if (this.savingModal()) return;
    this.reversingRow.set(null);
  }

  protected submitReverse(event: Event): void {
    event.preventDefault();
    const target = this.reversingRow();
    if (!target || this.savingModal()) return;

    this.modalError.set(null);
    const reason = this.modalReason().trim();
    if (!reason) {
      this.modalError.set('Le motif est obligatoire.');
      return;
    }

    this.savingModal.set(true);
    this.stockApi.reverseMovement(target.id, { reason }).subscribe({
      next: () => {
        this.savingModal.set(false);
        this.reversingRow.set(null);
        this.toast.success('Mouvement corrigé.');
        this.fetchMovements();
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.savingModal.set(false);
        this.modalError.set(
          err?.message ?? err?.error?.message ?? 'Impossible de corriger ce mouvement.',
        );
      },
    });
  }

  private syncUrl(overrides: {
    product?: string;
    kind?: StockMovementKind | '';
    date_from?: string;
    date_to?: string;
    page?: number;
  }): void {
    const product = overrides.product !== undefined ? overrides.product : this.filterProductId();
    const kind = overrides.kind !== undefined ? overrides.kind : this.kindFilter();
    const dateFrom = overrides.date_from !== undefined ? overrides.date_from : this.dateFrom();
    const dateTo = overrides.date_to !== undefined ? overrides.date_to : this.dateTo();
    const pageNum = overrides.page !== undefined ? overrides.page : this.page();

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        product: product || null,
        kind: kind || null,
        date_from: dateFrom || null,
        date_to: dateTo || null,
        page: pageNum > 1 ? String(pageNum) : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}