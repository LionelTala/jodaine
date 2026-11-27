import { Injectable, OnDestroy, computed, effect, signal } from '@angular/core';

export type LayoutMode = 'desktop' | 'tablet' | 'mobile';

export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'jd.sidebar.collapsed';

function readInitialCollapsed(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return false;
    }
    const raw = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
    if (raw === null) {
      return false;
    }
    return JSON.parse(raw) === true;
  } catch {
    return false;
  }
}

function writeCollapsedPreference(value: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, JSON.stringify(Boolean(value)));
  } catch {
    // Stockage indisponible : ignorer silencieusement
  }
}

function detectLayoutMode(width: number): LayoutMode {
  if (width >= 1200) {
    return 'desktop';
  }
  if (width >= 768) {
    return 'tablet';
  }
  return 'mobile';
}

@Injectable({ providedIn: 'root' })
export class LayoutStateService implements OnDestroy {
  private readonly viewportWidth = signal<number>(
    typeof window !== 'undefined' && typeof window.innerWidth === 'number'
      ? window.innerWidth
      : 1280,
  );

  private readonly desktopCollapsed = signal<boolean>(readInitialCollapsed());
  private readonly drawerOpenSignal = signal<boolean>(false);

  private readonly handleResize = (): void => {
    const nextWidth =
      typeof window !== 'undefined' && typeof window.innerWidth === 'number'
        ? window.innerWidth
        : 1280;
    this.viewportWidth.set(nextWidth);
    if (detectLayoutMode(nextWidth) === 'desktop') {
      this.drawerOpenSignal.set(false);
    }
  };

  private readonly mediaQueries: { mql: MediaQueryList; listener: () => void }[] = [];

  readonly mode = computed<LayoutMode>(() => detectLayoutMode(this.viewportWidth()));

  readonly collapsed = computed<boolean>(() => {
    const currentMode = this.mode();
    if (currentMode === 'desktop') {
      return this.desktopCollapsed();
    }
    if (currentMode === 'tablet') {
      return !this.drawerOpenSignal();
    }
    return false;
  });

  readonly drawerOpen = computed<boolean>(() => this.drawerOpenSignal());

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.handleResize);

      if (typeof window.matchMedia === 'function') {
        const queries = ['(min-width: 1200px)', '(min-width: 768px) and (max-width: 1199px)'];
        for (const q of queries) {
          try {
            const mql = window.matchMedia(q);
            const listener = () => this.handleResize();
            if (typeof mql.addEventListener === 'function') {
              mql.addEventListener('change', listener);
            } else if (typeof mql.addListener === 'function') {
              mql.addListener(listener);
            }
            this.mediaQueries.push({ mql, listener });
          } catch {
            // matchMedia non supporté dans cet environnement
          }
        }
      }
    }

    effect(() => {
      const isOpen = this.mode() === 'mobile' && this.drawerOpenSignal();
      if (typeof document !== 'undefined' && document.body) {
        document.body.style.overflow = isOpen ? 'hidden' : '';
      }
    });
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.handleResize);
    }
    for (const entry of this.mediaQueries) {
      try {
        if (typeof entry.mql.removeEventListener === 'function') {
          entry.mql.removeEventListener('change', entry.listener);
        } else if (typeof entry.mql.removeListener === 'function') {
          entry.mql.removeListener(entry.listener);
        }
      } catch {
        // Ignorer
      }
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.style.overflow = '';
    }
  }

  setViewportWidthForTest(width: number): void {
    this.viewportWidth.set(width);
    if (detectLayoutMode(width) === 'desktop') {
      this.drawerOpenSignal.set(false);
    }
  }

  toggleCollapse(): void {
    if (this.mode() === 'desktop') {
      const next = !this.desktopCollapsed();
      this.desktopCollapsed.set(next);
      writeCollapsedPreference(next);
    }
  }

  toggleMenu(): void {
    const currentMode = this.mode();
    if (currentMode === 'desktop') {
      this.toggleCollapse();
      return;
    }
    this.drawerOpenSignal.update((open) => !open);
  }

  closeDrawer(): void {
    this.drawerOpenSignal.set(false);
  }
}
