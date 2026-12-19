import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, Subscription, debounceTime } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  InventoriesApiService,
  InventoryItem,
  InventoryLineItem,
  InventoryLineStateFilter,
  InventoryUserRef,
} from '../../core/stock/inventories.api';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { PageHeaderComponent } from '../../shared/page-header';
import { pluralizePackLabel } from './stock-parts';

function formatUserRef(u: InventoryUserRef | null | undefined): string {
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
  selector: 'app-inventory-detail',
  imports: [RouterLink, PageHeaderComponent, ModalComponent],
  template: `
    <section class="inv-detail-page">
      <app-page-header
        [title]="inventory()?.reference || 'Inventaire'"
        [subtitle]="scopeSubtitle()"
      >
        @if (inventory(); as inv) {
          <div actions class="header-actions-row">
            <a
              class="btn-secondary"
              [routerLink]="['/stock/inventaires']"
              [queryParams]="{ depot: depotId() ?? null }"
            >
              Retour à la liste
            </a>

            <span class="status-pill" [class]="'st-' + inv.status">
              {{ inv.status_label || inv.status }}
            </span>

            @if (inv.status === 'DRAFT' && canStart()) {
              <button
                type="button"
                class="btn-primary"
                [disabled]="busyAction()"
                (click)="runSimpleTransition('start')"
              >
                Démarrer le comptage
              </button>
            }

            @if (inv.status === 'IN_PROGRESS' && canStart()) {
              <button
                type="button"
                class="btn-primary"
                [disabled]="busyAction()"
                (click)="runSimpleTransition('submit')"
              >
                Soumettre pour validation
              </button>
            }

            @if (inv.status === 'TO_VALIDATE' && canValidate()) {
              <button
                type="button"
                class="btn-primary"
                [disabled]="busyAction()"
                (click)="openValidateConfirm()"
              >
                Valider l'inventaire
              </button>
              <button
                type="button"
                class="btn-secondary"
                [disabled]="busyAction()"
                (click)="openReasonModal('reopen')"
              >
                Renvoyer en comptage
              </button>
            }

            @if (canCancel(inv)) {
              <button
                type="button"
                class="btn-danger"
                [disabled]="busyAction()"
                (click)="openReasonModal('cancel')"
              >
                Annuler
              </button>
            }
          </div>
        }
      </app-page-header>

      @if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      }

      @if (transitionProblems().length > 0) {
        <div class="alert-warning" role="alert">
          <strong>Produits à corriger :</strong>
          <ul class="problems-list">
            @for (item of transitionProblems(); track $index) {
              <li>{{ item }}</li>
            }
          </ul>
        </div>
      }

      @if (inventory(); as inv) {
        @if (inv.status === 'VALIDATED') {
          <div class="info-banner">
            Inventaire validé par {{ userLabel(inv.validated_by) }} le {{ formatDate(inv.validated_at) }}.
          </div>
        }
        @if (inv.status === 'CANCELLED') {
          <div class="info-banner">
            Inventaire annulé par {{ userLabel(inv.cancelled_by) }} le {{ formatDate(inv.cancelled_at) }} — Motif : {{ inv.cancel_reason || '—' }}.
          </div>
        }

        <div class="kpi-grid">
          <div class="kpi-card">
            <span class="kpi-label">Lignes comptées</span>
            <strong class="kpi-value">
              {{ inv.summary.lines_counted }} / {{ inv.summary.lines_total }}
            </strong>
            <span class="kpi-sub">{{ inv.summary.lines_excluded }} exclues</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Lignes avec écart</span>
            <strong class="kpi-value">{{ inv.summary.lines_with_variance }}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Surplus</span>
            <strong class="kpi-value surplus-text">+ {{ inv.summary.surplus_bottles }} bouteilles</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Manque</span>
            <strong class="kpi-value shortage-text">− {{ inv.summary.shortage_bottles }} bouteilles</strong>
          </div>
        </div>
      }

      <div class="filters-card">
        <div class="filters-grid">
          <div class="field">
            <label class="label" for="line-search">Recherche</label>
            <input
              id="line-search"
              type="search"
              class="input"
              placeholder="Nom, référence..."
              [value]="lineSearch()"
              (input)="onSearchInput($event)"
            />
          </div>

          <div class="field">
            <label class="label" for="line-state">État</label>
            <select
              id="line-state"
              class="input"
              [value]="lineState()"
              (change)="onStateChange($event)"
            >
              <option value="">Toutes</option>
              <option value="uncounted">Non comptées</option>
              <option value="counted">Comptées</option>
              <option value="variance">Avec écart</option>
              <option value="excluded">Exclues</option>
            </select>
          </div>
        </div>
      </div>

      @if (loadingLines()) {
        <div class="list-card">
          <p class="muted-text">Chargement des lignes...</p>
        </div>
      } @else if (lines().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucune ligne d'inventaire trouvée.</p>
        </div>
      } @else {
        <div class="list-card desktop-only">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Produit</th>
                  <th>Stock théorique</th>
                  <th>Stock compté</th>
                  <th>Écart</th>
                  <th>Justification</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (line of lines(); track line.id) {
                  <tr [class.line-excluded]="line.excluded">
                    <td>
                      <div class="prod-name">{{ line.product.name }}</div>
                      <div class="prod-meta">{{ lineMeta(line) }}</div>
                    </td>
                    <td>
                      @if (line.theoretical?.label) {
                        <span>{{ line.theoretical?.label }}</span>
                      } @else {
                        <span>—</span>
                        <div class="prod-meta">figé au comptage</div>
                      }
                    </td>
                    <td>{{ line.counted_stock?.label || '—' }}</td>
                    <td>
                      @if (line.variance; as v) {
                        <span class="var-badge" [class]="'var-' + v.direction">
                          {{ v.label }}
                        </span>
                      } @else {
                        <span>—</span>
                      }
                    </td>
                    <td>{{ line.justification || '—' }}</td>
                    <td>
                      <div class="row-actions">
                        @if (canCountLine(line)) {
                          <button type="button" class="btn-sm" (click)="openCountModal(line)">
                            {{ line.counted ? 'Recompter' : 'Compter' }}
                          </button>
                        }
                        @if (canToggleExclude(line)) {
                          @if (line.excluded) {
                            <button type="button" class="btn-sm" (click)="toggleInclude(line)">
                              Réintégrer
                            </button>
                          } @else {
                            <button type="button" class="btn-sm" (click)="toggleExclude(line)">
                              Exclure
                            </button>
                          }
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="cards-list mobile-only">
          @for (line of lines(); track line.id) {
            <article class="mobile-card" [class.line-excluded]="line.excluded">
              <div class="mobile-card-top">
                <div>
                  <div class="prod-name">{{ line.product.name }}</div>
                  <div class="prod-meta">{{ lineMeta(line) }}</div>
                </div>
                @if (line.variance; as v) {
                  <span class="var-badge" [class]="'var-' + v.direction">{{ v.label }}</span>
                }
              </div>
              <div class="mobile-card-row">
                <span>Théorique :</span>
                <span>{{ line.theoretical?.label || '— (figé au comptage)' }}</span>
              </div>
              <div class="mobile-card-row">
                <span>Compté :</span>
                <span>{{ line.counted_stock?.label || '—' }}</span>
              </div>
              @if (line.justification) {
                <div class="mobile-card-row">
                  <span>Justification :</span>
                  <span>{{ line.justification }}</span>
                </div>
              }
              <div class="row-actions">
                @if (canCountLine(line)) {
                  <button type="button" class="btn-sm" (click)="openCountModal(line)">
                    {{ line.counted ? 'Recompter' : 'Compter' }}
                  </button>
                }
                @if (canToggleExclude(line)) {
                  @if (line.excluded) {
                    <button type="button" class="btn-sm" (click)="toggleInclude(line)">
                      Réintégrer
                    </button>
                  } @else {
                    <button type="button" class="btn-sm" (click)="toggleExclude(line)">
                      Exclure
                    </button>
                  }
                }
              </div>
            </article>
          }
        </div>

        <div class="pagination-bar">
          <span class="pagination-info">
            Page {{ page() }} sur {{ totalPages() }} ({{ totalCount() }} lignes)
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

      @if (countingLine(); as cLine) {
        <app-modal
          [title]="'Comptage — ' + cLine.product.name"
          [open]="true"
          (close)="closeCountModal()"
        >
          <form class="modal-form" (submit)="submitCount($event, false)" novalidate>
            <div class="two-cols">
              <div class="field">
                <label class="label" for="count-packs">{{ packsInputLabel(cLine) }}</label>
                <input
                  id="count-packs"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [value]="countPacks()"
                  (input)="countPacks.set($any($event.target).value)"
                />
              </div>

              <div class="field">
                <label class="label" for="count-bottles">Bouteilles restantes</label>
                <input
                  id="count-bottles"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [value]="countBottles()"
                  (input)="countBottles.set($any($event.target).value)"
                />
              </div>
            </div>

            @if (countError()) {
              <p class="field-error" role="alert">{{ countError() }}</p>
            }

            <div class="field">
              <label class="label" for="count-justification">Justification</label>
              <textarea
                id="count-justification"
                rows="2"
                class="textarea"
                [value]="countJustification()"
                (input)="countJustification.set($any($event.target).value)"
              ></textarea>
            </div>

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeCountModal()">
                Fermer
              </button>
              <button type="submit" class="btn-primary" [disabled]="savingCount()">
                Enregistrer
              </button>
              <button
                type="button"
                class="btn-secondary"
                [disabled]="savingCount()"
                (click)="submitCount($event, true)"
              >
                Enregistrer et passer au suivant
              </button>
            </div>
          </form>
        </app-modal>
      }

      @if (reasonAction()) {
        <app-modal
          [title]="reasonAction() === 'cancel' ? 'Annuler l inventaire' : 'Renvoyer en comptage'"
          [open]="true"
          (close)="closeReasonModal()"
        >
          <form class="modal-form" (submit)="submitReasonAction($event)" novalidate>
            <div class="field">
              <label class="label" for="transition-reason">Motif obligatoire*</label>
              <textarea
                id="transition-reason"
                rows="3"
                class="textarea"
                [value]="reasonText()"
                (input)="reasonText.set($any($event.target).value)"
              ></textarea>
              @if (reasonError()) {
                <p class="field-error" role="alert">{{ reasonError() }}</p>
              }
            </div>
            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeReasonModal()">
                Annuler
              </button>
              <button type="submit" class="btn-primary" [disabled]="busyAction()">
                Confirmer
              </button>
            </div>
          </form>
        </app-modal>
      }

      @if (validateConfirmOpen()) {
        <app-modal
          title="Validation"
          [open]="true"
          (close)="validateConfirmOpen.set(false)"
        >
          <div class="modal-form">
            <p class="muted-text">{{ validateConfirmMessage() }}</p>
            <div class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                (click)="validateConfirmOpen.set(false)"
              >
                Annuler
              </button>
              <button type="button" class="btn-primary" (click)="confirmValidate()">
                Valider
              </button>
            </div>
          </div>
        </app-modal>
      }
    </section>
  `,
  styles: [`
    .inv-detail-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .header-actions-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 0.85rem;
    }

    @media (max-width: 900px) {
      .kpi-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    .kpi-card,
    .filters-card,
    .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.05rem 1.25rem;
    }

    .kpi-card {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .kpi-label {
      font-size: 0.8rem;
      color: var(--jd-muted, #5b6b82);
    }

    .kpi-value {
      font-size: 1.25rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
    }

    .kpi-sub {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }

    .surplus-text {
      color: #166534;
    }

    .shortage-text {
      color: #991b1b;
    }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.85rem;
    }

    @media (max-width: 640px) {
      .filters-grid {
        grid-template-columns: 1fr;
      }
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

    .two-cols {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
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

    .line-excluded {
      opacity: 0.55;
      background: #f8fafc;
    }

    .prod-name {
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
    }

    .prod-meta {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }

    .status-pill,
    .var-badge {
      display: inline-block;
      padding: 0.2rem 0.58rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .st-DRAFT,
    .var-NONE {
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

    .st-VALIDATED,
    .var-SURPLUS {
      background: #e6f6ec;
      color: #166534;
    }

    .st-CANCELLED {
      background: #f1f5f9;
      color: #64748b;
      text-decoration: line-through;
    }

    .var-SHORTAGE {
      background: #fee2e2;
      color: #991b1b;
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
      background: #fef2f2;
      color: #991b1b;
      font-weight: 600;
      cursor: pointer;
    }

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .info-banner {
      padding: 0.8rem 1rem;
      border-radius: 10px;
      background: var(--jd-bg, #f4f7fc);
      color: var(--jd-text, #1f2a44);
      font-size: 0.86rem;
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

    .problems-list {
      margin: 0.4rem 0 0 1.2rem;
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
      gap: 0.85rem;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.55rem;
      flex-wrap: wrap;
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
export class InventoryDetailComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly invApi = inject(InventoriesApiService);
  private readonly toast = inject(ToastService);

  protected readonly userLabel = formatUserRef;
  protected readonly formatDate = formatDateFr;

  protected readonly canStart = computed(() =>
    this.auth.hasPermission('stock.inventory_start'),
  );
  protected readonly canValidate = computed(() =>
    this.auth.hasPermission('stock.inventory_validate'),
  );

  protected readonly depotId = signal<number | null>(null);

  protected readonly inventoryId = signal<string>('');
  protected readonly inventory = signal<InventoryItem | null>(null);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly transitionProblems = signal<string[]>([]);
  protected readonly busyAction = signal<boolean>(false);

  protected readonly lineSearch = signal<string>('');
  protected readonly lineState = signal<InventoryLineStateFilter>('');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);
  protected readonly lines = signal<InventoryLineItem[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly loadingLines = signal<boolean>(true);

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

  protected readonly scopeSubtitle = computed<string>(() => {
    const inv = this.inventory();
    if (!inv) return '';
    return inv.category?.name ? inv.category.name : 'Tous les produits actifs';
  });

  protected readonly validateConfirmOpen = signal<boolean>(false);
  protected readonly validateConfirmMessage = computed<string>(() => {
    const n = this.inventory()?.summary?.lines_with_variance ?? 0;
    return `Valider cet inventaire créera ${n} mouvement(s) d'ajustement de stock. Cette action est définitive.`;
  });

  protected readonly reasonAction = signal<'reopen' | 'cancel' | null>(null);
  protected readonly reasonText = signal<string>('');
  protected readonly reasonError = signal<string | null>(null);

  protected readonly countingLine = signal<InventoryLineItem | null>(null);
  protected readonly countPacks = signal<string>('0');
  protected readonly countBottles = signal<string>('0');
  protected readonly countJustification = signal<string>('');
  protected readonly countError = signal<string | null>(null);
  protected readonly savingCount = signal<boolean>(false);

  private readonly search$ = new Subject<string>();
  private searchSub?: Subscription;

  ngOnInit(): void {
    const id = String(this.route.snapshot.paramMap.get('id') ?? '');
    this.inventoryId.set(id);

    const qDepotRaw = this.route.snapshot.queryParamMap.get('depot');
    const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
    this.depotId.set(Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null);

    this.searchSub = this.search$.pipe(debounceTime(300)).subscribe(() => {
      this.page.set(1);
      this.loadLines();
    });

    if (id) {
      this.loadInventory();
      this.loadLines();
    }
  }

  ngOnDestroy(): void {
    this.searchSub?.unsubscribe();
  }

  protected loadInventory(): void {
    const id = this.inventoryId();
    if (!id) return;
    this.invApi.getInventory(id, this.depotId()).subscribe({
      next: (inv) => {
        this.inventory.set(inv);
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.errorMsg.set(
          err?.message ?? err?.error?.message ?? "Impossible de charger l'inventaire.",
        );
      },
    });
  }

  protected loadLines(): void {
    const id = this.inventoryId();
    if (!id) return;
    this.loadingLines.set(true);

    this.invApi
      .listLines(id, {
        search: this.lineSearch(),
        state: this.lineState(),
        page: this.page(),
        page_size: this.pageSize(),
      }, this.depotId())
      .subscribe({
        next: (res) => {
          this.lines.set(res?.results ?? []);
          this.totalCount.set(res?.count ?? 0);
          if (res?.page) this.page.set(res.page);
          this.loadingLines.set(false);
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.loadingLines.set(false);
          this.errorMsg.set(
            err?.message ?? err?.error?.message ?? "Impossible de charger les lignes d'inventaire.",
          );
        },
      });
  }

  protected canCancel(inv: InventoryItem): boolean {
    if (inv.status === 'VALIDATED' || inv.status === 'CANCELLED') return false;
    return this.canStart() || this.canValidate();
  }

  protected canCountLine(line: InventoryLineItem): boolean {
    return this.inventory()?.status === 'IN_PROGRESS' && this.canStart() && !line.excluded;
  }

  protected canToggleExclude(line: InventoryLineItem): boolean {
    const st = this.inventory()?.status;
    return (st === 'DRAFT' || st === 'IN_PROGRESS') && this.canStart();
  }

  protected lineMeta(line: InventoryLineItem): string {
    return [line.product.reference, line.product.brand_name].filter(Boolean).join(' · ');
  }

  protected onSearchInput(event: Event): void {
    this.lineSearch.set((event.target as HTMLInputElement).value);
    this.search$.next(this.lineSearch());
  }

  protected onStateChange(event: Event): void {
    this.lineState.set((event.target as HTMLSelectElement).value as InventoryLineStateFilter);
    this.page.set(1);
    this.loadLines();
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    this.loadLines();
  }

  protected runSimpleTransition(action: 'start' | 'submit'): void {
    const id = this.inventoryId();
    if (!id || this.busyAction()) return;
    this.busyAction.set(true);
    this.transitionProblems.set([]);

    const obs =
      action === 'start'
        ? this.invApi.startInventory(id)
        : this.invApi.submitInventory(id);

    obs.subscribe({
      next: (updated) => {
        this.busyAction.set(false);
        this.inventory.set(updated);
        this.toast.success(
          action === 'start' ? 'Comptage démarré.' : 'Inventaire soumis pour validation.',
        );
        this.loadLines();
      },
      error: (err: {
        message?: string;
        errors?: Record<string, string[] | string> | null;
        error?: { message?: string; errors?: Record<string, string[] | string> | null };
      }) => {
        this.busyAction.set(false);
        this.extractTransitionProblems(err);
      },
    });
  }

  protected openValidateConfirm(): void {
    this.transitionProblems.set([]);
    this.validateConfirmOpen.set(true);
  }

  protected confirmValidate(): void {
    const id = this.inventoryId();
    this.validateConfirmOpen.set(false);
    if (!id || this.busyAction()) return;

    this.busyAction.set(true);
    this.invApi.validateInventory(id).subscribe({
      next: (updated) => {
        this.busyAction.set(false);
        this.inventory.set(updated);
        this.toast.success('Inventaire validé.');
        this.loadLines();
      },
      error: (err: {
        message?: string;
        errors?: Record<string, string[] | string> | null;
        error?: { message?: string; errors?: Record<string, string[] | string> | null };
      }) => {
        this.busyAction.set(false);
        this.extractTransitionProblems(err);
      },
    });
  }

  protected openReasonModal(action: 'reopen' | 'cancel'): void {
    this.reasonAction.set(action);
    this.reasonText.set('');
    this.reasonError.set(null);
  }

  protected closeReasonModal(): void {
    if (this.busyAction()) return;
    this.reasonAction.set(null);
  }

  protected submitReasonAction(event: Event): void {
    event.preventDefault();
    const act = this.reasonAction();
    const id = this.inventoryId();
    if (!act || !id || this.busyAction()) return;

    const reason = this.reasonText().trim();
    if (!reason) {
      this.reasonError.set('Le motif est obligatoire.');
      return;
    }

    this.busyAction.set(true);
    this.reasonError.set(null);

    const obs =
      act === 'cancel'
        ? this.invApi.cancelInventory(id, { reason })
        : this.invApi.reopenInventory(id, { reason });

    obs.subscribe({
      next: (updated) => {
        this.busyAction.set(false);
        this.inventory.set(updated);
        this.reasonAction.set(null);
        this.toast.success(
          act === 'cancel' ? 'Inventaire annulé.' : 'Inventaire renvoyé en comptage.',
        );
        this.loadLines();
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.busyAction.set(false);
        this.reasonError.set(
          err?.message ?? err?.error?.message ?? "Impossible d'effectuer cette action.",
        );
      },
    });
  }

  protected toggleExclude(line: InventoryLineItem): void {
    const id = this.inventoryId();
    if (!id) return;
    this.invApi.excludeLine(id, line.id).subscribe({
      next: () => {
        this.toast.success('Ligne exclue.');
        this.loadInventory();
        this.loadLines();
      },
    });
  }

  protected toggleInclude(line: InventoryLineItem): void {
    const id = this.inventoryId();
    if (!id) return;
    this.invApi.includeLine(id, line.id).subscribe({
      next: () => {
        this.toast.success('Ligne réintégrée.');
        this.loadInventory();
        this.loadLines();
      },
    });
  }

  protected packsInputLabel(line: InventoryLineItem): string {
    const base = (line.product.pack_label ?? '').trim().toLowerCase();
    const plural =
      base === 'carton' || base === 'cartons'
        ? 'Cartons'
        : base === 'casier' || base === 'casiers' || !base
          ? 'Casiers'
          : pluralizePackLabel(base, 2).charAt(0).toUpperCase() +
            pluralizePackLabel(base, 2).slice(1);
    return `${plural} complets`;
  }

  protected openCountModal(line: InventoryLineItem): void {
    this.countingLine.set(line);
    this.countPacks.set(String(line.counted_stock?.packs ?? 0));
    this.countBottles.set(String(line.counted_stock?.loose_bottles ?? 0));
    this.countJustification.set(line.justification ?? '');
    this.countError.set(null);
  }

  protected closeCountModal(): void {
    if (this.savingCount()) return;
    this.countingLine.set(null);
  }

  protected submitCount(event: Event, moveNext: boolean): void {
    event.preventDefault();
    const line = this.countingLine();
    const invId = this.inventoryId();
    if (!line || !invId || this.savingCount()) return;

    this.countError.set(null);
    const rawPacks = this.countPacks().trim() === '' ? '0' : this.countPacks().trim();
    const rawBottles = this.countBottles().trim() === '' ? '0' : this.countBottles().trim();

    if (!/^\d+$/.test(rawPacks) || !/^\d+$/.test(rawBottles)) {
      this.countError.set('Saisissez des entiers positifs ou nuls.');
      return;
    }

    const packs = Number(rawPacks);
    const bottles = Number(rawBottles);
    const unitsPerPack = Number(line.product.units_per_pack ?? 0);

    if (unitsPerPack > 0 && bottles >= unitsPerPack) {
      this.countError.set(
        `Les bouteilles restantes doivent être strictement inférieures à ${unitsPerPack}.`,
      );
      return;
    }

    const justification = this.countJustification().trim();
    this.savingCount.set(true);

    this.invApi
      .countLine(invId, line.id, {
        packs,
        bottles,
        justification: justification || undefined,
      })
      .subscribe({
        next: (updatedLine) => {
          this.savingCount.set(false);
          const hasNonZeroVariance =
            Boolean(updatedLine?.variance) &&
            updatedLine.variance?.direction !== 'NONE' &&
            Number(updatedLine.variance?.bottles ?? 0) !== 0;

          if (hasNonZeroVariance && !justification) {
            const vLabel = updatedLine.variance?.label || 'écart constaté';
            this.countError.set(
              `Écart constaté (${vLabel}) : saisissez une justification.`,
            );
            queueMicrotask(() => {
              (document.getElementById('count-justification') as HTMLTextAreaElement | null)?.focus();
            });
            this.loadInventory();
            this.loadLines();
            return;
          }

          this.toast.success('Comptage enregistré.');
          this.loadInventory();
          this.loadLines();

          if (moveNext) {
            const curList = this.lines();
            const curIdx = curList.findIndex((l) => String(l.id) === String(line.id));
            const nextUncounted =
              curList.slice(curIdx + 1).find((l) => !l.counted && !l.excluded) ?? null;
            if (nextUncounted) {
              this.openCountModal(nextUncounted);
              return;
            }
          }

          this.countingLine.set(null);
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.savingCount.set(false);
          this.countError.set(
            err?.message ?? err?.error?.message ?? "Impossible d'enregistrer le comptage.",
          );
        },
      });
  }

  private extractTransitionProblems(err: {
    message?: string;
    errors?: Record<string, string[] | string> | null;
    error?: { message?: string; errors?: Record<string, string[] | string> | null };
  }): void {
    const list: string[] = [];
    const fieldErrors = err?.errors ?? err?.error?.errors ?? {};
    for (const val of Object.values(fieldErrors)) {
      if (Array.isArray(val)) {
        for (const entry of val) list.push(String(entry));
      } else if (val) {
        list.push(String(val));
      }
    }
    const mainMsg = err?.message ?? err?.error?.message ?? '';
    if (mainMsg) {
      list.unshift(mainMsg);
    }
    this.transitionProblems.set(list);
  }
}
