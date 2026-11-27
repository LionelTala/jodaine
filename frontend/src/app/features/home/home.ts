import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService, formatUserRoleLabel } from '../../core/auth/auth.service';
import { NavigationService } from '../../core/navigation/navigation.service';
import { PageHeaderComponent } from '../../shared/page-header';
import { DashboardSummaryComponent } from '../dashboard/dashboard-summary';

interface QuickAccessCard {
  id: string;
  label: string;
  description: string;
  route: string;
  icon: string | string[];
}

const ICON_LOCK = [
  'M19 11H5C3.89543 11 3 11.8954 3 13V20C3 21.1046 3.89543 22 5 22H19C20.1046 22 21 21.1046 21 20V13C21 11.8954 20.1046 11 19 11Z',
  'M7 11V7C7 4.23858 9.23858 2 12 2C14.7614 2 17 4.23858 17 7V11',
];

@Component({
  selector: 'app-home',
  imports: [RouterLink, PageHeaderComponent, DashboardSummaryComponent],
  template: `
    <app-page-header
      [title]="greetingTitle()"
      subtitle="Bienvenue dans votre espace de gestion JODAINE AFRICA."
    />

    <app-dashboard-summary />

    <section class="intro-card" aria-labelledby="intro-card-title">
      <h2 id="intro-card-title" class="intro-card__title">Votre espace de gestion</h2>
      <div class="intro-card__accent" aria-hidden="true"></div>
      <p class="intro-card__body">
        JODAINE AFRICA centralise la gestion de votre dépôt de boissons. Les rubriques disponibles
        sont accessibles depuis le menu ; de nouveaux modules s'y ajouteront au fur et à mesure de
        leur mise en service.
      </p>
      @if (roleLine(); as roleText) {
        <p class="intro-card__role">{{ roleText }}</p>
      }
    </section>

    <section class="quick-access" aria-labelledby="quick-access-title">
      <h2 id="quick-access-title" class="quick-access__title">Accès rapides</h2>

      <div class="quick-grid">
        @for (card of quickCards(); track card.id) {
          <a [routerLink]="card.route" class="quick-card">
            <span class="quick-card__icon-wrap" aria-hidden="true">
              <svg
                class="quick-card__icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                @for (d of iconPaths(card.icon); track d) {
                  <path [attr.d]="d" />
                }
              </svg>
            </span>

            <span class="quick-card__content">
              <span class="quick-card__label">{{ card.label }}</span>
              @if (card.description) {
                <span class="quick-card__desc">{{ card.description }}</span>
              }
            </span>

            <svg
              class="quick-card__arrow"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M9 6L15 12L9 18" />
            </svg>
          </a>
        }
      </div>
    </section>
  `,
  styles: [`
    .intro-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.5rem 1.75rem;
      box-shadow: 0 8px 24px -12px rgba(10, 42, 102, 0.1);
      margin-bottom: 24px;
    }

    .intro-card__title {
      margin: 0;
      color: var(--jd-navy);
      font-size: 1.15rem;
      font-weight: 700;
    }

    .intro-card__accent {
      width: 44px;
      height: 3px;
      border-radius: 999px;
      background: var(--jd-orange);
      margin: 0.55rem 0 0.9rem;
    }

    .intro-card__body {
      margin: 0;
      color: var(--jd-text);
      font-size: 0.95rem;
      line-height: 1.6;
    }

    .intro-card__role {
      margin: 0.85rem 0 0;
      color: var(--jd-muted);
      font-size: 0.875rem;
      font-weight: 600;
    }

    .quick-access__title {
      margin: 0 0 0.9rem;
      color: var(--jd-navy);
      font-size: 1.1rem;
      font-weight: 700;
    }

    .quick-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 1rem;
    }

    .quick-card {
      display: flex;
      align-items: flex-start;
      gap: 0.9rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1.15rem 1.2rem;
      text-decoration: none;
      color: var(--jd-text);
      box-shadow: 0 6px 20px -12px rgba(10, 42, 102, 0.1);
      transition: transform 150ms ease, border-color 150ms ease, box-shadow 150ms ease;
    }

    .quick-card:hover {
      transform: translateY(-2px);
      border-color: var(--jd-blue-light);
      box-shadow: 0 12px 26px -12px rgba(10, 42, 102, 0.18);
    }

    .quick-card:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 2px;
      border-color: var(--jd-blue);
    }

    .quick-card__icon-wrap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 42px;
      height: 42px;
      border-radius: 10px;
      background: rgba(47, 128, 237, 0.12);
      color: var(--jd-blue);
      flex-shrink: 0;
    }

    .quick-card__icon {
      width: 24px;
      height: 24px;
    }

    .quick-card__content {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 0;
      flex: 1;
    }

    .quick-card__label {
      font-size: 0.98rem;
      font-weight: 700;
      color: var(--jd-navy);
    }

    .quick-card__desc {
      font-size: 0.85rem;
      line-height: 1.45;
      color: var(--jd-muted);
    }

    .quick-card__arrow {
      width: 18px;
      height: 18px;
      color: var(--jd-muted);
      flex-shrink: 0;
      margin-top: 0.15rem;
      transition: transform 150ms ease, color 150ms ease;
    }

    .quick-card:hover .quick-card__arrow {
      transform: translateX(2px);
      color: var(--jd-blue);
    }

    @media (max-width: 1199px) and (min-width: 768px) {
      .quick-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 767px) {
      .quick-grid {
        grid-template-columns: minmax(0, 1fr);
      }

      .intro-card {
        padding: 1.25rem;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .quick-card,
      .quick-card__arrow {
        transition: none;
      }
    }
  `],
})
export class Home {
  private readonly auth = inject(AuthService);
  private readonly nav = inject(NavigationService);

  protected readonly greetingTitle = computed<string>(() => {
    const u = this.auth.user();
    const rawName = u?.first_name?.trim() || u?.username?.trim() || '';
    const hour = new Date().getHours();
    const salutation = hour >= 18 ? 'Bonsoir' : 'Bonjour';
    return rawName ? `${salutation}, ${rawName}` : salutation;
  });

  protected readonly roleLine = computed<string | null>(() => {
    const u = this.auth.user();
    if (!u) {
      return null;
    }
    return `Vous êtes connecté en tant que ${formatUserRoleLabel(u.role)}.`;
  });

  protected readonly quickCards = computed<QuickAccessCard[]>(() => {
    const navCards: QuickAccessCard[] = this.nav
      .allVisibleItems()
      .filter((item) => item.id !== 'home' && item.route !== '/')
      .map((item) => ({
        id: item.id,
        label: item.label,
        description: item.description ?? '',
        route: item.route,
        icon: item.icon,
      }));

    return [
      ...navCards,
      {
        id: 'change-password',
        label: 'Changer mon mot de passe',
        description: 'Modifier votre mot de passe de connexion.',
        route: '/mot-de-passe',
        icon: ICON_LOCK,
      },
    ];
  });

  protected iconPaths(icon: string | string[]): string[] {
    return Array.isArray(icon) ? icon : [icon];
  }
}
