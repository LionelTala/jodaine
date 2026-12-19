import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import {
  AdjustmentPayload,
  BreakagePayload,
  CreateCountPayload,
  EmptyDashboardBrand,
  EmptiesApiService,
  OpeningPayload,
  ReturnToSupplierPayload,
  isDepotMissing,
} from '../../core/stock/empties.api';
import { Depot } from '../../core/models/depot.model';
import { DepotService } from '../../core/services/depot.service';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { EmptiesShellHeaderComponent } from './empties-parts';

type LevelActionKind = 'opening' | 'return' | 'breakage' | 'adjustment' | 'count';

/**
 * Regle metier : 1 casier = 12 bouteilles (regle fixe cote front).
 * Le backend renvoie le solde en bouteilles -> on convertit en casiers pour l'affichage principal.
 */
const BOTTLES_PER_PACK = 12;

function bottlesToPacks(bottles: number | string | null | undefined): number {
  const n = Number(bottles ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n / BOTTLES_PER_PACK);
}

@Component({
  selector: 'app-empties-levels',
  imports: [EmptiesShellHeaderComponent, ModalComponent],
  template: `
    <section class="empties-page">
      <app-empties-shell-header />

      <div class="depot-bar">
        @if (showDepotSelector()) {
          <div class="filter-field">
            <label for="empties-depot" class="field-label">Dépôt</label>
            <select
              id="empties-depot"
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

      @if (needsDepot()) {
        <div class="list-card" role="status">
          <p class="state-title">Veuillez sélectionner un dépôt pour afficher les données.</p>
          <p class="muted-text">Utilisez le sélecteur « Dépôt » ci-dessus.</p>
        </div>
      } @else if (errorMsg()) {
        <div class="alert-error" role="alert">{{ errorMsg() }}</div>
      } @else if (loading()) {
        <div class="list-card">
          <p class="muted-text">Chargement des soldes par marque...</p>
        </div>
      } @else if (brands().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucun solde d’emballage vide trouvé.</p>
        </div>
      } @else {
        <section class="summary-card" aria-label="Résumé global des emballages vides">
          <div class="summary-card__header">
            <div>
              <span class="summary-card__eyebrow">Vue globale</span>
              <h2 class="summary-card__title">Toutes marques confondues</h2>
            </div>
            <span class="summary-card__count">{{ brands().length }} marque(s)</span>
          </div>

          <div class="summary-card__metrics">
            <div class="summary-metric summary-metric--highlight">
              <span class="metric-label">Total casiers</span>
              <strong class="summary-metric__value">≈ {{ totalPacksAll() }} casiers</strong>
              <span class="metric-basis">1 casier = {{ bottlesPerPack }} bouteilles</span>
            </div>
            <div class="summary-metric">
              <span class="metric-label">Total bouteilles vides</span>
              <strong class="summary-metric__value">{{ totalBottlesAll() }}</strong>
              <span class="metric-basis">Source de vérité</span>
            </div>
          </div>
        </section>

        <div class="brand-grid">
          @for (b of brands(); track b.brand.id) {
            <article class="brand-card" [class.is-inactive]="!b.brand.is_active">
              <div class="brand-card__head">
                <h3 class="brand-card__title">{{ b.brand.name }}</h3>
                <span
                  class="status-pill"
                  [class.is-active]="b.brand.is_active"
                  [class.is-inactive]="!b.brand.is_active"
                >
                  {{ b.brand.is_active ? 'Actif' : 'Inactif' }}
                </span>
              </div>

              <div class="brand-card__metric brand-card__metric--main">
                <span class="metric-label">Solde en casiers</span>
                <strong class="metric-value metric-value--big">
                  ≈ {{ packsOf(b) }} casiers
                </strong>
                <span class="metric-sub">{{ b.total_empty_bottles }} bouteilles vides</span>
              </div>

              <div class="brand-card__actions">
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  (click)="openDetailsModal(b)"
                >
                  Voir le détail
                </button>

                @if (canManage()) {
                  <div class="action-menu-wrap">
                    <button
                      type="button"
                      class="btn-sm"
                      [attr.aria-expanded]="openMenuId() === b.brand.id"
                      (click)="toggleMenu(b.brand.id)"
                    >
                      Actions
                    </button>

                    @if (openMenuId() === b.brand.id) {
                      <div class="action-menu-dropdown" role="menu">
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('opening', b)"
                        >
                          Solde d'ouverture
                        </button>
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('return', b)"
                        >
                          Rendus au fournisseur
                        </button>
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('breakage', b)"
                        >
                          Casse
                        </button>
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('adjustment', b)"
                        >
                          Ajustement
                        </button>
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('count', b)"
                        >
                          Compter les vides
                        </button>
                      </div>
                    }
                  </div>
                }
              </div>
            </article>
          }
        </div>
      }

      @if (detailBrand(); as detail) {
        <app-modal
          [title]="'Détail — ' + detail.brand.name"
          [open]="true"
          (close)="closeDetailsModal()"
        >
          <div class="modal-form">
            <p class="modal-intro">
              Solde : <strong>≈ {{ packsOf(detail) }} casiers</strong>
              · <strong>{{ detail.total_empty_bottles }} bouteilles vides</strong>
            </p>

            @if (!detail.products || detail.products.length === 0) {
              <p class="empty-text">Aucun produit lié à cette marque.</p>
            } @else {
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Produit</th>
                      <th>Référence</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (prod of detail.products; track prod.id) {
                      <tr>
                        <td class="cell-product">{{ prod.name }}</td>
                        <td class="cell-mono">{{ prod.reference }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }

            <div class="modal-actions">
              <button type="button" class="btn-secondary" (click)="closeDetailsModal()">
                Fermer
              </button>
            </div>
          </div>
        </app-modal>
      }

      @if (activeAction(); as act) {
        @if (targetBrand(); as target) {
          <app-modal
            [title]="modalTitle(act, target)"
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
    .empties-page { display: flex; flex-direction: column; gap: 1.15rem; }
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

    .summary-card {
      background: linear-gradient(135deg, #ffffff 0%, #f8fafc 100%);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-left: 4px solid var(--jd-navy, #0a2a66);
      border-radius: 14px;
      padding: 1.15rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .summary-card__header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .summary-card__eyebrow {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--jd-orange, #f7941d);
    }

    .summary-card__title {
      margin: 0.1rem 0 0;
      font-size: 1.15rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
    }

    .summary-card__count {
      font-size: 0.8rem;
      font-weight: 700;
      padding: 0.25rem 0.65rem;
      border-radius: 999px;
      background: #eef2ff;
      color: var(--jd-navy, #0a2a66);
    }

    .summary-card__metrics {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1rem;
    }

    @media (max-width: 600px) {
      .summary-card__metrics { grid-template-columns: 1fr; }
    }

    .summary-metric {
      background: #ffffff;
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 10px;
      padding: 0.85rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .summary-metric--highlight {
      border-color: #fed7aa;
      background: #fffbeb;
    }

    .summary-metric__value {
      font-size: 1.65rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
      line-height: 1.15;
    }

    .brand-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      gap: 1rem;
    }

    .brand-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.1rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .brand-card.is-inactive { opacity: 0.65; }

    .brand-card__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
    }

    .brand-card__title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
      color: var(--jd-navy, #0a2a66);
    }

    .status-pill {
      display: inline-block;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }

    .status-pill.is-active { background: #e6f6ec; color: #166534; }
    .status-pill.is-inactive { background: #f1f5f9; color: #64748b; }

    .brand-card__metric {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .brand-card__metric--main {
      padding: 0.75rem 0.9rem;
      background: #fffbeb;
      border: 1px solid #fed7aa;
      border-radius: 10px;
    }

    .metric-label {
      font-size: 0.78rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--jd-muted, #5b6b82);
    }

    .metric-value {
      font-size: 1.35rem;
      font-weight: 800;
      color: var(--jd-text, #1f2a44);
    }

    .metric-value--big {
      font-size: 1.75rem;
      color: var(--jd-navy, #0a2a66);
    }

    .metric-sub {
      font-size: 0.8rem;
      color: var(--jd-muted, #5b6b82);
    }

    .metric-basis {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
      font-style: italic;
    }

    .brand-card__actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding-top: 0.5rem;
      border-top: 1px solid var(--jd-border, #e3e8f0);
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

    .btn-secondary {
      padding: 0.5rem 0.95rem;
      border: 1px solid var(--jd-border, #cbd5e1);
      border-radius: 8px;
      background: #ffffff;
      color: var(--jd-text, #1f2a44);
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

    .action-menu-wrap { position: relative; display: inline-block; }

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

    .menu-item:hover { background: var(--jd-bg, #f4f7fc); color: var(--jd-navy, #0a2a66); }

    .table-wrap { overflow-x: auto; }
    .data-table { width: 100%; border-collapse: collapse; }

    .data-table th, .data-table td {
      padding: 0.7rem 0.65rem;
      text-align: left;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.85rem;
    }

    .data-table th {
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .cell-product { font-weight: 700; color: var(--jd-navy, #0a2a66); }
    .cell-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.8rem; }

    .modal-form { display: flex; flex-direction: column; gap: 0.85rem; }
    .modal-intro { margin: 0; font-size: 0.88rem; color: var(--jd-text, #1f2a44); line-height: 1.5; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 0.6rem; }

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

    .alert-error {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #991b1b;
      font-size: 0.875rem;
    }

    .field-error { margin: 0; font-size: 0.8rem; font-weight: 500; color: #b91c1c; }

    .muted-text, .empty-text {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-muted, #5b6b82);
    }

    .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.05rem 1.25rem;
    }

    button:disabled { opacity: 0.55; cursor: not-allowed; }
  `],
})
export class EmptiesLevelsComponent implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(EmptiesApiService);
  private readonly depotService = inject(DepotService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();

  protected readonly bottlesPerPack = BOTTLES_PER_PACK;

  protected readonly canManage = computed(() =>
    this.auth.hasPermission('stock.empties_manage'),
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

  protected readonly brands = signal<EmptyDashboardBrand[]>([]);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly openMenuId = signal<number | string | null>(null);
  protected readonly detailBrand = signal<EmptyDashboardBrand | null>(null);

  protected readonly totalBottlesAll = computed<number>(() =>
    this.brands().reduce((sum, b) => sum + Number(b.total_empty_bottles ?? 0), 0),
  );

  protected readonly totalPacksAll = computed<number>(() =>
    bottlesToPacks(this.totalBottlesAll()),
  );

  protected readonly activeAction = signal<LevelActionKind | null>(null);
  protected readonly targetBrand = signal<EmptyDashboardBrand | null>(null);
  protected readonly adjustmentDirection = signal<'IN' | 'OUT'>('IN');
  protected readonly bottlesInput = signal<string>('');
  protected readonly reasonInput = signal<string>('');
  protected readonly bottlesError = signal<string | null>(null);
  protected readonly reasonError = signal<string | null>(null);
  protected readonly modalGeneralError = signal<string | null>(null);
  protected readonly submittingAction = signal<boolean>(false);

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
        this.brands.set([]);
        this.loading.set(false);
        this.errorMsg.set(null);
        return;
      }
      this.loadDashboard();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  protected packsOf(b: EmptyDashboardBrand): number {
    return bottlesToPacks(b.total_empty_bottles);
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
    });
  }

  protected loadDashboard(): void {
    if (this.needsDepot()) return;
    this.loading.set(true);
    this.errorMsg.set(null);

    this.api.getDashboard(this.depotId()).subscribe({
      next: (res) => {
        this.brands.set(res.brands ?? []);
        this.loading.set(false);
      },
      error: (err: { message?: string; error?: { message?: string } }) => {
        this.loading.set(false);
        this.errorMsg.set(
          isDepotMissing(err as never)
            ? 'Veuillez sélectionner un dépôt pour afficher les données.'
            : err?.message ?? err?.error?.message ?? 'Impossible de charger les soldes.',
        );
      },
    });
  }

  protected toggleMenu(brandId: number | string): void {
    this.openMenuId.set(this.openMenuId() === brandId ? null : brandId);
  }

  protected openDetailsModal(b: EmptyDashboardBrand): void {
    this.detailBrand.set(b);
  }

  protected closeDetailsModal(): void {
    this.detailBrand.set(null);
  }

  protected openActionModal(action: LevelActionKind, b: EmptyDashboardBrand): void {
    this.openMenuId.set(null);
    this.activeAction.set(action);
    this.targetBrand.set(b);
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
    this.targetBrand.set(null);
  }

  protected isReasonRequired(action: LevelActionKind): boolean {
    return action === 'breakage' || action === 'adjustment';
  }

  protected modalTitle(action: LevelActionKind, b: EmptyDashboardBrand): string {
    const name = b.brand.name;
    switch (action) {
      case 'opening': return `Solde d'ouverture — ${name}`;
      case 'return': return `Rendus au fournisseur — ${name}`;
      case 'breakage': return `Casse — ${name}`;
      case 'adjustment': return `Ajustement — ${name}`;
      case 'count': return `Compter les vides — ${name}`;
    }
  }

  protected submitAction(event: Event): void {
    event.preventDefault();
    const action = this.activeAction();
    const b = this.targetBrand();
    if (!action || !b || this.submittingAction()) return;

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

    const brandId = b.brand.id;
    const depot = this.depotId();
    this.submittingAction.set(true);

    if (action === 'opening') {
      const payload: OpeningPayload = { brand: brandId, bottles };
      this.api.createOpening(payload, depot).subscribe({
        next: () => this.handleSuccess("Solde d'ouverture enregistré."),
        error: (err) => this.handleError(err, "Impossible d'enregistrer le solde d'ouverture."),
      });
      return;
    }

    if (action === 'return') {
      const payload: ReturnToSupplierPayload = {
        brand: brandId,
        bottles,
        ...(reason ? { reason } : {}),
      };
      this.api.createReturnToSupplier(payload, depot).subscribe({
        next: () => this.handleSuccess('Rendu au fournisseur enregistré.'),
        error: (err) => this.handleError(err, "Impossible d'enregistrer le rendu."),
      });
      return;
    }

    if (action === 'breakage') {
      const payload: BreakagePayload = { brand: brandId, bottles, reason };
      this.api.createBreakage(payload, depot).subscribe({
        next: () => this.handleSuccess('Casse enregistrée.'),
        error: (err) => this.handleError(err, "Impossible d'enregistrer la casse."),
      });
      return;
    }

    if (action === 'adjustment') {
      const payload: AdjustmentPayload = {
        brand: brandId,
        direction: this.adjustmentDirection(),
        bottles,
        reason,
      };
      this.api.createAdjustment(payload, depot).subscribe({
        next: () => this.handleSuccess('Ajustement enregistré.'),
        error: (err) => this.handleError(err, "Impossible d'enregistrer l'ajustement."),
      });
      return;
    }

    const payload: CreateCountPayload = {
      brand: brandId,
      counted_bottles: bottles,
      ...(reason ? { justification: reason } : {}),
    };
    this.api.createCount(payload, depot).subscribe({
      next: (created) => {
        this.submittingAction.set(false);
        this.activeAction.set(null);
        this.targetBrand.set(null);
        const label = created?.variance_label || 'Aucun écart';
        if (created?.movement) {
          this.toast.warning(`Écart constaté : ${label}. Un ajustement a été enregistré.`);
        } else {
          this.toast.success(`Comptage enregistré (${label}).`);
        }
        this.loadDashboard();
      },
      error: (err) => this.handleError(err, "Impossible d'enregistrer le comptage."),
    });
  }

  private handleSuccess(message: string): void {
    this.submittingAction.set(false);
    this.activeAction.set(null);
    this.targetBrand.set(null);
    this.toast.success(message);
    this.loadDashboard();
  }

  private handleError(err: unknown, fallback: string): void {
    const e = err as { message?: string; error?: { message?: string } };
    this.submittingAction.set(false);
    this.modalGeneralError.set(e?.message ?? e?.error?.message ?? fallback);
  }
}