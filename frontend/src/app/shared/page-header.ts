import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'app-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="page-header">
      <div class="page-header__heading">
        <h1 class="page-header__title">{{ title() }}</h1>
        @if (subtitle(); as sub) {
          <p class="page-header__subtitle">{{ sub }}</p>
        }
      </div>

      <div class="page-header__actions">
        <ng-content select="[actions]" />
      </div>
    </header>
  `,
  styles: [`
    .page-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 1rem 1.5rem;
      margin-bottom: 24px;
    }

    .page-header__heading {
      min-width: 0;
      flex: 1 1 auto;
    }

    .page-header__title {
      margin: 0;
      color: var(--jd-navy);
      font-size: 1.75rem;
      font-weight: 700;
      line-height: 1.25;
      letter-spacing: -0.015em;
    }

    .page-header__subtitle {
      margin: 0.35rem 0 0;
      color: var(--jd-muted);
      font-size: 0.95rem;
      line-height: 1.5;
    }

    .page-header__actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-shrink: 0;
    }

    .page-header__actions:empty {
      display: none;
    }

    @media (max-width: 639px) {
      .page-header {
        flex-direction: column;
        align-items: stretch;
        gap: 0.85rem;
      }

      .page-header__title {
        font-size: 1.4rem;
      }

      .page-header__actions {
        width: 100%;
        flex-wrap: wrap;
      }
    }
  `],
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string | undefined>(undefined);
}