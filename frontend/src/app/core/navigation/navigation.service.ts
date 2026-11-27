import { Injectable, computed, inject, signal } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { NAV_CONFIG, NavGroup, NavItem } from './nav.config';

export interface BreadcrumbEntry {
  label: string;
  url: string | null;
}

export interface VisibleNavGroup {
  id: string;
  label: string;
  icon: string | string[];
  items: NavItem[];
}

function normalizePath(url: string): string {
  const clean = (url || '/').split('?')[0].split('#')[0];
  if (!clean || clean === '/') {
    return '/';
  }
  return clean.endsWith('/') ? clean.slice(0, -1) : clean;
}

function matchesPrefix(currentPath: string, prefix: string, exact?: boolean): boolean {
  const targetPath = normalizePath(prefix);
  if (targetPath === '/' || exact) {
    return currentPath === targetPath;
  }
  return currentPath === targetPath || currentPath.startsWith(`${targetPath}/`);
}

function bestMatchLength(currentPath: string, item: NavItem): number {
  let best = -1;
  if (matchesPrefix(currentPath, item.route, item.exact)) {
    best = Math.max(best, normalizePath(item.route).length);
  }
  if (item.alsoActiveFor && item.alsoActiveFor.length > 0) {
    for (const extra of item.alsoActiveFor) {
      if (matchesPrefix(currentPath, extra, false)) {
        best = Math.max(best, normalizePath(extra).length);
      }
    }
  }
  return best;
}

@Injectable({ providedIn: 'root' })
export class NavigationService {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  private readonly currentUrl = signal<string>(this.router.url || '/');
  private readonly dynamicLabels = signal<Record<string, Record<string, string>>>({});
  private readonly breadcrumbsSignal = signal<BreadcrumbEntry[]>([]);

  readonly visibleRootItems = computed<NavItem[]>(() =>
    NAV_CONFIG.rootItems.filter((item) => this.isItemVisible(item)),
  );

  readonly allVisibleItems = computed<NavItem[]>(() => [
    ...this.visibleRootItems(),
    ...NAV_CONFIG.groups.flatMap((g) => g.items.filter((item) => this.isItemVisible(item))),
  ]);

  readonly visibleGroups = computed<VisibleNavGroup[]>(() => {
    const groups: VisibleNavGroup[] = [];
    for (const group of NAV_CONFIG.groups as NavGroup[]) {
      const visibleItems = group.items.filter(
        (item) => this.isItemVisible(item) && item.sidebar !== false,
      );
      if (visibleItems.length > 0) {
        groups.push({
          id: group.id,
          label: group.label,
          icon: group.icon,
          items: visibleItems,
        });
      }
    }
    return groups;
  });

  readonly activeItemId = computed<string | null>(() => {
    const currentPath = normalizePath(this.currentUrl());
    const allVisible = this.allVisibleItems();
    const sidebarItems = [
      ...this.visibleRootItems(),
      ...this.visibleGroups().flatMap((g) => g.items),
    ];

    let bestAllMatch: { item: NavItem; length: number } | null = null;
    for (const item of allVisible) {
      const len = bestMatchLength(currentPath, item);
      if (len >= 0 && (!bestAllMatch || len > bestAllMatch.length)) {
        bestAllMatch = { item, length: len };
      }
    }

    if (!bestAllMatch) {
      return null;
    }

    const matchedItem = bestAllMatch.item;
    if (matchedItem.sidebar === false) {
      const matchedRouteNorm = normalizePath(matchedItem.route);
      let bestSidebarRedirect: { id: string; length: number } | null = null;
      for (const sItem of sidebarItems) {
        const targets = sItem.alsoActiveFor ?? [];
        for (const extra of targets) {
          const normExtra = normalizePath(extra);
          if (
            normExtra === matchedRouteNorm ||
            matchesPrefix(currentPath, normExtra, false)
          ) {
            if (!bestSidebarRedirect || normExtra.length > bestSidebarRedirect.length) {
              bestSidebarRedirect = { id: sItem.id, length: normExtra.length };
            }
          }
        }
      }
      if (bestSidebarRedirect) {
        return bestSidebarRedirect.id;
      }
    }

    return matchedItem.id;
  });

