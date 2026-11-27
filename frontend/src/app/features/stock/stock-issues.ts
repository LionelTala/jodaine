import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  StockApiService,
  StockIssueKind,
  StockLevelItem,
} from '../../core/stock/stock.api';
import { ToastService } from '../../core/toast/toast';
import { PageHeaderComponent } from '../../shared/page-header';
import { ProductPickerComponent } from './product-picker';
import { pluralizePackLabel } from './stock-parts';

interface IssueKindOption {
  value: StockIssueKind;
  label: string;
}

const ISSUE_KINDS: IssueKindOption[] = [
  { value: 'BREAKAGE', label: 'Casse' },
  { value: 'DAMAGED', label: 'Produit endommagé' },
  { value: 'LOSS', label: 'Perte' },
  { value: 'OTHER_OUT', label: 'Autre sortie justifiée' },
];

@Component({
  selector: 'app-stock-issues',
  imports: [RouterLink, PageHeaderComponent, ProductPickerComponent],
  template: `
    <section class="stock-issues">
      <app-page-header
        title="Sorties de stock"
        subtitle="Casse, produits endommagés, pertes et autres sorties justifiées."
      >
        <a actions routerLink="/stock/produits" class="btn-secondary">Retour</a>
      </app-page-header>

      <div class="info-banner" role="note">
        Les ventes ne se saisissent pas ici : elles seront enregistrées par le module de vente.
      </div>

      <form class="form-card" (submit)="submitIssue($event)" novalidate>
        <div class="field">
          <label class="label" for="issue-product">Produit*</label>
          <app-product-picker
            inputId="issue-product"
            [selected]="selectedProduct()"
            [disabled]="submitting()"
            (selectedChange)="onProductChange($event)"
          />
          @if (selectedProduct(); as cur) {
            <p class="hint-text">Stock disponible : {{ cur.stock.label || '—' }}</p>
          }
          @if (productError()) {
            <p class="field-error" role="alert">{{ productError() }}</p>
          }
        </div>

        <div class="field">
          <label class="label" for="issue-kind">Motif*</label>
          <select
            id="issue-kind"
            class="input"
            [disabled]="submitting()"
            [value]="kindInput()"
            (change)="onKindChange($event)"
          >
            @for (opt of kinds; track opt.value) {
              <option [value]="opt.value">{{ opt.label }}</option>
            }
          </select>
          @if (kindError()) {
            <p class="field-error" role="alert">{{ kindError() }}</p>
          }
        </div>

        <div class="two-cols">
          <div class="field">
            <label class="label" for="issue-packs">{{ packColumnLabel() }}</label>
            <input
              id="issue-packs"
              type="text"
              inputmode="numeric"
              class="input"
              [disabled]="submitting()"
              [value]="packsInput()"
              (input)="onPacksInput($event)"
            />
            @if (packsError()) {
              <p class="field-error" role="alert">{{ packsError() }}</p>
            }
          </div>

          <div class="field">
            <label class="label" for="issue-bottles">Bouteilles</label>
            <input
              id="issue-bottles"
              type="text"
              inputmode="numeric"
              class="input"
              [disabled]="submitting()"
              [value]="bottlesInput()"
              (input)="onBottlesInput($event)"
            />
            @if (bottlesError()) {
              <p class="field-error" role="alert">{{ bottlesError() }}</p>
            }
          </div>
        </div>

        @if (quantityError()) {
          <p class="field-error" role="alert">{{ quantityError() }}</p>
        }

        <div class="field">
          <label class="label" for="issue-reason">Justification*</label>
          <textarea
            id="issue-reason"
            rows="3"
            class="textarea"
            placeholder="Précisez la justification de cette sortie..."
            [disabled]="submitting()"
            [value]="reasonInput()"
            (input)="onReasonInput($event)"
          ></textarea>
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
    </section>
  `,
  styles: [`
    .stock-issues {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .info-banner {
      padding: 0.85rem 1rem;
      border-radius: 10px;
      border: 1px solid #bfdbfe;
      background: #eff6ff;
      color: #1e3a8a;
      font-size: 0.88rem;
      font-weight: 500;
    }

    .form-card {
      background: var(--jd-card, #ffffff);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 14px;
      padding: 1.25rem 1.4rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .two-cols {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.9rem;
    }

    @media (max-width: 640px) {
      .two-cols {
        grid-template-columns: 1fr;
      }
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

    .hint-text {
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
  `],
})
export class StockIssuesComponent {
  private readonly stockApi = inject(StockApiService);
  private readonly toast = inject(ToastService);

  protected readonly kinds = ISSUE_KINDS;

  protected readonly selectedProduct = signal<StockLevelItem | null>(null);
  protected readonly kindInput = signal<StockIssueKind>('BREAKAGE');
  protected readonly packsInput = signal<string>('0');
  protected readonly bottlesInput = signal<string>('0');
  protected readonly reasonInput = signal<string>('');

  protected readonly productError = signal<string | null>(null);
  protected readonly kindError = signal<string | null>(null);
  protected readonly packsError = signal<string | null>(null);
  protected readonly bottlesError = signal<string | null>(null);
  protected readonly quantityError = signal<string | null>(null);
  protected readonly reasonError = signal<string | null>(null);
  protected readonly generalError = signal<string | null>(null);
  protected readonly submitting = signal<boolean>(false);

