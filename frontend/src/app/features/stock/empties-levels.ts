import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import {
  AdjustmentPayload,
  BreakagePayload,
  CreateCountPayload,
  EmptyDashboardContainer,
  EmptiesApiService,
  OpeningPayload,
  ReturnToSupplierPayload,
} from '../../core/stock/empties.api';
import { ToastService } from '../../core/toast/toast';
import { ModalComponent } from '../../shared/modal';
import { EmptiesShellHeaderComponent } from './empties-parts';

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

      @if (loading()) {
        <div class="list-card">
          <p class="muted-text">Chargement des soldes par marque...</p>
        </div>
      } @else if (containers().length === 0) {
        <div class="list-card">
          <p class="empty-text">Aucun solde d’emballage vide trouvé.</p>
        </div>
      } @else {
        <!-- CARTE GÉNÉRALE TOUTES MARQUES CONFONDUES -->
        <section class="summary-card" aria-label="Résumé global des emballages vides">
          <div class="summary-card__header">
            <div>
              <span class="summary-card__eyebrow">Vue globale</span>
              <h2 class="summary-card__title">Toutes marques confondues</h2>
            </div>
            <span class="summary-card__count">{{ containers().length }} marque(s)</span>
          </div>

          <div class="summary-card__metrics">
            <div class="summary-metric">
              <span class="metric-label">Total bouteilles vides</span>
              <strong class="summary-metric__value">{{ totalBottlesAll() }}</strong>
            </div>

            <div class="summary-metric summary-metric--highlight">
              <span class="metric-label">Total casiers estimés</span>
              <strong class="summary-metric__value">≈ {{ totalEstimatedPacksAll() }}</strong>
              <span class="metric-basis">Somme des estimations par marque</span>
            </div>
          </div>
        </section>

        <!-- GRILLE PAR MARQUE -->
        <div class="brand-grid">
          @for (container of containers(); track container.container_id) {
            <article class="brand-card" [class.is-inactive]="!container.is_active">
              <div class="brand-card__head">
                <h3 class="brand-card__title">{{ container.brand_name }}</h3>
                <span
                  class="status-pill"
                  [class.is-active]="container.is_active"
                  [class.is-inactive]="!container.is_active"
                >
                  {{ container.is_active ? 'Actif' : 'Inactif' }}
                </span>
              </div>

              <div class="brand-card__metric">
                <span class="metric-label">Bouteilles vides</span>
                <strong class="metric-value">{{ container.total_empty_bottles }}</strong>
              </div>

              <div class="brand-card__metric brand-card__metric--estimate">
                <span class="metric-label">Casiers estimés</span>
                <strong class="metric-value">≈ {{ container.estimated_packs }}</strong>
                <span class="metric-basis">{{ container.estimated_packs_basis }}</span>
              </div>

              <div class="brand-card__actions">
                <button
                  type="button"
                  class="btn-secondary btn-sm"
                  (click)="openDetailsModal(container)"
                >
                  Voir le détail par format
                </button>

                @if (canManage()) {
                  <div class="action-menu-wrap">
                    <button
                      type="button"
                      class="btn-sm"
                      [attr.aria-expanded]="openMenuId() === container.container_id"
                      (click)="toggleMenu(container.container_id)"
                    >
                      Actions
                    </button>

                    @if (openMenuId() === container.container_id) {
                      <div class="action-menu-dropdown" role="menu">
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('opening', container)"
                        >
                          Solde d'ouverture
                        </button>
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('return', container)"
                        >
                          Rendus au fournisseur
                        </button>
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('breakage', container)"
                        >
                          Casse
                        </button>
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('adjustment', container)"
                        >
                          Ajustement
                        </button>
                        <button
                          type="button"
                          class="menu-item"
                          role="menuitem"
                          (click)="openActionModal('count', container)"
                        >
                          Compter les vides
                        </button>
                        <div class="menu-divider"></div>
                        <button
                          type="button"
                          class="menu-item menu-item--danger"
                          role="menuitem"
                          (click)="openDeleteModal(container)"
                        >
                          Supprimer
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

      <!-- MODALE : Détail par format -->
      @if (detailContainer(); as detail) {
        <app-modal
          [title]="'Détail par format — ' + detail.brand_name"
          [open]="true"
          (close)="closeDetailsModal()"
        >
          <div class="modal-form">
            <p class="modal-intro">
              Total de bouteilles vides : <strong>{{ detail.total_empty_bottles }}</strong> ·
              Estimation : <strong>≈ {{ detail.estimated_packs }} casiers</strong>
              <br />
              <span class="modal-basis">Base : {{ detail.estimated_packs_basis }}</span>
            </p>

            @if (detail.products.length === 0) {
              <p class="empty-text">Aucun produit lié à cette marque.</p>
            } @else {
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Produit</th>
                      <th>Référence</th>
                      <th>Volume</th>
                      <th>Unités / pack</th>
                      <th>Casiers théoriques</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (prod of detail.products; track prod.product_id) {
                      <tr>
                        <td class="cell-product">{{ prod.name }}</td>
                        <td class="cell-mono">{{ prod.reference }}</td>
                        <td>{{ prod.volume_cl ? prod.volume_cl + ' cl' : '—' }}</td>
                        <td>{{ prod.units_per_pack }}</td>
                        <td class="cell-strong">{{ prod.theoretical_packs }}</td>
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

      <!-- MODALE : Confirmation suppression contenant -->
      @if (containerToDelete(); as delTarget) {
        <app-modal
          [title]="'Supprimer — ' + delTarget.brand_name"
          [open]="true"
          (close)="closeDeleteModal()"
        >
          <div class="modal-form">
            <p class="modal-intro">
              Voulez-vous vraiment supprimer le contenant
              <strong>{{ delTarget.brand_name }}</strong>
              (solde actuel : <strong>{{ delTarget.total_empty_bottles }} bouteilles</strong>) ?
            </p>
            <p class="field-error">
              Cette action est irréversible et peut échouer si des mouvements ou produits y sont rattachés.
            </p>

            @if (deleteError()) {
              <div class="alert-error" role="alert">{{ deleteError() }}</div>
            }

            <div class="modal-actions">
              <button
                type="button"
                class="btn-secondary"
                [disabled]="submittingDelete()"
                (click)="closeDeleteModal()"
              >
                Annuler
              </button>
              <button
                type="button"
                class="btn-danger"
                [disabled]="submittingDelete()"
                (click)="confirmDeleteContainer()"
              >
                {{ submittingDelete() ? 'Suppression...' : 'Supprimer' }}
              </button>
            </div>
          </div>
        </app-modal>
      }

      <!-- MODALE : Action sur le solde -->
      @if (activeAction(); as act) {
        @if (targetContainer(); as target) {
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
    .empties-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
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
      .summary-card__metrics {
        grid-template-columns: 1fr;
      }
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

    .brand-card.is-inactive {
      opacity: 0.65;
    }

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

    .status-pill.is-active {
      background: #e6f6ec;
      color: #166534;
    }

    .status-pill.is-inactive {
      background: #f1f5f9;
      color: #64748b;
    }

    .brand-card__metric {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .brand-card__metric--estimate {
      padding-top: 0.5rem;
      border-top: 1px dashed var(--jd-border, #e3e8f0);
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

    .btn-danger {
      padding: 0.5rem 1.05rem;
      border: none;
      border-radius: 8px;
      background: #dc2626;
      color: #ffffff;
      font-weight: 600;
      cursor: pointer;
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

    .menu-item--danger {
      color: #b91c1c;
    }

    .menu-item--danger:hover {
      background: #fef2f2;
      color: #991b1b;
    }

    .menu-divider {
      height: 1px;
      background: var(--jd-border, #e3e8f0);
      margin: 0.25rem 0;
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

    .cell-product {
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
    }

    .cell-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.8rem;
    }

    .cell-strong {
      font-weight: 700;
    }

    .modal-form {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .modal-intro {
      margin: 0;
      font-size: 0.88rem;
      color: var(--jd-text, #1f2a44);
      line-height: 1.5;
    }

    .modal-basis {
      font-style: italic;
      color: var(--jd-muted, #5b6b82);
      font-size: 0.8rem;
    }

    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.6rem;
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

    .list-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.05rem 1.25rem;
    }

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
  `],
})
export class EmptiesLevelsComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly api = inject(EmptiesApiService);
  private readonly toast = inject(ToastService);

  protected readonly canManage = computed(() =>
    this.auth.hasPermission('stock.empties_manage'),
  );

  protected readonly containers = signal<EmptyDashboardContainer[]>([]);
  protected readonly loading = signal<boolean>(true);
  protected readonly errorMsg = signal<string | null>(null);
  protected readonly openMenuId = signal<number | string | null>(null);
  protected readonly detailContainer = signal<EmptyDashboardContainer | null>(null);

  protected readonly totalBottlesAll = computed<number>(() =>
    this.containers().reduce((sum, c) => sum + Number(c.total_empty_bottles ?? 0), 0),
  );

  protected readonly totalEstimatedPacksAll = computed<number>(() =>
    this.containers().reduce((sum, c) => sum + Number(c.estimated_packs ?? 0), 0),
  );

  protected readonly containerToDelete = signal<EmptyDashboardContainer | null>(null);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly submittingDelete = signal<boolean>(false);

  protected readonly activeAction = signal<LevelActionKind | null>(null);
  protected readonly targetContainer = signal<EmptyDashboardContainer | null>(null);
  protected readonly adjustmentDirection = signal<'IN' | 'OUT'>('IN');
  protected readonly bottlesInput = signal<string>('');
  protected readonly reasonInput = signal<string>('');
  protected readonly bottlesError = signal<string | null>(null);
  protected readonly reasonError = signal<string | null>(null);
  protected readonly modalGeneralError = signal<string | null>(null);
  protected readonly submittingAction = signal<boolean>(false);

  ngOnInit(): void {
    this.loadDashboard();
  }

  protected loadDashboard(): void {
    this.loading.set(true);
    this.errorMsg.set(null);

    this.api.getDashboard().subscribe({
      next: (res) => {
        this.containers.set(res.containers ?? []);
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

  protected toggleMenu(containerId: number | string): void {
    this.openMenuId.set(this.openMenuId() === containerId ? null : containerId);
  }

  protected openDetailsModal(container: EmptyDashboardContainer): void {
    this.detailContainer.set(container);
  }

  protected closeDetailsModal(): void {
    this.detailContainer.set(null);
  }

  protected openDeleteModal(container: EmptyDashboardContainer): void {
    this.openMenuId.set(null);
    this.containerToDelete.set(container);
    this.deleteError.set(null);
  }

  protected closeDeleteModal(): void {
    if (this.submittingDelete()) return;
    this.containerToDelete.set(null);
    this.deleteError.set(null);
  }

  protected confirmDeleteContainer(): void {
    const target = this.containerToDelete();
    if (!target || this.submittingDelete()) return;

    this.deleteError.set(null);
    this.submittingDelete.set(true);

    this.api.deleteContainer(target.container_id).subscribe({
      next: () => {
        this.submittingDelete.set(false);
        this.containerToDelete.set(null);
        this.toast.success(`Contenant « ${target.brand_name} » supprimé.`);
        this.loadDashboard();
      },
      error: (err: { message?: string; error?: { message?: string; detail?: string } }) => {
        this.submittingDelete.set(false);
        this.deleteError.set(
          err?.message ??
            err?.error?.detail ??
            err?.error?.message ??
            'Impossible de supprimer ce contenant.',
        );
      },
    });
  }

  protected openActionModal(action: LevelActionKind, container: EmptyDashboardContainer): void {
    this.openMenuId.set(null);
    this.activeAction.set(action);
    this.targetContainer.set(container);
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
    this.targetContainer.set(null);
  }

  protected isReasonRequired(action: LevelActionKind): boolean {
    return action === 'breakage' || action === 'adjustment';
  }

  protected modalTitle(action: LevelActionKind, container: EmptyDashboardContainer): string {
    const name = container.brand_name;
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
    const container = this.targetContainer();
    if (!action || !container || this.submittingAction()) return;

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

    const containerId = container.container_id;
    this.submittingAction.set(true);

    if (action === 'opening') {
      const payload: OpeningPayload = { container: containerId, bottles };
      this.api.createOpening(payload).subscribe({
        next: () => this.handleSuccess("Solde d'ouverture enregistré."),
        error: (err) => this.handleError(err, "Impossible d'enregistrer le solde d'ouverture."),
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
        next: () => this.handleSuccess('Rendu au fournisseur enregistré.'),
        error: (err) => this.handleError(err, "Impossible d'enregistrer le rendu."),
      });
      return;
    }

    if (action === 'breakage') {
      const payload: BreakagePayload = { container: containerId, bottles, reason };
      this.api.createBreakage(payload).subscribe({
        next: () => this.handleSuccess('Casse enregistrée.'),
        error: (err) => this.handleError(err, "Impossible d'enregistrer la casse."),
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
        next: () => this.handleSuccess('Ajustement enregistré.'),
        error: (err) => this.handleError(err, "Impossible d'enregistrer l'ajustement."),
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
        this.targetContainer.set(null);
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
    this.targetContainer.set(null);
    this.toast.success(message);
    this.loadDashboard();
  }

  private handleError(err: unknown, fallback: string): void {
    const e = err as { message?: string; error?: { message?: string } };
    this.submittingAction.set(false);
    this.modalGeneralError.set(e?.message ?? e?.error?.message ?? fallback);
  }
}