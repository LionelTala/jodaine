import { Component, computed, input } from '@angular/core';

import { StockLevelItem, StockState } from '../../core/stock/stock.api';

export function pluralizePackLabel(label: string | null | undefined, count: number): string {
  const raw = (label ?? '').trim();
  const base = raw || 'casier';
  const lower = base.toLowerCase();
  if (Math.abs(count) <= 1) {
    return base;
  }
  if (lower.endsWith('s') || lower.endsWith('x') || lower.endsWith('z')) {
    return base;
  }
  return `${base}s`;
}

export function formatBottlesCount(total: number): string {
  const n = Math.trunc(total);
  const formatted = n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formatted} ${Math.abs(n) <= 1 ? 'bouteille' : 'bouteilles'}`;
}

export function formatThresholdDisplay(
  thresholdPacks: number | null | undefined,
  packLabel: string | null | undefined,
): string {
  if (thresholdPacks === null || thresholdPacks === undefined) {
    return '—';
  }
  const val = Math.trunc(thresholdPacks);
  const unit = pluralizePackLabel(packLabel, val).toLowerCase();
  return `${val} ${unit}`;
}

export function defaultStateLabel(state: StockState): string {
  switch (state) {
    case 'NORMAL':
      return 'Normal';
    case 'LOW':
      return 'Faible';
    case 'CRITICAL':
      return 'Critique';
    case 'RUPTURE':
      return 'Rupture';
    case 'NOT_CONFIGURED':
      return 'Non configuré';
  }
}

@Component({
  selector: 'app-stock-state-badge',
  template: `
    <span class="state-badge" [class]="'state-' + normalizedState()">
      {{ displayLabel() }}
    </span>
  `,
  styles: [`
    .state-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
      line-height: 1.2;
      white-space: nowrap;
    }

    .state-NORMAL {
      background: #e6f6ec;
      color: var(--jd-success, #166534);
    }

    .state-LOW {
      background: #FFF4D6;
      color: #8A5A00;
    }

    .state-CRITICAL {
      background: #FDE8E8;
      color: var(--jd-danger, #b91c1c);
    }

    .state-RUPTURE {
      background: #7F1D1D;
      color: #ffffff;
    }

    .state-NOT_CONFIGURED {
      background: #EEF2F7;
      color: var(--jd-muted, #5b6b82);
    }
  `],
})
export class StockStateBadgeComponent {
  readonly state = input.required<StockState>();
  readonly label = input<string | null | undefined>(null);

  protected readonly normalizedState = computed<StockState>(() => {
    const s = this.state();
    if (
      s === 'NORMAL' ||
      s === 'LOW' ||
      s === 'CRITICAL' ||
      s === 'RUPTURE' ||
      s === 'NOT_CONFIGURED'
    ) {
      return s;
    }
    return 'NOT_CONFIGURED';
  });

  protected readonly displayLabel = computed<string>(() => {
    const custom = this.label()?.trim();
    return custom || defaultStateLabel(this.normalizedState());
  });
}

@Component({
  selector: 'app-stock-quantity-display',
  template: `
    <div class="qty-wrap">
      <span class="qty-main">{{ stockLabel() }}</span>
      @if (totalBottlesText(); as bottles) {
        <span class="qty-sub">= {{ bottles }}</span>
      }
    </div>
  `,
  styles: [`
    .qty-wrap {
      display: flex;
      flex-direction: column;
      gap: 0.12rem;
    }

    .qty-main {
      font-weight: 700;
      color: var(--jd-text, #1f2a44);
      font-size: 0.9rem;
    }

    .qty-sub {
      font-size: 0.78rem;
      color: var(--jd-muted, #5b6b82);
    }
  `],
})
export class StockQuantityDisplayComponent {
  readonly item = input.required<StockLevelItem>();

  protected readonly stockLabel = computed<string>(() => {
    const label = this.item().stock?.label?.trim();
    return label || '—';
  });

  protected readonly totalBottlesText = computed<string | null>(() => {
    const total = this.item().stock?.total_bottles;
    if (total === null || total === undefined || Number.isNaN(Number(total))) {
      return null;
    }
    return formatBottlesCount(Number(total));
  });
}
