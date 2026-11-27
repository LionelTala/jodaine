import {
  Component,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';

import { NavigationService } from '../core/navigation/navigation.service';
import { LayoutStateService } from './layout-state';

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink],
  template: `
    <a href="#contenu" class="skip-link">Aller au contenu</a>

    @if (showBackdrop()) {
      <div
        class="sidebar-backdrop"
        aria-hidden="true"
        (click)="onBackdropClick()"
      ></div>
    }

    <aside
      id="app-sidebar"
      class="sidebar"
      [class.sidebar--collapsed]="isCollapsed()"
      [class.sidebar--tablet]="layout.mode() === 'tablet'"
      [class.sidebar--mobile]="layout.mode() === 'mobile'"
      [class.sidebar--open]="layout.drawerOpen()"
      [attr.aria-hidden]="isHiddenMobile() ? 'true' : null"
    >
      <div class="sidebar__top">
        <a
          routerLink="/"
          class="brand-link"
          [class.brand-link--collapsed]="isCollapsed()"
          aria-label="JODAINE AFRICA — Accueil"
          (click)="onNavigate()"
        >
          <span class="brand-frame" [class.brand-frame--collapsed]="isCollapsed()">
            <img
              src="logo.jpeg"
              alt="JODAINE AFRICA"
              class="brand-logo"
              [class.brand-logo--collapsed]="isCollapsed()"
            />
          </span>
        </a>
      </div>

      <nav class="sidebar__nav" aria-label="Navigation principale">
        <ul class="nav-list">
          @for (item of nav.visibleRootItems(); track item.id) {
            <li>
              <a
                [routerLink]="item.route"
                class="nav-item"
                [class.nav-item--active]="nav.activeItemId() === item.id"
                [class.nav-item--collapsed]="isCollapsed()"
                [attr.aria-current]="nav.activeItemId() === item.id ? 'page' : null"
                [attr.title]="isCollapsed() ? item.label : null"
                [attr.aria-label]="isCollapsed() ? item.label : null"
                (click)="onNavigate()"
              >
                <svg
                  class="nav-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  @for (d of iconPaths(item.icon); track d) {
                    <path [attr.d]="d" />
                  }
                </svg>
                @if (!isCollapsed()) {
                  <span class="nav-label">{{ item.label }}</span>
                }
              </a>
            </li>
          }
        </ul>

        @for (group of nav.visibleGroups(); track group.id) {
          <div
            class="nav-group"
            [class.nav-group--active]="isGroupActive(group.id)"
            (mouseenter)="onGroupMouseEnter(group.id)"
            (mouseleave)="onGroupMouseLeave()"
          >
            @if (!isCollapsed()) {
              <button
                type="button"
                class="nav-group__header"
                [class.nav-group__header--active]="isGroupActive(group.id)"
                [attr.aria-expanded]="isGroupExpanded(group.id)"
                [attr.aria-controls]="'nav-group-panel-' + group.id"
                (click)="toggleGroup(group.id)"
              >
                <span class="nav-group__title-wrap">
                  <svg
                    class="nav-group__icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    @for (d of iconPaths(group.icon); track d) {
                      <path [attr.d]="d" />
                    }
                  </svg>
                  <span class="nav-group__label">{{ group.label }}</span>
                  @if (isGroupActive(group.id)) {
                    <span class="nav-group__badge" aria-hidden="true"></span>
                  }
                </span>
                <svg
                  class="nav-group__chevron"
                  [class.nav-group__chevron--open]="isGroupExpanded(group.id)"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6 9L12 15L18 9" />
                </svg>
              </button>

              <div
                [id]="'nav-group-panel-' + group.id"
                class="nav-group__collapse"
                [class.nav-group__collapse--open]="isGroupExpanded(group.id)"
              >
                <div class="nav-group__collapse-inner">
                  <ul class="nav-list">
                    @for (item of group.items; track item.id) {
                      <li>
                        <a
                          [routerLink]="item.route"
                          class="nav-item"
                          [class.nav-item--active]="nav.activeItemId() === item.id"
                          [attr.aria-current]="nav.activeItemId() === item.id ? 'page' : null"
                          (click)="onNavigate()"
                        >
                          <svg
                            class="nav-icon"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.8"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          >
                            @for (d of iconPaths(item.icon); track d) {
                              <path [attr.d]="d" />
                            }
                          </svg>
                          <span class="nav-label">{{ item.label }}</span>
                        </a>
                      </li>
                    }
                  </ul>
                </div>
              </div>
            } @else {
              <div class="nav-group__divider" role="separator" aria-hidden="true"></div>
              <div class="compact-group">
                <button
                  type="button"
                  class="compact-group__btn"
                  [class.compact-group__btn--active]="isGroupActive(group.id)"
                  [attr.aria-label]="group.label"
                  [attr.title]="group.label"
                  [attr.aria-expanded]="floatingMenuGroupId() === group.id"
                  [attr.aria-haspopup]="'menu'"
                  (click)="onCompactGroupClick(group.id, $event)"
                  (focus)="onCompactGroupFocus(group.id)"
                  (keydown)="onCompactTriggerKeydown($event, group.id)"
                >
                  <svg
                    class="nav-icon"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    @for (d of iconPaths(group.icon); track d) {
                      <path [attr.d]="d" />
                    }
                  </svg>
                  @if (isGroupActive(group.id)) {
                    <span class="compact-group__dot" aria-hidden="true"></span>
                  }
                </button>

                @if (floatingMenuGroupId() === group.id) {
                  <div
                    class="floating-menu"
                    role="menu"
                    [attr.aria-label]="group.label"
                    (keydown)="onFloatingMenuKeydown($event, group.items.length)"
                  >
                    <div class="floating-menu__title">{{ group.label }}</div>
                    @for (item of group.items; track item.id; let idx = $index) {
                      <a
                        [routerLink]="item.route"
                        role="menuitem"
                        class="floating-menu__item"
                        [class.floating-menu__item--active]="nav.activeItemId() === item.id"
                        [class.floating-menu__item--focused]="focusedMenuIndex() === idx"
                        [attr.aria-current]="nav.activeItemId() === item.id ? 'page' : null"
                        (click)="onNavigate()"
                      >
                        <svg
                          class="nav-icon"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.8"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          @for (d of iconPaths(item.icon); track d) {
                            <path [attr.d]="d" />
                          }
                        </svg>
                        <span>{{ item.label }}</span>
                      </a>
                    }
                  </div>
                }
              </div>
            }
          </div>
        }
      </nav>

      @if (layout.mode() === 'desktop') {
        <div class="sidebar__footer">
          <button
            type="button"
            class="collapse-btn"
            [class.collapse-btn--collapsed]="isCollapsed()"
            [attr.aria-label]="isCollapsed() ? 'Développer le menu' : 'Réduire le menu'"
            [attr.title]="isCollapsed() ? 'Développer le menu' : 'Réduire le menu'"
            (click)="layout.toggleCollapse()"
          >
            <svg
              class="chevron-icon"
              [class.chevron-icon--flipped]="isCollapsed()"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M15 18L9 12L15 6" />
            </svg>
            @if (!isCollapsed()) {
              <span>Réduire le menu</span>
            }
          </button>
        </div>
      }
    </aside>
  `,
  styles: [`
    :host {
      display: contents;
    }

    .skip-link {
      position: fixed;
      top: -100px;
      left: 16px;
      z-index: 900;
      background: var(--jd-orange);
      color: #ffffff;
      font-weight: 700;
      font-size: 0.875rem;
      padding: 0.6rem 1rem;
      border-radius: 8px;
      text-decoration: none;
    }

    .skip-link:focus {
      top: 12px;
      outline: 3px solid #ffffff;
      outline-offset: 2px;
    }

    .sidebar-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(10, 42, 102, 0.45);
      z-index: 350;
    }

    .sidebar {
      position: fixed;
      top: 0;
      left: 0;
      bottom: 0;
      width: 260px;
      background: linear-gradient(180deg, #0d357e 0%, var(--jd-navy) 55%, #071e4b 100%);
      color: #ffffff;
      display: flex;
      flex-direction: column;
      z-index: 400;
      transition: width 220ms ease, transform 220ms ease;
      box-shadow: 4px 0 24px rgba(10, 42, 102, 0.14);
    }

    .sidebar--collapsed {
      width: 76px;
    }

    .sidebar--mobile {
      width: 280px;
      transform: translateX(-100%);
    }

    .sidebar--mobile.sidebar--open {
      transform: translateX(0);
    }

    .sidebar--tablet:not(.sidebar--open) {
      width: 76px;
    }

    .sidebar--tablet.sidebar--open {
      width: 260px;
      z-index: 450;
    }

    .sidebar__top {
      padding: 1rem 1rem 0.9rem;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      align-items: center;
      min-height: 64px;
      box-sizing: border-box;
    }

    .brand-link {
      display: inline-flex;
      align-items: center;
      text-decoration: none;
      border-radius: 8px;
    }

    .brand-link:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 3px;
    }

    .brand-frame {
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      height: 40px;
      width: 176px;
      overflow: hidden;
      border-radius: 6px;
      background: #ffffff;
      padding: 2px 6px;
      box-sizing: border-box;
      transition: width 220ms ease, padding 220ms ease;
    }

    .brand-frame--collapsed {
      width: 44px;
      padding: 2px 4px;
    }

    .brand-logo {
      height: 36px;
      width: auto;
      max-width: none;
      object-fit: contain;
      object-position: left center;
      display: block;
    }

    .brand-logo--collapsed {
      height: 36px;
      width: auto;
    }

    .sidebar__nav {
      flex: 1;
      overflow-y: auto;
      overflow-x: visible;
      padding: 0.85rem 0.65rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .nav-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .nav-group {
      position: relative;
    }

    .nav-group__header {
      position: relative;
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.5rem 0.65rem;
      border: none;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.03);
      color: rgba(255, 255, 255, 0.85);
      font-family: inherit;
      cursor: pointer;
      text-align: left;
      transition: background-color 150ms ease, color 150ms ease;
    }

    .nav-group__header:hover {
      background: rgba(255, 255, 255, 0.09);
      color: #ffffff;
    }

    .nav-group__header:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 2px;
      color: #ffffff;
    }

    .nav-group__header--active::before {
      content: '';
      position: absolute;
      left: 0;
      top: 6px;
      bottom: 6px;
      width: 3px;
      border-radius: 0 3px 3px 0;
      background: var(--jd-orange);
    }

    .nav-group__title-wrap {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      min-width: 0;
    }

    .nav-group__icon {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
      color: rgba(255, 255, 255, 0.72);
    }

    .nav-group__label {
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.76);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .nav-group__badge {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--jd-orange);
      flex-shrink: 0;
    }

    .nav-group__chevron {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
      transition: transform 200ms ease;
    }

    .nav-group__chevron--open {
      transform: rotate(180deg);
    }

    .nav-group__collapse {
      display: grid;
      grid-template-rows: 0fr;
      transition: grid-template-rows 200ms ease;
    }

    .nav-group__collapse--open {
      grid-template-rows: 1fr;
    }

    .nav-group__collapse-inner {
      overflow: hidden;
      padding-top: 0.25rem;
    }

    .nav-group__divider {
      height: 1px;
      background: rgba(255, 255, 255, 0.14);
      margin: 0.2rem 0.5rem 0.45rem;
    }

    .compact-group {
      position: relative;
      display: flex;
      justify-content: center;
    }

    .compact-group__btn {
      position: relative;
      width: 44px;
      height: 40px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid transparent;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.04);
      color: rgba(255, 255, 255, 0.85);
      cursor: pointer;
      transition: background-color 150ms ease, color 150ms ease;
    }

    .compact-group__btn:hover,
    .compact-group__btn--active {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
    }

    .compact-group__btn:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 2px;
    }

    .compact-group__dot {
      position: absolute;
      top: 5px;
      right: 5px;
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--jd-orange);
    }

    .floating-menu {
      position: fixed;
      left: 82px;
      min-width: 220px;
      background: #09275e;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 10px;
      padding: 0.45rem;
      box-shadow: 0 12px 28px rgba(4, 18, 46, 0.38);
      z-index: 500;
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }

    .floating-menu__title {
      padding: 0.3rem 0.6rem;
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: rgba(255, 255, 255, 0.6);
    }

    .floating-menu__item {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.52rem 0.65rem;
      border-radius: 7px;
      color: rgba(255, 255, 255, 0.88);
      text-decoration: none;
      font-size: 0.86rem;
      font-weight: 500;
    }

    .floating-menu__item:hover,
    .floating-menu__item--focused,
    .floating-menu__item--active {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
    }

    .nav-item {
      position: relative;
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.62rem 0.75rem;
      border-radius: 8px;
      color: rgba(255, 255, 255, 0.82);
      text-decoration: none;
      font-size: 0.9rem;
      font-weight: 500;
      transition: background-color 150ms ease, color 150ms ease;
    }

    .nav-item--collapsed {
      justify-content: center;
      padding: 0.65rem 0;
    }

    .nav-item:hover {
      background: rgba(255, 255, 255, 0.09);
      color: #ffffff;
    }

    .nav-item:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 2px;
      color: #ffffff;
    }

    .nav-item--active {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
      font-weight: 600;
    }

    .nav-item--active::before {
      content: '';
      position: absolute;
      left: 0;
      top: 6px;
      bottom: 6px;
      width: 3.5px;
      border-radius: 0 3px 3px 0;
      background: var(--jd-orange);
    }

    .nav-icon {
      width: 24px;
      height: 24px;
      flex-shrink: 0;
    }

    .nav-label {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .sidebar__footer {
      padding: 0.75rem 0.65rem;
      border-top: 1px solid rgba(255, 255, 255, 0.1);
    }

    .collapse-btn {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.58rem 0.75rem;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.06);
      color: #ffffff;
      font-size: 0.85rem;
      font-weight: 500;
      font-family: inherit;
      cursor: pointer;
    }

    .collapse-btn--collapsed {
      justify-content: center;
      padding: 0.58rem 0;
    }

    .collapse-btn:hover {
      background: rgba(255, 255, 255, 0.14);
    }

    .collapse-btn:focus-visible {
      outline: 2px solid var(--jd-orange);
      outline-offset: 2px;
    }

    .chevron-icon {
      width: 20px;
      height: 20px;
      flex-shrink: 0;
      transition: transform 200ms ease;
    }

    .chevron-icon--flipped {
      transform: rotate(180deg);
    }

    @media (prefers-reduced-motion: reduce) {
      .sidebar,
      .brand-frame,
      .nav-item,
      .nav-group__header,
      .nav-group__chevron,
      .nav-group__collapse,
      .compact-group__btn,
      .chevron-icon {
        transition: none;
      }
    }
  `],
})
export class SidebarComponent {
  protected readonly layout = inject(LayoutStateService);
  protected readonly nav = inject(NavigationService);
  private readonly router = inject(Router);
  private readonly hostRef = inject(ElementRef<HTMLElement>);