  readonly activeGroupId = computed<string | null>(() => {
    const activeId = this.activeItemId();
    if (!activeId) {
      return null;
    }
    for (const group of this.visibleGroups()) {
      if (group.items.some((item) => item.id === activeId)) {
        return group.id;
      }
    }
    return null;
  });

  readonly breadcrumbs = computed<BreadcrumbEntry[]>(() => this.breadcrumbsSignal());

  readonly pageTitle = computed<string>(() => {
    const crumbs = this.breadcrumbsSignal();
    const lastLabel = crumbs.length > 0 ? crumbs[crumbs.length - 1].label : 'Accueil';
    return `${lastLabel} — JODAINE AFRICA`;
  });

  constructor() {
    this.recomputeBreadcrumbs();

    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects || event.url);
        this.recomputeBreadcrumbs();
      });
  }

  setBreadcrumbLabel(key: string, paramValue: string, label: string): void {
    const cleanKey = key.trim();
    const cleanParam = String(paramValue ?? '').trim();
    const cleanLabel = label.trim();
    if (!cleanKey || !cleanParam || !cleanLabel) {
      return;
    }

    this.dynamicLabels.update((current) => ({
      ...current,
      [cleanKey]: {
        ...(current[cleanKey] ?? {}),
        [cleanParam]: cleanLabel,
      },
    }));

    this.recomputeBreadcrumbs();
  }

  private isItemVisible(item: NavItem): boolean {
    if (item.roles && item.roles.length > 0 && !this.auth.hasRole(...item.roles)) {
      return false;
    }
    if (item.permission && !this.auth.hasPermission(item.permission)) {
      return false;
    }
    if (item.anyPermission && item.anyPermission.length > 0) {
      const hasAny = item.anyPermission.some((code) => this.auth.hasPermission(code));
      if (!hasAny) {
        return false;
      }
    }
    return true;
  }

  private recomputeBreadcrumbs(): void {
    const crumbs = this.buildBreadcrumbsFromSnapshot(this.router.routerState.snapshot.root);
    this.breadcrumbsSignal.set(crumbs);
    this.updateDocumentTitle(crumbs);
  }

  private buildBreadcrumbsFromSnapshot(root: ActivatedRouteSnapshot): BreadcrumbEntry[] {
    const rawEntries: { label: string; url: string }[] = [];
    const accumulatedSegments: string[] = [];
    const labelsMap = this.dynamicLabels();
    let current: ActivatedRouteSnapshot | null = root;

    while (current) {
      for (const part of current.url) {
        if (part.path) {
          accumulatedSegments.push(part.path);
        }
      }

      const data = current.routeConfig?.data;
      const fallbackBreadcrumb =
        typeof data?.['breadcrumb'] === 'string' ? data['breadcrumb'].trim() : '';

      if (fallbackBreadcrumb.length > 0) {
        let resolvedLabel = fallbackBreadcrumb;
        const breadcrumbKey =
          typeof data?.['breadcrumbKey'] === 'string' ? data['breadcrumbKey'].trim() : '';
        const breadcrumbParam =
          typeof data?.['breadcrumbParam'] === 'string' ? data['breadcrumbParam'].trim() : '';

        if (breadcrumbKey && breadcrumbParam) {
          const paramVal = current.paramMap.get(breadcrumbParam);
          const dynamicVal = paramVal ? labelsMap[breadcrumbKey]?.[paramVal] : undefined;
          if (dynamicVal) {
            resolvedLabel = dynamicVal;
          }
        }

        const builtUrl =
          accumulatedSegments.length > 0 ? `/${accumulatedSegments.join('/')}` : '/';
        rawEntries.push({
          label: resolvedLabel,
          url: builtUrl,
        });
      }

      current = current.firstChild ?? null;
    }

    return rawEntries.map((entry, idx) => ({
      label: entry.label,
      url: idx === rawEntries.length - 1 ? null : entry.url,
    }));
  }

  private updateDocumentTitle(crumbs: BreadcrumbEntry[]): void {
    if (typeof document === 'undefined') {
      return;
    }
    const lastLabel = crumbs.length > 0 ? crumbs[crumbs.length - 1].label : 'Accueil';
    document.title = `${lastLabel} — JODAINE AFRICA`;
  }
}