  protected readonly packColumnLabel = computed<string>(() => {
    const label = (this.selectedProduct()?.product?.pack_label ?? '').trim().toLowerCase();
    if (label === 'carton' || label === 'cartons') {
      return 'Cartons';
    }
    if (label && label !== 'casier' && label !== 'casiers') {
      const p = pluralizePackLabel(label, 2);
      return p.charAt(0).toUpperCase() + p.slice(1);
    }
    return 'Casiers';
  });

  onProductChange(item: StockLevelItem | null): void {
    this.selectedProduct.set(item);
    this.productError.set(null);
    this.generalError.set(null);
  }

  protected onKindChange(event: Event): void {
    this.kindInput.set((event.target as HTMLSelectElement).value as StockIssueKind);
    this.kindError.set(null);
    this.generalError.set(null);
  }

  protected onPacksInput(event: Event): void {
    this.packsInput.set((event.target as HTMLInputElement).value);
    this.packsError.set(null);
    this.quantityError.set(null);
    this.generalError.set(null);
  }

  protected onBottlesInput(event: Event): void {
    this.bottlesInput.set((event.target as HTMLInputElement).value);
    this.bottlesError.set(null);
    this.quantityError.set(null);
    this.generalError.set(null);
  }

  protected onReasonInput(event: Event): void {
    this.reasonInput.set((event.target as HTMLTextAreaElement).value);
    this.reasonError.set(null);
    this.generalError.set(null);
  }

  protected submitIssue(event: Event): void {
    event.preventDefault();
    if (this.submitting()) return;

    this.productError.set(null);
    this.kindError.set(null);
    this.packsError.set(null);
    this.bottlesError.set(null);
    this.quantityError.set(null);
    this.reasonError.set(null);
    this.generalError.set(null);

    let hasError = false;
    const prod = this.selectedProduct();
    if (!prod) {
      this.productError.set('Veuillez sélectionner un produit.');
      hasError = true;
    }

    const rawPacks = this.packsInput().trim() === '' ? '0' : this.packsInput().trim();
    let packsVal = 0;
    if (!/^\d+$/.test(rawPacks)) {
      this.packsError.set('Entrez un entier supérieur ou égal à 0.');
      hasError = true;
    } else {
      packsVal = Number(rawPacks);
    }

    const rawBottles = this.bottlesInput().trim() === '' ? '0' : this.bottlesInput().trim();
    let bottlesVal = 0;
    if (!/^\d+$/.test(rawBottles)) {
      this.bottlesError.set('Entrez un entier supérieur ou égal à 0.');
      hasError = true;
    } else {
      bottlesVal = Number(rawBottles);
    }

    const unitsPerPack = Number(prod?.product?.units_per_pack ?? 0);
    if (unitsPerPack > 0 && bottlesVal >= unitsPerPack) {
      this.bottlesError.set(
        `Le nombre de bouteilles doit être strictement inférieur à ${unitsPerPack}.`,
      );
      hasError = true;
    }

    if (!this.packsError() && !this.bottlesError() && packsVal === 0 && bottlesVal === 0) {
      this.quantityError.set('Indiquez au moins un conditionnement ou une bouteille.');
      hasError = true;
    }

    const reason = this.reasonInput().trim();
    if (!reason) {
      this.reasonError.set('La justification est obligatoire.');
      hasError = true;
    }

    if (hasError || !prod) return;

    this.submitting.set(true);
    this.stockApi
      .createIssue({
        product: prod.product.id,
        kind: this.kindInput(),
        packs: packsVal,
        bottles: bottlesVal,
        reason,
      })
      .subscribe({
        next: (created) => {
          this.submitting.set(false);
          const qtyLabel = created?.quantity?.label || `${packsVal} casiers`;
          this.toast.success(`Sortie enregistrée : −${qtyLabel}`);
          this.selectedProduct.set(null);
          this.packsInput.set('0');
          this.bottlesInput.set('0');
          this.reasonInput.set('');
        },
        error: (err: {
          message?: string;
          errors?: Record<string, string[] | string> | null;
          error?: {
            message?: string;
            errors?: Record<string, string[] | string> | null;
            product?: string[] | string;
            kind?: string[] | string;
            packs?: string[] | string;
            bottles?: string[] | string;
            reason?: string[] | string;
          };
        }) => {
          this.submitting.set(false);
          const fieldErrors = err?.errors ?? err?.error?.errors ?? {};
          const pErr = fieldErrors['product'] ?? err?.error?.product;
          const kErr = fieldErrors['kind'] ?? err?.error?.kind;
          const pkErr = fieldErrors['packs'] ?? err?.error?.packs;
          const bErr = fieldErrors['bottles'] ?? err?.error?.bottles;
          const rErr = fieldErrors['reason'] ?? err?.error?.reason;

          if (pErr) this.productError.set(Array.isArray(pErr) ? String(pErr[0]) : String(pErr));
          if (kErr) this.kindError.set(Array.isArray(kErr) ? String(kErr[0]) : String(kErr));
          if (pkErr) this.packsError.set(Array.isArray(pkErr) ? String(pkErr[0]) : String(pkErr));
          if (bErr) this.bottlesError.set(Array.isArray(bErr) ? String(bErr[0]) : String(bErr));
          if (rErr) this.reasonError.set(Array.isArray(rErr) ? String(rErr[0]) : String(rErr));

          if (!pErr && !kErr && !pkErr && !bErr && !rErr) {
            this.generalError.set(
              err?.message ?? err?.error?.message ?? "Impossible d'enregistrer la sortie de stock.",
            );
          }
        },
      });
  }
}