  protected readonly isCollapsed = computed(() => this.layout.collapsed());

  protected readonly showBackdrop = computed(
    () => this.layout.mode() !== 'desktop' && this.layout.drawerOpen(),
  );

  protected readonly isHiddenMobile = computed(
    () => this.layout.mode() === 'mobile' && !this.layout.drawerOpen(),
  );

  private readonly manuallyOpened = signal<Set<string>>(new Set());
  private readonly manuallyClosed = signal<Set<string>>(new Set());

  protected readonly floatingMenuGroupId = signal<string | null>(null);
  protected readonly focusedMenuIndex = signal<number>(-1);

  constructor() {
    effect(() => {
      const activeGroup = this.nav.activeGroupId();
      if (activeGroup) {
        this.manuallyClosed.update((prev) => {
          if (!prev.has(activeGroup)) {
            return prev;
          }
          const next = new Set(prev);
          next.delete(activeGroup);
          return next;
        });
      }
    });

    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        this.floatingMenuGroupId.set(null);
        this.focusedMenuIndex.set(-1);
        if (this.layout.mode() !== 'desktop' && this.layout.drawerOpen()) {
          this.layout.closeDrawer();
        }
      });
  }

  protected isGroupActive(groupId: string): boolean {
    return this.nav.activeGroupId() === groupId;
  }

  protected isGroupExpanded(groupId: string): boolean {
    if (this.manuallyClosed().has(groupId)) {
      return false;
    }
    if (this.nav.activeGroupId() === groupId) {
      return true;
    }
    return this.manuallyOpened().has(groupId);
  }

  protected toggleGroup(groupId: string): void {
    const currentlyOpen = this.isGroupExpanded(groupId);
    if (currentlyOpen) {
      this.manuallyClosed.update((prev) => {
        const next = new Set(prev);
        next.add(groupId);
        return next;
      });
      this.manuallyOpened.update((prev) => {
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
    } else {
      this.manuallyOpened.update((prev) => {
        const next = new Set(prev);
        next.add(groupId);
        return next;
      });
      this.manuallyClosed.update((prev) => {
        const next = new Set(prev);
        next.delete(groupId);
        return next;
      });
    }
  }

  protected onGroupMouseEnter(groupId: string): void {
    if (this.isCollapsed() || this.layout.mode() === 'tablet') {
      this.floatingMenuGroupId.set(groupId);
      this.focusedMenuIndex.set(-1);
    }
  }

  protected onGroupMouseLeave(): void {
    if (this.isCollapsed() || this.layout.mode() === 'tablet') {
      this.floatingMenuGroupId.set(null);
      this.focusedMenuIndex.set(-1);
    }
  }

  protected onCompactGroupClick(groupId: string, event: MouseEvent): void {
    event.stopPropagation();
    const current = this.floatingMenuGroupId();
    this.floatingMenuGroupId.set(current === groupId ? null : groupId);
    this.focusedMenuIndex.set(0);
  }

  protected onCompactGroupFocus(groupId: string): void {
    if (this.isCollapsed() || this.layout.mode() === 'tablet') {
      this.floatingMenuGroupId.set(groupId);
    }
  }

  protected onCompactTriggerKeydown(event: KeyboardEvent, groupId: string): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.floatingMenuGroupId.set(groupId);
      this.focusedMenuIndex.set(0);
      this.focusFloatingMenuItem(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const group = this.nav.visibleGroups().find((g) => g.id === groupId);
      const lastIdx = group ? Math.max(0, group.items.length - 1) : 0;
      this.floatingMenuGroupId.set(groupId);
      this.focusedMenuIndex.set(lastIdx);
      this.focusFloatingMenuItem(lastIdx);
    } else if (event.key === 'Escape') {
      this.floatingMenuGroupId.set(null);
      this.focusedMenuIndex.set(-1);
    }
  }

  protected onFloatingMenuKeydown(event: KeyboardEvent, itemCount: number): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.floatingMenuGroupId.set(null);
      this.focusedMenuIndex.set(-1);
      return;
    }
    if (itemCount <= 0) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = (this.focusedMenuIndex() + 1 + itemCount) % itemCount;
      this.focusedMenuIndex.set(next);
      this.focusFloatingMenuItem(next);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = (this.focusedMenuIndex() - 1 + itemCount) % itemCount;
      this.focusedMenuIndex.set(prev);
      this.focusFloatingMenuItem(prev);
    }
  }

  private focusFloatingMenuItem(index: number): void {
    if (typeof document === 'undefined') {
      return;
    }
    setTimeout(() => {
      const rootEl = this.hostRef.nativeElement as HTMLElement;
      const items = Array.from(
        rootEl.querySelectorAll('.floating-menu [role="menuitem"]'),
      ) as HTMLElement[];
      items[index]?.focus();
    });
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    if (!this.floatingMenuGroupId()) {
      return;
    }
    const target = event.target as Node | null;
    if (target && !this.hostRef.nativeElement.contains(target)) {
      this.floatingMenuGroupId.set(null);
      this.focusedMenuIndex.set(-1);
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscapeKey(): void {
    if (this.floatingMenuGroupId()) {
      this.floatingMenuGroupId.set(null);
      this.focusedMenuIndex.set(-1);
      return;
    }
    if (this.layout.mode() === 'mobile' && this.layout.drawerOpen()) {
      this.layout.closeDrawer();
      this.focusHeaderMenuButton();
    } else if (this.layout.mode() === 'tablet' && this.layout.drawerOpen()) {
      this.layout.closeDrawer();
    }
  }

  protected iconPaths(icon: string | string[]): string[] {
    return Array.isArray(icon) ? icon : [icon];
  }

  protected onBackdropClick(): void {
    this.layout.closeDrawer();
    if (this.layout.mode() === 'mobile') {
      this.focusHeaderMenuButton();
    }
  }

  protected onNavigate(): void {
    this.floatingMenuGroupId.set(null);
    this.focusedMenuIndex.set(-1);
    if (this.layout.mode() !== 'desktop' && this.layout.drawerOpen()) {
      this.layout.closeDrawer();
    }
  }

  private focusHeaderMenuButton(): void {
    if (typeof document === 'undefined') {
      return;
    }
    const btn = document.getElementById('header-menu-btn') as HTMLElement | null;
    btn?.focus();
  }
}