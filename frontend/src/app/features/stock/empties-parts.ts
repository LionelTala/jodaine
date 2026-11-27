import { Component, input, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

import { EmptyMovementKind } from '../../core/stock/empties.api';
import { PageHeaderComponent } from '../../shared/page-header';

export interface EmptiesTabItem {
  label: string;
  route: string;
  exact: boolean;
}

export const EMPTIES_TABS: EmptiesTabItem[] = [
  { label: 'Soldes', route: '/stock/emballages', exact: true },
  { label: 'Mouvements', route: '/stock/emballages/mouvements', exact: false },
  { label: 'Comptages', route: '/stock/emballages/comptages', exact: false },
  { label: 'Types de contenant', route: '/stock/emballages/types', exact: false },
];

export function formatEmptiesDateFr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(d);
}

export function formatSignedBottles(delta: number): string {
  const n = Number(delta ?? 0);
  const abs = Math.abs(n);
  const sign = n > 0 ? '+ ' : n < 0 ? '− ' : '';
  return `${sign}${abs} bouteilles vides`;
}

export function movementBadgeClass(kind: EmptyMovementKind | string): string {
  switch (kind) {
    case 'OPENING':
      return 'badge-blue';
    case 'RETURN_FROM_CLIENT':
    case 'ADJUSTMENT_IN':
      return 'badge-green';
    case 'RETURNED_TO_SUPPLIER':
    case 'ADJUSTMENT_OUT':
      return 'badge-slate-blue';
    case 'BREAKAGE':
      return 'badge-red';
    case 'CORRECTION':
    default:
      return 'badge-gray';
  }
}

export function movementKindLabelDefault(kind: EmptyMovementKind | string): string {
  switch (kind) {
    case 'OPENING':
      return 'Solde d’ouverture';
    case 'RETURN_FROM_CLIENT':
      return 'Retour client';
    case 'RETURNED_TO_SUPPLIER':
      return 'Rendu au fournisseur';
    case 'BREAKAGE':
      return 'Casse';
    case 'ADJUSTMENT_IN':
      return 'Ajustement (+)';
    case 'ADJUSTMENT_OUT':
      return 'Ajustement (−)';
    case 'CORRECTION':
      return 'Correction';
    default:
      return String(kind);
  }
}

@Component({
  selector: 'app-empties-shell-header',
  imports: [RouterLink, RouterLinkActive, PageHeaderComponent],
  template: `
    <div class="empties-header-wrap">
      <app-page-header
        title="Emballages vides"
        subtitle="Bouteilles vides à rapporter par les clients : soldes, mouvements et écarts."
      >
        <div actions class="empties-header-actions">
          <ng-content select="[actions]" />
        </div>
      </app-page-header>

      <nav class="empties-tabs" aria-label="Sections des emballages vides">
        @for (tab of tabs; track tab.route) {
          <a
            class="empties-tab"
            [routerLink]="tab.route"
            routerLinkActive="is-active"
            [routerLinkActiveOptions]="{ exact: tab.exact }"
          >
            {{ tab.label }}
          </a>
        }
      </nav>

      <div class="principles-box">
        <button
          type="button"
          class="principles-toggle"
          [attr.aria-expanded]="expanded()"
          (click)="expanded.set(!expanded())"
        >
          <span>Principes de gestion des emballages vides</span>
          <span class="principles-toggle-label">
            {{ expanded() ? 'Masquer' : 'Afficher' }}
          </span>
        </button>

        @if (expanded()) {
          <ul class="principles-list">
            <li>
              Les emballages vides (bouteilles vides) forment un registre séparé du stock de boissons.
            </li>
            <li>Aucune consigne financière n’est gérée sur ce registre.</li>
            <li>
              Un retour de bouteilles vides est exigé pour les produits en casier (un casier de 12 = 12 vides, un demi-casier = 6, une bouteille = 1) et n’est pas exigé pour les cartons plastiques.
            </li>
            <li>
              Les retours des clients sont enregistrés automatiquement par le module de vente (aucune saisie manuelle de retour client).
            </li>
            <li>Les casiers eux-mêmes ne sont pas suivis.</li>
          </ul>
        }
      </div>
    </div>
  `,
  styles: [`
    .empties-header-wrap {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .empties-header-actions {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .empties-tabs {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      border-bottom: 1px solid var(--jd-border, #e3e8f0);
      overflow-x: auto;
      padding-bottom: 0.1rem;
    }

    .empties-tab {
      padding: 0.6rem 0.95rem;
      font-size: 0.88rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
      text-decoration: none;
      border-bottom: 2px solid transparent;
      white-space: nowrap;
      transition: color 0.15s ease, border-color 0.15s ease;
    }

    .empties-tab:hover {
      color: var(--jd-navy, #0a2a66);
    }

    .empties-tab.is-active {
      color: var(--jd-navy, #0a2a66);
      border-bottom-color: var(--jd-orange, #f7941d);
    }

    .principles-box {
      background: var(--jd-bg, #f4f7fc);
      border: 1px solid var(--jd-border, #e3e8f0);
      border-radius: 12px;
      padding: 0.75rem 1rem;
    }

    .principles-toggle {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      background: transparent;
      border: none;
      padding: 0;
      font-family: inherit;
      font-size: 0.86rem;
      font-weight: 700;
      color: var(--jd-navy, #0a2a66);
      cursor: pointer;
      text-align: left;
    }

    .principles-toggle-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--jd-muted, #5b6b82);
    }

    .principles-list {
      margin: 0.65rem 0 0 1.15rem;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      font-size: 0.84rem;
      color: var(--jd-text, #1f2a44);
      line-height: 1.45;
    }
  `],
})
export class EmptiesShellHeaderComponent {
  readonly initialExpanded = input<boolean>(false);
  readonly expanded = signal<boolean>(this.initialExpanded());
  protected readonly tabs = EMPTIES_TABS;
}
