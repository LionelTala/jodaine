import { Component, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import {
  StockApiService,
  StockLevelItem,
  StockMovementItem,
} from '../../core/stock/stock.api';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';
import { ProductPickerComponent } from './product-picker';
import { formatBottlesCount, pluralizePackLabel } from './stock-parts';

@Component({
  selector: 'app-stock-receipts',
  imports: [RouterLink, PageHeaderComponent, ProductPickerComponent],
  template: `
    <section class="stock-receipts">
      <app-page-header
        title="Entrées de stock"
        subtitle="Enregistrez les réceptions en conditionnements complets."
      >
        <a actions routerLink="/stock/produits" class="btn-secondary">Retour</a>
      </app-page-header>

      <form class="form-card" (submit)="submitReceipt($event)" novalidate>
        <div class="field">
          <label class="label" for="receipt-product">Produit*</label>
          <app-product-picker
            #picker
            inputId="receipt-product"
            [selected]="selectedProduct()"
            [disabled]="submitting()"
            (selectedChange)="onProductChange($event)"
          />
          @if (productError()) {
            <p class="field-error" role="alert">{{ productError() }}</p>
          }
        </div>

        <div class="field">
          <label class="label" for="receipt-packs">{{ packsFieldLabel() }}</label>
          <input
            id="receipt-packs"
            type="text"
            inputmode="numeric"
            class="input"
            [disabled]="submitting()"
            [value]="packsInput()"
            (input)="onPacksInput($event)"
          />
          <p class="hint-text">Seuls les conditionnements complets sont acceptés.</p>
          @if (equivalentBottlesText(); as eq) {
            <p class="hint-text">= {{ eq }}</p>
          }
          @if (packsError()) {
            <p class="field-error" role="alert">{{ packsError() }}</p>
          }
        </div>

        <div class="field">
          <label class="label" for="receipt-reason">Référence (bon de livraison, facultatif)</label>
          <input
            id="receipt-reason"
            type="text"
            class="input"
            placeholder="Ex. : BL-2026-045"
            [disabled]="submitting()"
            [value]="reasonInput()"
            (input)="onReasonInput($event)"
          />
          @if (reasonError()) {
            <p class="field-error" role="alert">{{ reasonError() }}</p>
          }
        </div>

        @if (generalError()) {
          <div class="alert-error" role="alert">{{ generalError() }}</div>
        }

        <div class="form-actions">
          <button type="submit" class="btn-primary" [disabled]="submitting()">
            {{ submitting() ? 'Enregistrement...' : 'Enregistrer' }}
          </button>
        </div>
      </form>

      @if (canViewHistory()) {
        <div class="history-card">
          <h2 class="section-title">Dernières entrées</h2>

          @if (loadingHistory()) {
            <p class="muted-text">Chargement des dernières entrées...</p>
          } @else if (recentReceipts().length === 0) {
            <p class="empty-text">Aucune entrée enregistrée récemment.</p>
          } @else {
            <div class="table-wrap desktop-only">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Produit</th>
                    <th>Quantité</th>
                    <th>Référence / Motif</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of recentReceipts(); track row.id) {
                    <tr>
                      <td>{{ formatDate(row.created_at) }}</td>
                      <td>
                        <div class="prod-name">{{ row.product.name }}</div>
                        <div class="prod-meta">{{ row.product.reference }}</div>
                      </td>
                      <td class="qty-pos">+{{ row.quantity.label || '—' }}</td>
                      <td>{{ row.reason || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <div class="cards-list mobile-only">
              @for (row of recentReceipts(); track row.id) {
                <article class="mobile-card">
                  <div class="mobile-card-top">
                    <div>
                      <div class="prod-name">{{ row.product.name }}</div>
                      <div class="prod-meta">{{ row.product.reference }}</div>
                    </div>
                    <span class="qty-pos">+{{ row.quantity.label || '—' }}</span>
                  </div>
                  <div class="mobile-card-meta">
                    <span>{{ formatDate(row.created_at) }}</span>
                    <span>{{ row.reason || '—' }}</span>
                  </div>
                </article>
              }
            </div>
          }
        </div>
      }
    </section>
  `,
  styles: [`
    .stock-receipts {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .form-card,
    .history-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.25rem 1.4rem;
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

    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .label {
      font-size: 0.85rem;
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
    }

    .hint-text,
    .muted-text,
    .empty-text {
      margin: 0;
      font-size: 0.82rem;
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

    .form-actions {
      display: flex;
      justify-content: flex-end;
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

    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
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
      padding: 0.7rem 0.6rem;
      text-align: left;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.86rem;
    }

    .data-table th {
      font-size: 0.76rem;
      font-weight: 700;
      text-transform: uppercase;
      color: var(--jd-muted, #5b6b82);
    }

    .prod-name {
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
    }

    .prod-meta {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }

    .qty-pos {
      font-weight: 700;
      color: var(--jd-success, #166534);
    }

    .cards-list {
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
    }

    .mobile-card {
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 10px;
      padding: 0.8rem;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    .mobile-card-top,
    .mobile-card-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.82rem;
      color: var(--jd-muted, #5b6b82);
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
export class StockReceiptsComponent implements OnInit {
  private readonly stockApi = inject(StockApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly picker = viewChild<ProductPickerComponent>('picker');

  protected readonly canViewHistory = computed(() => this.auth.hasPermission('stock.history'));

  protected readonly selectedProduct = signal<StockLevelItem | null>(null);
  protected readonly packsInput = signal<string>('');
  protected readonly reasonInput = signal<string>('');

  protected readonly productError = signal<string | null>(null);
  protected readonly packsError = signal<string | null>(null);
  protected readonly reasonError = signal<string | null>(null);
  protected readonly generalError = signal<string | null>(null);
  protected readonly submitting = signal<boolean>(false);

  protected readonly recentReceipts = signal<StockMovementItem[]>([]);
  protected readonly loadingHistory = signal<boolean>(false);

  protected readonly packsFieldLabel = computed<string>(() => {
    const label = (this.selectedProduct()?.product?.pack_label ?? '').trim().toLowerCase();
    if (label === 'carton' || label === 'cartons') {
      return 'Nombre de cartons reçus*';
    }
    if (label && label !== 'casier' && label !== 'casiers') {
      return `Nombre de ${pluralizePackLabel(label, 2).toLowerCase()} reçus*`;
    }
    return 'Nombre de casiers reçus*';
  });

  protected readonly equivalentBottlesText = computed<string | null>(() => {
    const raw = this.packsInput().trim();
    if (!raw || !/^\d+$/.test(raw)) return null;
    const packs = Number(raw);
    if (!Number.isSafeInteger(packs) || packs < 1) return null;
    const units = Number(this.selectedProduct()?.product?.units_per_pack ?? 0);
    if (!units || units <= 0) return null;
    return formatBottlesCount(packs * units);
  });

  ngOnInit(): void {
    if (this.canViewHistory()) {
      this.loadRecentReceipts();
    }
  }

  protected loadRecentReceipts(): void {
    this.loadingHistory.set(true);
    this.stockApi.listMovements({ kind: 'RECEIPT', page: 1, page_size: 10 }).subscribe({
      next: (res) => {
        this.recentReceipts.set((res?.results ?? []).slice(0, 10));
        this.loadingHistory.set(false);
      },
      error: () => {
        this.loadingHistory.set(false);
      },
    });
  }

  onProductChange(item: StockLevelItem | null): void {
    this.selectedProduct.set(item);
    this.productError.set(null);
    this.generalError.set(null);
  }

  protected onPacksInput(event: Event): void {
    this.packsInput.set((event.target as HTMLInputElement).value);
    this.packsError.set(null);
    this.generalError.set(null);
  }

  protected onReasonInput(event: Event): void {
    this.reasonInput.set((event.target as HTMLInputElement).value);
    this.reasonError.set(null);
    this.generalError.set(null);
  }

  protected submitReceipt(event: Event): void {
    event.preventDefault();
    if (this.submitting()) return;

    this.productError.set(null);
    this.packsError.set(null);
    this.reasonError.set(null);
    this.generalError.set(null);

    const prod = this.selectedProduct();
    if (!prod) {
      this.productError.set('Veuillez sélectionner un produit.');
    }

    const rawPacks = this.packsInput().trim();
    let packsValue: number | null = null;
    if (!rawPacks || !/^\d+$/.test(rawPacks)) {
      this.packsError.set('Veuillez saisir un entier supérieur ou égal à 1.');
    } else {
      const n = Number(rawPacks);
      if (!Number.isSafeInteger(n) || n < 1) {
        this.packsError.set('Veuillez saisir un entier supérieur ou égal à 1.');
      } else {
        packsValue = n;
      }
    }

    if (!prod || packsValue === null) return;

    this.submitting.set(true);
    const reason = this.reasonInput().trim();
    const payload = reason
      ? { product: prod.product.id, packs: packsValue, reason }
      : { product: prod.product.id, packs: packsValue };

    this.stockApi.createReceipt(payload).subscribe({
      next: (created) => {
        this.submitting.set(false);
        const qtyLabel = created?.quantity?.label || `${packsValue} conditionnements`;
        this.toast.success(`Entrée enregistrée : +${qtyLabel}`);

        this.selectedProduct.set(null);
        this.packsInput.set('');
        this.reasonInput.set('');

        queueMicrotask(() => {
          this.picker()?.focusInput();
        });

        if (this.canViewHistory()) {
          this.loadRecentReceipts();
        }
      },
      error: (err: {
        message?: string;
        errors?: Record<string, string[] | string> | null;
        error?: {
          message?: string;
          errors?: Record<string, string[] | string> | null;
          product?: string[] | string;
          packs?: string[] | string;
          reason?: string[] | string;
        };
      }) => {
        this.submitting.set(false);
        const fieldErrors = err?.errors ?? err?.error?.errors ?? {};
        const pErr = fieldErrors['product'] ?? err?.error?.product;
        const kErr = fieldErrors['packs'] ?? err?.error?.packs;
        const rErr = fieldErrors['reason'] ?? err?.error?.reason;

        if (pErr) {
          this.productError.set(Array.isArray(pErr) ? String(pErr[0]) : String(pErr));
        }
        if (kErr) {
          this.packsError.set(Array.isArray(kErr) ? String(kErr[0]) : String(kErr));
        }
        if (rErr) {
          this.reasonError.set(Array.isArray(rErr) ? String(rErr[0]) : String(rErr));
        }
        if (!pErr && !kErr && !rErr) {
          this.generalError.set(
            err?.message ?? err?.error?.message ?? "Impossible d'enregistrer l'entrée de stock.",
          );
        }
      },
    });
  }

  protected formatDate(iso: string | null | undefined): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(d);
  }
}
