import { Component, ElementRef, HostListener, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';

import {
  AuthService,
  formatUserDisplayName,
  formatUserRoleLabel,
  getUserInitials,
} from '../core/auth/auth.service';
import { BreadcrumbEntry, NavigationService } from '../core/navigation/navigation.service';
import { LayoutStateService } from './layout-state';

@Component({
  selector: 'app-header',
  imports: [RouterLink],
  template: `
    <header class="app-header">
      <div class="app-header__left">
        <button
          id="header-menu-btn"
          type="button"
          class="menu-btn"
          aria-label="Ouvrir ou réduire le menu de navigation"
          [attr.aria-expanded]="menuExpanded()"
          aria-controls="app-sidebar"
          (click)="layout.toggleMenu()"
        >
          <svg
            class="header-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4 7H20" />
            <path d="M4 12H20" />
            <path d="M4 17H20" />
          </svg>
        </button>

        <nav class="breadcrumb" aria-label="Fil d'Ariane">
          <ol class="breadcrumb__list">
            @if (hasEllipsis()) {
              <li class="breadcrumb__item breadcrumb__ellipsis" aria-hidden="true">…</li>
              <li class="breadcrumb__sep" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                  <path d="M9 6L15 12L9 18" />
                </svg>
              </li>
            }

            @for (crumb of visibleBreadcrumbs(); track crumb.label; let idx = $index; let last = $last) {
              @if (idx > 0) {
                <li class="breadcrumb__sep" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                    <path d="M9 6L15 12L9 18" />
                  </svg>
                </li>
              }

              <li class="breadcrumb__item">
                @if (last || !crumb.url) {
                  <span class="breadcrumb__current" aria-current="page">{{ crumb.label }}</span>
                } @else {
                  <a [routerLink]="crumb.url" class="breadcrumb__link">{{ crumb.label }}</a>
                }
              </li>
            }
          </ol>
        </nav>
      </div>

      <div class="app-header__right">
        @if (auth.user(); as currentUser) {
          @if (currentUser.depot) {
            <span class="depot-badge" title="Dépôt rattaché">
              {{ currentUser.depot.code + ' — ' + currentUser.depot.name }}
            </span>
          }
        }

        <div class="popover-wrap">
          <button
            type="button"
            class="icon-btn"
            aria-label="Notifications"
            aria-haspopup="menu"
            [attr.aria-expanded]="notificationsOpen()"
            (click)="toggleNotifications($event)"
            (keydown)="onNotificationsKeydown($event)"
          >
            <svg
              class="header-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M18 8A6 6 0 0 0 6 8C6 15 3 17 3 17H21C21 17 18 15 18 8Z" />
              <path d="M13.73 21A2 2 0 0 1 10.27 21" />
            </svg>
          </button>

          @if (notificationsOpen()) {
            <div class="notifications-panel" role="menu" aria-label="Notifications">
              <p class="notifications-empty" role="menuitem" tabindex="0">
                Aucune notification pour le moment.
              </p>
            </div>
          }
        </div>

        @if (auth.user(); as currentUser) {
          <div class="popover-wrap">
            <button
              type="button"
              class="user-btn"
              aria-label="Menu utilisateur"
              aria-haspopup="menu"
              [attr.aria-expanded]="userMenuOpen()"
              (click)="toggleUserMenu($event)"
              (keydown)="onUserMenuKeydown($event)"
            >
              <span class="avatar-badge" aria-hidden="true">{{ initials() }}</span>
              <span class="user-meta">
                <span class="user-name">{{ displayName() }}</span>
                <span class="user-role">{{ roleLabel() }}</span>
              </span>
              <svg
                class="caret-icon"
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

            @if (userMenuOpen()) {
              <div class="user-dropdown" role="menu" aria-label="Options du compte">
                <div class="user-dropdown__identity">
                  <div class="identity-name">{{ displayName() }}</div>
                  <div class="identity-handle">{{ '@' + currentUser.username }}</div>
                  <span
                    class="role-pill"
                    [class]="'role-pill role-pill--' + currentUser.role"
                  >
                    {{ roleLabel() }}
                  </span>
                  <div class="identity-depot">
                    Dépôt :
                    <strong>
                      {{ currentUser.depot ? currentUser.depot.code + ' — ' + currentUser.depot.name : 'Aucun (global)' }}
                    </strong>
                  </div>
                </div>

                <div class="user-dropdown__divider"></div>

                <a
                  role="menuitem"
                  tabindex="0"
                  routerLink="/mot-de-passe"
                  class="dropdown-item"
                  (click)="closeMenus()"
                >
                  Changer mon mot de passe
                </a>

                <button
                  type="button"
                  role="menuitem"
                  tabindex="0"
                  class="dropdown-item dropdown-item--danger"
                  (click)="onLogout()"
                >
                  Se déconnecter
                </button>
              </div>
            }
          </div>
        }
      </div>
    </header>
  `,
  styles: [`
    .app-header {
      position: sticky;
      top: 0;
      z-index: 300;
      height: 64px;
      background: var(--jd-card);
      border-bottom: 1px solid var(--jd-border);
      padding: 0 1.5rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      box-sizing: border-box;
    }

    .app-header__left {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      min-width: 0;
    }

    .menu-btn,
    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 38px;
      height: 38px;
      border: 1px solid var(--jd-border);
      border-radius: 8px;
      background: var(--jd-card);
      color: var(--jd-text);
      cursor: pointer;
      flex-shrink: 0;
    }

    .menu-btn:hover,
    .icon-btn:hover {
      background: var(--jd-bg);
    }

    .header-icon {
      width: 24px;
      height: 24px;
    }

    .breadcrumb {
      min-width: 0;
    }

    .breadcrumb__list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      align-items: center;
      gap: 0.35rem;
      flex-wrap: nowrap;
      overflow: hidden;
    }

    .breadcrumb__item {
      display: inline-flex;
      align-items: center;
      min-width: 0;
      font-size: 0.875rem;
    }

    .breadcrumb__link {
      color: var(--jd-muted);
      text-decoration: none;
      white-space: nowrap;
    }

    .breadcrumb__current {
      color: var(--jd-text);
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .breadcrumb__ellipsis {
      color: var(--jd-muted);
      font-weight: 600;
    }

    .breadcrumb__sep {
      display: inline-flex;
      color: var(--jd-muted);
      flex-shrink: 0;
    }

    .breadcrumb__sep svg {
      width: 15px;
      height: 15px;
    }

    .app-header__right {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      flex-shrink: 0;
    }


    .depot-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.38rem 0.65rem;
      border-radius: 8px;
      background: var(--jd-bg);
      border: 1px solid var(--jd-border);
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--jd-navy);
      white-space: nowrap;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }

    .popover-wrap {
      position: relative;
    }

    .notifications-panel {
      position: absolute;
      right: 0;
      top: calc(100% + 0.5rem);
      width: 17rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 12px;
      box-shadow: 0 14px 32px rgba(10, 42, 102, 0.14);
      padding: 0.65rem;
      z-index: 500;
    }

    .notifications-empty {
      margin: 0;
      padding: 0.5rem 0.6rem;
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .user-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.6rem;
      border: 1px solid var(--jd-border);
      border-radius: 10px;
      background: var(--jd-card);
      color: var(--jd-text);
      padding: 0.3rem 0.65rem 0.3rem 0.35rem;
      cursor: pointer;
      font-family: inherit;
    }

    .avatar-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: 999px;
      background: var(--jd-navy);
      color: #ffffff;
      font-size: 0.78rem;
      font-weight: 700;
    }

    .user-meta {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      line-height: 1.2;
    }

    .user-name {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--jd-text);
    }

    .user-role {
      font-size: 0.72rem;
      color: var(--jd-muted);
    }

    .caret-icon {
      width: 16px;
      height: 16px;
      color: var(--jd-muted);
    }

    .user-dropdown {
      position: absolute;
      right: 0;
      top: calc(100% + 0.5rem);
      min-width: 16rem;
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 12px;
      box-shadow: 0 14px 32px rgba(10, 42, 102, 0.16);
      padding: 0.5rem;
      z-index: 500;
    }

    .user-dropdown__identity {
      padding: 0.5rem 0.65rem;
    }

    .identity-name {
      font-size: 0.9rem;
      font-weight: 700;
      color: var(--jd-text);
    }

    .identity-handle {
      font-size: 0.78rem;
      color: var(--jd-muted);
      margin-bottom: 0.35rem;
    }

    .identity-depot {
      margin-top: 0.45rem;
      font-size: 0.78rem;
      color: var(--jd-muted);
    }

    .role-pill {
      display: inline-block;
      padding: 0.16rem 0.55rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
    }

    .role-pill--SUPER_ADMIN {
      background: rgba(247, 148, 29, 0.16);
      color: #9a4a00;
    }

    .role-pill--ADMIN {
      background: rgba(11, 74, 148, 0.14);
      color: var(--jd-blue);
    }

    .role-pill--EMPLOYEE {
      background: rgba(91, 107, 130, 0.16);
      color: var(--jd-muted);
    }

    .user-dropdown__divider {
      height: 1px;
      background: var(--jd-border);
      margin: 0.35rem 0;
    }

    .dropdown-item {
      display: block;
      width: 100%;
      box-sizing: border-box;
      text-align: left;
      border: 0;
      background: transparent;
      color: var(--jd-text);
      text-decoration: none;
      font-size: 0.875rem;
      font-family: inherit;
      padding: 0.55rem 0.65rem;
      border-radius: 8px;
      cursor: pointer;
    }

    .dropdown-item:hover {
      background: var(--jd-bg);
    }

    .dropdown-item--danger {
      color: var(--jd-danger);
      font-weight: 600;
    }

    @media (max-width: 639px) {
      .app-header {
        height: 56px;
        padding: 0 1rem;
      }

      .depot-badge,
      .user-meta,
      .caret-icon {
        display: none;
      }
    }
  `],
})
export class HeaderComponent {
  protected readonly layout = inject(LayoutStateService);
  protected readonly nav = inject(NavigationService);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly hostRef = inject(ElementRef<HTMLElement>);

  protected readonly notificationsOpen = signal(false);
  protected readonly userMenuOpen = signal(false);


  protected readonly menuExpanded = computed(() => {
    const mode = this.layout.mode();
    if (mode === 'desktop') {
      return !this.layout.collapsed();
    }
    return this.layout.drawerOpen();
  });

  protected readonly initials = computed(() => {
    const u = this.auth.user();
    return u ? getUserInitials(u) : '';
  });

  protected readonly displayName = computed(() => {
    const u = this.auth.user();
    return u ? formatUserDisplayName(u) : '';
  });

  protected readonly roleLabel = computed(() => {
    const u = this.auth.user();
    return u ? formatUserRoleLabel(u.role) : '';
  });

  protected readonly hasEllipsis = computed(() => {
    if (this.layout.mode() !== 'mobile') {
      return false;
    }
    return this.nav.breadcrumbs().length > 2;
  });

  protected readonly visibleBreadcrumbs = computed<BreadcrumbEntry[]>(() => {
    const all = this.nav.breadcrumbs();
    if (this.layout.mode() === 'mobile' && all.length > 2) {
      return all.slice(-2);
    }
    return all;
  });


  constructor() {
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(() => {
        this.closeMenus();
      });
  }


  @HostListener('document:click', ['$event'])
  protected onDocumentClick(event: MouseEvent): void {
    const target = event.target as Node | null;
    if (target && !this.hostRef.nativeElement.contains(target)) {
      this.closeMenus();
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.notificationsOpen() || this.userMenuOpen()) {
      this.closeMenus();
    }
  }

  protected toggleNotifications(event: MouseEvent): void {
    event.stopPropagation();
    const next = !this.notificationsOpen();
    this.userMenuOpen.set(false);
    this.notificationsOpen.set(next);
  }

  protected toggleUserMenu(event: MouseEvent): void {
    event.stopPropagation();
    const next = !this.userMenuOpen();
    this.notificationsOpen.set(false);
    this.userMenuOpen.set(next);
  }

  protected closeMenus(): void {
    this.notificationsOpen.set(false);
    this.userMenuOpen.set(false);
  }

  protected onNotificationsKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      if (!this.notificationsOpen()) {
        event.preventDefault();
        this.userMenuOpen.set(false);
        this.notificationsOpen.set(true);
      }
    }
  }

  protected onUserMenuKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.notificationsOpen.set(false);
      this.userMenuOpen.set(true);
      queueMicrotask(() => this.focusFirstDropdownItem());
    }
  }

  protected onLogout(): void {
    this.closeMenus();
    this.auth.logout().subscribe({
      error: () => {
        // Géré par AuthService
      },
    });
  }

  private focusFirstDropdownItem(): void {
    const first = this.hostRef.nativeElement.querySelector(
      '.user-dropdown [role="menuitem"]',
    ) as HTMLElement | null;
    first?.focus();
  }
}