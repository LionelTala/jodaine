import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Subject, Subscription, debounceTime } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  AdjustmentPayload,
  BreakagePayload,
  CreateCountPayload,
  EmptiesApiService,
  EmptyLevelItem,
  EmptySummary,
  OpeningPayload,
  ReturnToSupplierPayload,
} from '../../core/stock/empties.api';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { EmptiesShellHeaderComponent, formatEmptiesDateFr } from './empties-parts';

type LevelActionKind = 'opening' | 'return' | 'breakage' | 'adjustment' | 'count';

@Component({
  selector: 'app-empties-levels',
  imports: [EmptiesShellHeaderComponent, ModalComponent],
  template: `
    <section class="empties-page">
      <app-empties-shell-header />

      @if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      }

      @if (summary(); as sum) {
        <div class="kpi-grid">
          <div class="kpi-card">
            <span class="kpi-label">Types de contenant</span>
            <strong class="kpi-value">{{ sum.container_types }}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Bouteilles vides au total</span>
            <strong class="kpi-value">{{ sum.total_bottles }}</strong>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Comptages avec écart sur 30 jours</span>
            <strong class="kpi-value">{{ sum.counts_with_variance_last_30_days }}</strong>
          </div>
        </div>
      }

      <div class="filters-card">
        <div class="field max-w-md">
          <label class="label" for="empties-level-search">Recherche</label>
          <input
            id="empties-level-search"
            type="search"
            class="input"
            placeholder="Type de contenant ou produit..."
            [value]="search()"
            (input)="onSearchInput($event)"
          />
        </div>
      </div>

      @if (loading()) {
        <div class="list-card">
          <p class="muted-text">Chargement des soldes d’emballages vides...</p>
        </div>
      } @else if (levels().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucun solde d’emballage vide trouvé.</p>
        </div>
      } @else {
        <div class="list-card desktop-only">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Type de contenant</th>
                  <th>Produits liés</th>
                  <th>Solde</th>
                  <th>Dernier mouvement</th>
                  @if (canManage()) {
                    <th>Actions</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (item of levels(); track item.container.id) {
                  <tr>
                    <td class="container-name">{{ item.container.name }}</td>
                    <td>
                      <div class="chips-row">
                        @for (prod of visibleProducts(item); track prod.id) {
                          <span class="prod-chip">{{ prod.name }}</span>
                        }
                        @if (extraProductsCount(item) > 0) {
                          <span class="prod-chip chip-more">+{{ extraProductsCount(item) }}</span>
                        }
                      </div>
                    </td>
                    <td class="balance-cell">{{ balanceLabel(item.bottles) }}</td>
                    <td>{{ lastMovementLabel(item.last_movement_at) }}</td>
                    @if (canManage()) {
                      <td>
                        <div class="action-menu-wrap">
                          <button
                            type="button"
                            class="btn-sm"
                            [attr.aria-expanded]="openMenuId() === item.container.id"
                            (click)="toggleMenu(item.container.id)"
                          >
                            Actions
                          </button>
                          @if (openMenuId() === item.container.id) {
                            <div class="action-menu-dropdown" role="menu">
                              <button
                                type="button"
                                class="menu-item"
                                role="menuitem"
                                (click)="openActionModal('opening', item)"
                              >
                                Solde d'ouverture
                              </button>
                              <button
                                type="button"
                                class="menu-item"
                                role="menuitem"
                                (click)="openActionModal('return', item)"
                              >
                                Rendus au fournisseur
                              </button>
                              <button
                                type="button"
                                class="menu-item"
                                role="menuitem"
                                (click)="openActionModal('breakage', item)"
                              >
                                Casse
                              </button>
                              <button
                                type="button"
                                class="menu-item"
                                role="menuitem"
                                (click)="openActionModal('adjustment', item)"
                              >
                                Ajustement
                              </button>
                              <button
                                type="button"
                                class="menu-item"
                                role="menuitem"
                                (click)="openActionModal('count', item)"
                              >
                                Compter les vides
                              </button>
                            </div>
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
          @for (item of levels(); track item.container.id) {
            <article class="mobile-card">
              <div class="mobile-card-top">
                <strong class="container-name">{{ item.container.name }}</strong>
                <span class="balance-cell">{{ balanceLabel(item.bottles) }}</span>
              </div>
              <div class="chips-row">
                @for (prod of visibleProducts(item); track prod.id) {
                  <span class="prod-chip">{{ prod.name }}</span>
                }
                @if (extraProductsCount(item) > 0) {
                  <span class="prod-chip chip-more">+{{ extraProductsCount(item) }}</span>
                }
              </div>
              <div class="mobile-card-row">
                <span>Dernier mouvement :</span>
                <span>{{ lastMovementLabel(item.last_movement_at) }}</span>
              </div>
              @if (canManage()) {
                <div class="mobile-actions-grid">
                  <button type="button" class="btn-sm" (click)="openActionModal('opening', item)">
                    Solde d'ouverture
                  </button>
                  <button type="button" class="btn-sm" (click)="openActionModal('return', item)">
                    Rendus au fournisseur
                  </button>
                  <button type="button" class="btn-sm" (click)="openActionModal('breakage', item)">
                    Casse
                  </button>
                  <button type="button" class="btn-sm" (click)="openActionModal('adjustment', item)">
                    Ajustement
                  </button>
                  <button type="button" class="btn-sm" (click)="openActionModal('count', item)">
                    Compter les vides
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

      @if (activeAction(); as act) {
        @if (targetLevel(); as lvl) {
          <app-modal
            [title]="modalTitle(act, lvl)"
            [open]="true"
            (close)="closeActionModal()"
          >
            <form class="modal-form" (submit)="submitAction($event)" novalidate>
              @if (act === 'adjustment') {
                <div class="field">
                  <label class="label" for="empties-adj-dir">Sens de l'ajustement</label>
                  <select
                    id="empties-adj-dir"
                    class="input"
                    [value]="adjustmentDirection()"
                    (change)="adjustmentDirection.set($any($event.target).value)"
                  >
                    <option value="IN">Ajout (+)</option>
                    <option value="OUT">Retrait (−)</option>
                  </select>
                </div>
              }

              <div class="field">
                <label class="label" for="empties-bottles-input">
                  {{ act === 'count' ? 'Nombre de bouteilles comptées' : 'Nombre de bouteilles' }}
                </label>
                <input
                  id="empties-bottles-input"
                  type="text"
                  inputmode="numeric"
                  class="input"
                  [value]="bottlesInput()"
                  (input)="bottlesInput.set($any($event.target).value)"
                />
                @if (bottlesError()) {
                  <p class="field-error" role="alert">{{ bottlesError() }}</p>
                }
              </div>

              @if (act !== 'opening') {
                <div class="field">
                  <label class="label" for="empties-reason-input">
                    {{ isReasonRequired(act) ? 'Justification*' : 'Justification (facultative)' }}
                  </label>
                  <textarea
                    id="empties-reason-input"
                    rows="3"
                    class="textarea"
                    [value]="reasonInput()"
                    (input)="reasonInput.set($any($event.target).value)"
                  ></textarea>
                  @if (reasonError()) {
                    <p class="field-error" role="alert">{{ reasonError() }}</p>
                  }
                </div>
              }

              @if (modalGeneralError()) {
                <div class="alert-error" role="alert">{{ modalGeneralError() }}</div>
              }

              <div class="modal-actions">
                <button type="button" class="btn-secondary" (click)="closeActionModal()">
                  Annuler
                </button>
                <button type="submit" class="btn-primary" [disabled]="submittingAction()">
                  {{ submittingAction() ? 'Enregistrement...' : 'Enregistrer' }}
                </button>
              </div>
            </form>
          </app-modal>
        }
      }
    </section>
  `,
  styles: [`
    .empties-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.85rem;
    }

    @media (max-width: 820px) {
      .kpi-grid {
        grid-template-columns: 1fr;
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
      font-size: 1.3rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
    }

    .max-w-md {
      max-width: 360px;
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
      overflow-x: visible;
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

    .balance-cell {
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
    }

    .chips-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.3rem;
    }

    .prod-chip {
      display: inline-block;
      padding: 0.15rem 0.5rem;
      border-radius: 999px;
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--jd-text, #1f2a44);
    }

    .chip-more {
      background: #eef2ff;
      color: var(--jd-navy, #0a2a66);
    }

    .action-menu-wrap {
      position: relative;
      display: inline-block;
    }

    .action-menu-dropdown {
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      z-index: 25;
      min-width: 195px;
      background: #ffffff;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 10px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
      display: flex;
      flex-direction: column;
      padding: 0.3rem;
    }

    .menu-item {
      width: 100%;
      text-align: left;
      padding: 0.45rem 0.65rem;
      border: none;
      border-radius: 7px;
      background: transparent;
      color: var(--jd-text, #1f2a44);
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
    }

    .menu-item:hover {
      background: var(--jd-bg, #f4f7fc);
      color: var(--jd-navy, #0a2a66);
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

    .mobile-card-top,
    .mobile-card-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.84rem;
    }

    .mobile-actions-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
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
export class EmptiesLevelsComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly api = inject(EmptiesApiService);
  private readonly toast = inject(ToastService);

  protected readonly canManage = computed(() =>
    this.auth.hasPermission('stock.empties_manage'),
  );

  protected readonly summary = signal<EmptySummary | null>(null);
  protected readonly levels = signal<EmptyLevelItem[]>([]);
  protected readonly search = signal<string>('');
  protected readonly page = signal<number>(1);
  protected readonly pageSize = signal<number>(10);
  protected readonly totalCount = signal<number>(0);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize())),
  );

  protected readonly openMenuId = signal<number | string | null>(null);
  protected readonly activeAction = signal<LevelActionKind | null>(null);
  protected readonly targetLevel = signal<EmptyLevelItem | null>(null);
  protected readonly adjustmentDirection = signal<'IN' | 'OUT'>('IN');
  protected readonly bottlesInput = signal<string>('');
  protected readonly reasonInput = signal<string>('');
  protected readonly bottlesError = signal<string | null>(null);
  protected readonly reasonError = signal<string | null>(null);
  protected readonly modalGeneralError = signal<string | null>(null);
  protected readonly submittingAction = signal<boolean>(false);

  private readonly search$ = new Subject<string>();
  private searchSub?: Subscription;

  ngOnInit(): void {
    this.searchSub = this.search$.pipe(debounceTime(300)).subscribe(() => {
      this.page.set(1);
      this.loadLevels();
    });

    this.loadSummary();
    this.loadLevels();
  }

  ngOnDestroy(): void {
    this.searchSub?.unsubscribe();
  }

  protected loadSummary(): void {
    this.api.getSummary().subscribe({
      next: (s) => this.summary.set(s),
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.errorMsg.set(
          err?.message ?? err?.error?.message ?? 'Impossible de charger la synthèse.',
        );
      },
    });
  }

  protected loadLevels(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.api
      .listLevels({
        search: this.search(),
        page: this.page(),
        page_size: this.pageSize(),
      })
      .subscribe({
        next: (res) => {
          this.levels.set(res?.results ?? []);
          this.totalCount.set(res?.count ?? 0);
          if (res?.page) this.page.set(res.page);
          this.loading.set(false);
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.loading.set(false);
          this.errorMsg.set(
            err?.message ?? err?.error?.message ?? 'Impossible de charger les soldes.',
          );
        },
      });
  }

  protected onSearchInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.search.set(val);
    this.search$.next(val);
  }

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.page.set(targetPage);
    this.loadLevels();
  }

  protected visibleProducts(item: EmptyLevelItem) {
    return (item.products ?? []).slice(0, 3);
  }

  protected extraProductsCount(item: EmptyLevelItem): number {
    return Math.max(0, (item.products ?? []).length - 3);
  }

  protected balanceLabel(bottles: number): string {
    const n = Number(bottles ?? 0);
    if (n <= 0) return 'Aucune bouteille vide';
    return `${n} bouteilles vides`;
  }

  protected lastMovementLabel(iso: string | null | undefined): string {
    if (!iso) return 'Aucun';
    return formatEmptiesDateFr(iso);
  }

  protected toggleMenu(containerId: number | string): void {
    this.openMenuId.set(this.openMenuId() === containerId ? null : containerId);
  }

  protected openActionModal(action: LevelActionKind, item: EmptyLevelItem): void {
    this.openMenuId.set(null);
    this.activeAction.set(action);
    this.targetLevel.set(item);
    this.adjustmentDirection.set('IN');
    this.bottlesInput.set('');
    this.reasonInput.set('');
    this.bottlesError.set(null);
    this.reasonError.set(null);
    this.modalGeneralError.set(null);
  }

  protected closeActionModal(): void {
    if (this.submittingAction()) return;
    this.activeAction.set(null);
    this.targetLevel.set(null);
  }

  protected isReasonRequired(action: LevelActionKind): boolean {
    return action === 'breakage' || action === 'adjustment';
  }

  protected modalTitle(action: LevelActionKind, item: EmptyLevelItem): string {
    const name = item.container.name;
    switch (action) {
      case 'opening':
        return `Solde d'ouverture — ${name}`;
      case 'return':
        return `Rendus au fournisseur — ${name}`;
      case 'breakage':
        return `Casse — ${name}`;
      case 'adjustment':
        return `Ajustement — ${name}`;
      case 'count':
        return `Compter les vides — ${name}`;
    }
  }

  protected submitAction(event: Event): void {
    event.preventDefault();
    const action = this.activeAction();
    const level = this.targetLevel();
    if (!action || !level || this.submittingAction()) return;

    this.bottlesError.set(null);
    this.reasonError.set(null);
    this.modalGeneralError.set(null);

    const rawBottles = this.bottlesInput().trim();
    if (!/^\d+$/.test(rawBottles)) {
      this.bottlesError.set(
        action === 'count'
          ? 'Saisissez un entier supérieur ou égal à 0.'
          : 'Saisissez un entier supérieur ou égal à 1.',
      );
      return;
    }

    const bottles = Number(rawBottles);
    if (action === 'count') {
      if (bottles < 0) {
        this.bottlesError.set('Saisissez un entier supérieur ou égal à 0.');
        return;
      }
    } else if (bottles < 1) {
      this.bottlesError.set('Saisissez un entier supérieur ou égal à 1.');
      return;
    }

    const reason = this.reasonInput().trim();
    if (this.isReasonRequired(action) && !reason) {
      this.reasonError.set('La justification est obligatoire.');
      return;
    }

    const containerId = level.container.id;
    this.submittingAction.set(true);

    if (action === 'opening') {
      const payload: OpeningPayload = { container: containerId, bottles };
      this.api.createOpening(payload).subscribe({
        next: () => {
          this.submittingAction.set(false);
          this.activeAction.set(null);
          this.targetLevel.set(null);
          this.toast.success("Solde d'ouverture enregistré.");
          this.loadSummary();
          this.loadLevels();
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.submittingAction.set(false);
          this.modalGeneralError.set(
            err?.message ?? err?.error?.message ?? "Impossible d'enregistrer le solde d'ouverture.",
          );
        },
      });
      return;
    }

    if (action === 'return') {
      const payload: ReturnToSupplierPayload = {
        container: containerId,
        bottles,
        ...(reason ? { reason } : {}),
      };
      this.api.createReturnToSupplier(payload).subscribe({
        next: () => {
          this.submittingAction.set(false);
          this.activeAction.set(null);
          this.targetLevel.set(null);
          this.toast.success('Rendu au fournisseur enregistré.');
          this.loadSummary();
          this.loadLevels();
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.submittingAction.set(false);
          this.modalGeneralError.set(
            err?.message ?? err?.error?.message ?? "Impossible d'enregistrer le rendu.",
          );
        },
      });
      return;
    }

    if (action === 'breakage') {
      const payload: BreakagePayload = { container: containerId, bottles, reason };
      this.api.createBreakage(payload).subscribe({
        next: () => {
          this.submittingAction.set(false);
          this.activeAction.set(null);
          this.targetLevel.set(null);
          this.toast.success('Casse enregistrée.');
          this.loadSummary();
          this.loadLevels();
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.submittingAction.set(false);
          this.modalGeneralError.set(
            err?.message ?? err?.error?.message ?? "Impossible d'enregistrer la casse.",
          );
        },
      });
      return;
    }

    if (action === 'adjustment') {
      const payload: AdjustmentPayload = {
        container: containerId,
        direction: this.adjustmentDirection(),
        bottles,
        reason,
      };
      this.api.createAdjustment(payload).subscribe({
        next: () => {
          this.submittingAction.set(false);
          this.activeAction.set(null);
          this.targetLevel.set(null);
          this.toast.success('Ajustement enregistré.');
          this.loadSummary();
          this.loadLevels();
        },
        error: (err: { message?: string; error?: { message?: string } }) => {
          this.submittingAction.set(false);
          this.modalGeneralError.set(
            err?.message ?? err?.error?.message ?? "Impossible d'enregistrer l'ajustement.",
          );
        },
      });
      return;
    }

    const payload: CreateCountPayload = {
      container: containerId,
      counted_bottles: bottles,
      ...(reason ? { justification: reason } : {}),
    };
    this.api.createCount(payload).subscribe({
      next: (created) => {
        this.submittingAction.set(false);
        this.activeAction.set(null);
        this.targetLevel.set(null);
        const label = created?.variance_label || 'Aucun écart';
        if (created?.movement) {
          this.toast.warning(
            `Écart constaté : ${label}. Un ajustement a été enregistré.`,
          );
        } else {
          this.toast.success(`Comptage enregistré (${label}).`);
        }
        this.loadSummary();
        this.loadLevels();
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.submittingAction.set(false);
        this.modalGeneralError.set(
          err?.message ?? err?.error?.message ?? "Impossible d'enregistrer le comptage.",
        );
      },
    });
  }
}
