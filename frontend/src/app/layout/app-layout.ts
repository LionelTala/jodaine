import { Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { HeaderComponent } from './header';
import { LayoutStateService } from './layout-state';
import { SidebarComponent } from './sidebar';

@Component({
  selector: 'app-layout',
  imports: [SidebarComponent, HeaderComponent, RouterOutlet],
  template: `
    <div
      class="app-shell"
      [class.app-shell--desktop-expanded]="layout.mode() === 'desktop' && !layout.collapsed()"
      [class.app-shell--desktop-collapsed]="layout.mode() === 'desktop' && layout.collapsed()"
      [class.app-shell--tablet]="layout.mode() === 'tablet'"
      [class.app-shell--mobile]="layout.mode() === 'mobile'"
    >
      <app-sidebar />

      <div class="app-shell__content" [style.padding-left.px]="contentPaddingLeft()">
        <app-header />

        <main id="contenu" class="app-main" tabindex="-1">
          <div class="app-main__inner page-fade">
            <router-outlet />
          </div>
        </main>
      </div>
    </div>
  `,
  styles: [`
    :host {
      --jd-navy: #0A2A66;
      --jd-blue: #0B4A94;
      --jd-blue-light: #2F80ED;
      --jd-orange: #F7941D;
      --jd-bg: #F4F7FC;
      --jd-card: #FFFFFF;
      --jd-border: #E3E8F0;
      --jd-text: #1F2A44;
      --jd-muted: #5B6B82;
      --jd-success: #1E8E5A;
      --jd-danger: #C62828;
      display: block;
      min-height: 100dvh;
      background: var(--jd-bg);
      color: var(--jd-text);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    .app-shell {
      min-height: 100dvh;
      background: var(--jd-bg);
    }

    .app-shell__content {
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      transition: padding-left 220ms ease;
    }

    .app-main {
      flex: 1;
      background: var(--jd-bg);
      padding: 24px;
      box-sizing: border-box;
    }

    .app-main:focus {
      outline: none;
    }

    .app-main__inner {
      max-width: 1280px;
      width: 100%;
      margin: 0 auto;
    }

    .page-fade {
      animation: pageFadeIn 150ms ease-out;
    }

    @keyframes pageFadeIn {
      from {
        opacity: 0.35;
      }
      to {
        opacity: 1;
      }
    }

    @media (max-width: 767px) {
      .app-main {
        padding: 16px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .app-shell__content {
        transition: none;
      }

      .page-fade {
        animation: none;
      }
    }
  `],
})
export class AppLayoutComponent {
  protected readonly layout = inject(LayoutStateService);

  protected readonly contentPaddingLeft = computed<number>(() => {
    const mode = this.layout.mode();
    if (mode === 'mobile') {
      return 0;
    }
    if (mode === 'tablet') {
      return 76;
    }
    return this.layout.collapsed() ? 76 : 260;
  });
}
