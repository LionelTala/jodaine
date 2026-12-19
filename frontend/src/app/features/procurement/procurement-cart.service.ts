import { Injectable, computed, signal } from '@angular/core';

import { PackagingType, ProcurementBrand, ProcurementSuggestion } from './procurement.model';

export interface ProcurementCartLine {
  productId: number;
  reference: string;
  name: string;
  brand: ProcurementBrand | null;
  packagingType: PackagingType;
  packagingTypeLabel: string;
  unitsPerPack: number;
  quantityPacks: number;
  unitPurchasePricePack: number;
}

@Injectable({ providedIn: 'root' })
export class ProcurementCartService {
  private readonly _lines = signal<ProcurementCartLine[]>([]);
  private readonly _isDrawerOpen = signal<boolean>(false);

  readonly lines = this._lines.asReadonly();
  readonly isDrawerOpen = this._isDrawerOpen.asReadonly();

  readonly distinctCount = computed(() => this._lines().length);

  readonly totalPacks = computed(() =>
    this._lines().reduce((sum, line) => sum + line.quantityPacks, 0),
  );

  readonly totalAmountFcfa = computed(() =>
    this._lines().reduce(
      (sum, line) => sum + Math.round(line.quantityPacks * line.unitPurchasePricePack),
      0,
    ),
  );

  openDrawer(): void {
    this._isDrawerOpen.set(true);
  }

  closeDrawer(): void {
    this._isDrawerOpen.set(false);
  }

  toggleDrawer(): void {
    this._isDrawerOpen.update((v) => !v);
  }

  hasProduct(productId: number): boolean {
    return this._lines().some((line) => line.productId === productId);
  }

  getLineQuantity(productId: number): number | undefined {
    return this._lines().find((line) => line.productId === productId)?.quantityPacks;
  }

  upsertFromSuggestion(
    suggestion: ProcurementSuggestion,
    rawQuantityPacks: number,
  ): { action: 'added' | 'updated'; quantityPacks: number } | null {
    const qty = normalizePositiveIntegerPacks(rawQuantityPacks);
    if (!qty) {
      return null;
    }

    const price = Math.max(0, Math.round(suggestion.catalogue_purchase_price_pack ?? 0));
    const product = suggestion.product;
    let action: 'added' | 'updated' = 'added';

    this._lines.update((current) => {
      const idx = current.findIndex((l) => l.productId === product.id);
      if (idx >= 0) {
        action = 'updated';
        const updated = [...current];
        updated[idx] = {
          ...updated[idx],
          quantityPacks: qty,
          unitPurchasePricePack: price,
        };
        return updated;
      }

      return [
        ...current,
        {
          productId: product.id,
          reference: product.reference,
          name: product.name,
          brand: product.brand,
          packagingType: product.packaging_type,
          packagingTypeLabel: product.packaging_type_label,
          unitsPerPack: product.units_per_pack,
          quantityPacks: qty,
          unitPurchasePricePack: price,
        },
      ];
    });

    return { action, quantityPacks: qty };
  }

  updateLineQuantity(productId: number, rawQuantityPacks: number): boolean {
    const qty = normalizePositiveIntegerPacks(rawQuantityPacks);
    if (!qty) {
      return false;
    }

    this._lines.update((current) =>
      current.map((line) =>
        line.productId === productId ? { ...line, quantityPacks: qty } : line,
      ),
    );
    return true;
  }

  removeLine(productId: number): void {
    this._lines.update((current) => current.filter((line) => line.productId !== productId));
  }

  clear(): void {
    this._lines.set([]);
  }

  upsertFromProduct(
    product: {
      id: number;
      reference: string;
      name: string;
      brand?: { id: number; name: string } | null;
      packaging_type: 'CRATE' | 'CARTON';
      packaging_type_label?: string;
      units_per_pack: number;
      purchase_price_pack?: number | string | null;
    },
    rawQuantityPacks: number,
  ): { action: 'added' | 'updated'; quantityPacks: number } | null {
    const qty = normalizePositiveIntegerPacks(rawQuantityPacks);
    if (!qty) return null;

    const price = Math.max(0, Math.round(Number(product.purchase_price_pack ?? 0) || 0));
    let action: 'added' | 'updated' = 'added';

    this._lines.update((current) => {
      const idx = current.findIndex((l) => l.productId === product.id);
      if (idx >= 0) {
        action = 'updated';
        const updated = [...current];
        updated[idx] = {
          ...updated[idx],
          quantityPacks: qty,
          unitPurchasePricePack: price,
        };
        return updated;
      }
      return [
        ...current,
        {
          productId: product.id,
          reference: product.reference,
          name: product.name,
          brand: product.brand ?? null,
          packagingType: product.packaging_type,
          packagingTypeLabel:
            product.packaging_type_label ||
            (product.packaging_type === 'CRATE' ? 'Casier' : 'Carton'),
          unitsPerPack: product.units_per_pack,
          quantityPacks: qty,
          unitPurchasePricePack: price,
        },
      ];
    });

    return { action, quantityPacks: qty };
  }
}

export function normalizePositiveIntegerPacks(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 1) {
      return null;
    }
    return value;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
  }

  return null;
}

