import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { getUserInitials } from '../../core/auth/auth.service';
import { ApiError } from '../../core/models/api-error.model';
import { NavigationService } from '../../core/navigation/navigation.service';
import {
  AuditActorOrTarget,
  AuditListQuery,
  AuditLogItem,
  PermissionsApiService,
} from '../../core/users/permissions.api';
import { PageHeaderComponent } from '../../shared/page-header';
import { UsersService } from './users.service';

export interface RenderedDetailRow {
  label: string;
  value: string;
}

@Component({
  selector: 'app-audit-history',
  imports: [RouterLink],
  template: `
    <div class="audit-page">
      <div class="audit-top">
        <div>
          <h1>{{ pageTitle() }}</h1>
          <p class="audit-subtitle">
            @if (targetUserId()) {
              Journal des actions administratives liées à ce compte.
            } @else {
              Journal chronologique des actions administratives (du plus récent au plus ancien).
            }
          </p>
        </div>
        <a routerLink="/utilisateurs" class="back-link">Retour aux utilisateurs</a>
      </div>

      @if (loading()) {
        <div class="state-card" role="status">Chargement de l'historique…</div>
      } @else if (loadError(); as errMsg) {
        <div class="state-card error-text" role="alert">{{ errMsg }}</div>
      } @else if (items().length === 0) {
        <div class="state-card">Aucune action enregistrée.</div>
      } @else {
        <div class="table-card desktop-only">
          <table class="audit-table">
            <thead>
              <tr>
                <th>Date et heure</th>
                <th>Action</th>
                <th>Acteur</th>
                <th>Cible</th>
                <th>Détails</th>
              </tr>
            </thead>
            <tbody>
              @for (entry of items(); track entry.id) {
                <tr>
                  <td class="nowrap">{{ formatDateTime(entry.created_at) }}</td>
                  <td>
                    <span class="action-badge">{{ entry.action_label || entry.action || 'Action' }}</span>
                  </td>
                  <td>
                    <div class="person-cell">
                      <span class="mini-avatar" aria-hidden="true">{{ personInitials(entry.actor) }}</span>
                      <span>{{ personLabel(entry.actor) }}</span>
                    </div>
                  </td>
                  <td>{{ personLabel(entry.target) }}</td>
                  <td>
                    @for (row of summarizeDetails(entry.details, isExpanded(entry.id)); track row.label + row.value) {
                      <div class="detail-row">
                        <strong>{{ row.label }}</strong> : <span>{{ row.value }}</span>
                      </div>
                    }
                    @if (hasMoreDetails(entry.details)) {
                      <button
                        type="button"
                        class="toggle-details-btn"
                        (click)="toggleExpand(entry.id)"
                      >
                        {{ isExpanded(entry.id) ? 'Réduire' : 'Voir plus' }}
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="mobile-list mobile-only">
          @for (entry of items(); track entry.id) {
            <article class="audit-card">
              <div class="audit-card__head">
                <span class="action-badge">{{ entry.action_label || entry.action || 'Action' }}</span>
                <span class="audit-date">{{ formatDateTime(entry.created_at) }}</span>
              </div>
              <div class="audit-card__meta">
                <div><strong>Acteur :</strong> {{ personLabel(entry.actor) }}</div>
                <div><strong>Cible :</strong> {{ personLabel(entry.target) }}</div>
              </div>
              <div class="audit-card__details">
                @for (row of summarizeDetails(entry.details, isExpanded(entry.id)); track row.label + row.value) {
                  <div class="detail-row">
                    <strong>{{ row.label }}</strong> : <span>{{ row.value }}</span>
                  </div>
                }
                @if (hasMoreDetails(entry.details)) {
                  <button
                    type="button"
                    class="toggle-details-btn"
                    (click)="toggleExpand(entry.id)"
                  >
                    {{ isExpanded(entry.id) ? 'Réduire' : 'Voir plus' }}
                  </button>
                }
              </div>
            </article>
          }
        </div>

        <nav class="pagination-bar" aria-label="Pagination de l'historique">
          <span class="pagination-info">
            Page {{ page() }} sur {{ totalPages() }} · {{ totalCount() }} entrée(s)
          </span>
          <div class="pagination-btns">
            <button
              type="button"
              class="btn-page"
              [disabled]="page() <= 1 || loading()"
              (click)="goToPage(page() - 1)"
            >
              Précédent
            </button>
            <button
              type="button"
              class="btn-page"
              [disabled]="page() >= totalPages() || loading()"
              (click)="goToPage(page() + 1)"
            >
              Suivant
            </button>
          </div>
        </nav>
      }
    </div>
  `,
  styles: [`
    .audit-page {
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }

    .audit-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .audit-top h1 {
      margin: 0;
      font-size: 1.45rem;
      font-weight: 800;
      color: var(--jd-navy);
    }

    .audit-subtitle {
      margin: 0.25rem 0 0;
      font-size: 0.88rem;
      color: var(--jd-muted);
    }

    .back-link {
      color: var(--jd-blue-light);
      text-decoration: none;
      font-size: 0.88rem;
      font-weight: 600;
    }

    .back-link:hover {
      text-decoration: underline;
    }

    .state-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 2rem 1.5rem;
      text-align: center;
      color: var(--jd-muted);
    }

    .error-text {
      color: var(--jd-danger);
    }

    .table-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      overflow-x: auto;
      box-shadow: 0 10px 26px -12px rgba(10, 42, 102, 0.1);
    }

    .audit-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
    }

    .audit-table th {
      background: #f8fafd;
      color: var(--jd-muted);
      font-size: 0.76rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 0.8rem 0.95rem;
      border-bottom: 1px solid var(--jd-border);
    }

    .audit-table td {
      padding: 0.8rem 0.95rem;
      border-bottom: 1px solid var(--jd-border);
      font-size: 0.86rem;
      vertical-align: top;
    }

    .audit-table tbody tr:hover {
      background: #f9fbff;
    }

    .audit-table tbody tr:last-child td {
      border-bottom: 0;
    }

    .nowrap {
      white-space: nowrap;
    }

    .action-badge {
      display: inline-block;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      background: rgba(11, 74, 148, 0.12);
      color: var(--jd-blue);
      font-size: 0.76rem;
      font-weight: 700;
    }

    .person-cell {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }

    .mini-avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.65rem;
      height: 1.65rem;
      border-radius: 999px;
      background: var(--jd-navy);
      color: #ffffff;
      font-size: 0.68rem;
      font-weight: 800;
      flex-shrink: 0;
    }

    .detail-row {
      margin-bottom: 0.25rem;
      font-size: 0.82rem;
      color: var(--jd-text);
    }

    .toggle-details-btn {
      margin-top: 0.35rem;
      border: 0;
      background: transparent;
      color: var(--jd-blue-light);
      font-size: 0.78rem;
      font-weight: 600;
      padding: 0;
      cursor: pointer;
    }

    .toggle-details-btn:hover {
      text-decoration: underline;
    }

    .mobile-list {
      display: flex;
      flex-direction: column;
      gap: 0.8rem;
    }

    .audit-card {
      background: var(--jd-card);
      border: 1px solid var(--jd-border);
      border-radius: 14px;
      padding: 1rem;
    }

    .audit-card__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.65rem;
      flex-wrap: wrap;
    }

    .audit-date {
      font-size: 0.78rem;
      color: var(--jd-muted);
    }

    .audit-card__meta {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      font-size: 0.84rem;
      margin-bottom: 0.6rem;
    }

    .desktop-only {
      display: block;
    }

    .mobile-only {
      display: none;
    }

    @media (max-width: 767px) {
      .desktop-only {
        display: none;
      }

      .mobile-only {
        display: flex;
      }
    }

    .pagination-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .pagination-info {
      font-size: 0.85rem;
      color: var(--jd-muted);
    }

    .pagination-btns {
      display: flex;
      gap: 0.5rem;
    }

    .btn-page {
      border: 1px solid var(--jd-border);
      border-radius: 0.5rem;
      background: var(--jd-card);
      color: var(--jd-text);
      font-weight: 600;
      font-size: 0.85rem;
      padding: 0.45rem 0.85rem;
      cursor: pointer;
    }

    .btn-page:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  `],
})
export class AuditHistoryComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissionsApi = inject(PermissionsApiService);
  private readonly usersService = inject(UsersService);
  private readonly navigation = inject(NavigationService);

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly items = signal<AuditLogItem[]>([]);
  protected readonly totalCount = signal(0);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(15);
  protected readonly targetUserId = signal<string | null>(null);
  protected readonly targetUserName = signal<string | null>(null);
  protected readonly expandedIds = signal<Set<number | string>>(new Set());

  ngOnInit(): void {
    const idParam = this.route.snapshot.paramMap.get('id');
    const qPageRaw = this.route.snapshot.queryParamMap.get('page') ?? '1';
    const parsedPage = Number.parseInt(qPageRaw, 10);
    const initialPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

    this.targetUserId.set(idParam);
    this.page.set(initialPage);

    if (idParam) {
      this.usersService.getById(idParam).subscribe({
        next: (u) => {
          const full = `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim();
          this.targetUserName.set(full.length > 0 ? full : u.username);
        },
        error: () => {
          // Nom facultatif si le chargement échoue
        },
      });
    }

    this.loadPage(initialPage, idParam ?? undefined);
  }

  protected pageTitle(): string {
    const targetName = this.targetUserName();
    if (targetName) {
      return `Historique — ${targetName}`;
    }
    if (this.targetUserId()) {
      return `Historique — Utilisateur #${this.targetUserId()}`;
    }
    return "Historique des actions administratives";
  }

  protected totalPages(): number {
    return Math.max(1, Math.ceil(this.totalCount() / this.pageSize()));
  }

  protected formatDateTime(iso: string): string {
    if (!iso) {
      return '—';
    }
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return iso;
    }
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d);
  }

  protected personLabel(person: AuditActorOrTarget | null | undefined): string {
    if (!person) {
      return 'Compte supprimé ou système';
    }
    const disp = (person.display_name ?? '').trim();
    if (disp.length > 0) {
      return disp;
    }
    return person.username ? `@${person.username}` : 'Compte supprimé ou système';
  }

  protected personInitials(person: AuditActorOrTarget | null | undefined): string {
    if (!person) {
      return 'SY';
    }
    const disp = (person.display_name ?? '').trim();
    if (disp.length > 0) {
      const parts = disp.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
      }
      return disp.slice(0, 2).toUpperCase();
    }
    return getUserInitials({ username: person.username || 'SY' });
  }

  protected isExpanded(id: number | string): boolean {
    return this.expandedIds().has(id);
  }

  protected toggleExpand(id: number | string): void {
    this.expandedIds.update((set) => {
      const next = new Set(set);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  protected hasMoreDetails(details: AuditLogItem['details']): boolean {
    return this.buildAllDetailRows(details).length > 2;
  }

  protected summarizeDetails(
    details: AuditLogItem['details'],
    expanded: boolean,
  ): RenderedDetailRow[] {
    const rows = this.buildAllDetailRows(details);
    if (rows.length === 0) {
      return [{ label: 'Détails', value: 'Aucun détail supplémentaire' }];
    }
    return expanded ? rows : rows.slice(0, 2);
  }

  protected goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) {
      return;
    }
    this.page.set(nextPage);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { page: nextPage > 1 ? nextPage : null },
      queryParamsHandling: 'merge',
    });
    this.loadPage(nextPage, this.targetUserId() ?? undefined);
  }

  private loadPage(targetPage: number, userId?: string): void {
    this.loading.set(true);
    this.loadError.set(null);

    const query: AuditListQuery = {
      page: targetPage,
      page_size: this.pageSize(),
    };
    if (userId) {
      query.user = userId;
    }

    this.permissionsApi.listAudit(query).subscribe({
      next: (res) => {
        this.items.set(res.results ?? []);
        this.totalCount.set(res.count ?? 0);
        this.page.set(res.page || targetPage);
        this.loading.set(false);
      },
      error: (err: ApiError) => {
        this.loading.set(false);
        this.loadError.set(err.message || "Impossible de charger l'historique.");
      },
    });
  }

  private buildAllDetailRows(details: AuditLogItem['details']): RenderedDetailRow[] {
    if (!details || typeof details !== 'object') {
      return [];
    }

    const rows: RenderedDetailRow[] = [];
    const safeObj = details as Record<string, unknown>;

    for (const [key, val] of Object.entries(safeObj)) {
      if (val === undefined || val === null) {
        continue;
      }

      if (typeof val === 'object' && !Array.isArray(val)) {
        const diffObj = val as Record<string, unknown>;
        if ('old' in diffObj && 'new' in diffObj) {
          rows.push({
            label: this.humanizeKey(key),
            value: `${this.formatScalar(diffObj['old'])} → ${this.formatScalar(diffObj['new'])}`,
          });
          continue;
        }
        const nestedEntries = Object.entries(diffObj).filter(
          ([, v]) => v !== undefined && v !== null,
        );
        if (nestedEntries.length > 0) {
          for (const [subKey, subVal] of nestedEntries) {
            if (subVal && typeof subVal === 'object' && !Array.isArray(subVal)) {
              const pair = subVal as Record<string, unknown>;
              if ('old' in pair && 'new' in pair) {
                rows.push({
                  label: this.humanizeKey(subKey),
                  value: `${this.formatScalar(pair['old'])} → ${this.formatScalar(pair['new'])}`,
                });
                continue;
              }
            }
            rows.push({
              label: this.humanizeKey(subKey),
              value: Array.isArray(subVal)
                ? subVal.map((x) => this.formatScalar(x)).join(', ')
                : this.formatScalar(subVal),
            });
          }
          continue;
        }
      }

      if (Array.isArray(val)) {
        rows.push({
          label: this.humanizeKey(key),
          value: val.length > 0 ? val.map((x) => this.formatScalar(x)).join(', ') : 'Aucun',
        });
        continue;
      }

      rows.push({
        label: this.humanizeKey(key),
        value: this.formatScalar(val),
      });
    }

    return rows;
  }

  private humanizeKey(key: string): string {
    switch (key) {
      case 'first_name':
        return 'Prénom';
      case 'last_name':
        return 'Nom';
      case 'email':
        return 'Adresse e-mail';
      case 'role':
        return 'Type de compte';
      case 'added':
        return 'Permissions ajoutées';
      case 'removed':
        return 'Permissions retirées';
      default:
        return key.replace(/_/g, ' ');
    }
  }

  private formatScalar(val: unknown): string {
    if (val === null || val === undefined) {
      return '—';
    }
    if (typeof val === 'boolean') {
      return val ? 'Oui' : 'Non';
    }
    if (typeof val === 'object') {
      return JSON.stringify(val);
    }
    return String(val);
  }
}