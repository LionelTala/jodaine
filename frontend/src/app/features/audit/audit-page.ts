import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { Subject, Subscription, takeUntil } from 'rxjs';
import { debounceTime } from 'rxjs/operators';

import { AuthService } from '../../core/auth/auth.service';
import {
  AuditApiService,
  AuditEntry,
  LoginAttempt,
} from '../../core/audit/audit.api';
import { PageHeaderComponent } from '../../shared/page-header';

type AuditTab = 'security' | 'login' | 'activity';
type Period = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function todayIso(): string {
  return formatIsoDate(new Date());
}

function subtractDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() - n);
  return d;
}

/**
 * Classe une action en catégorie visuelle.
 * Règles simples, extensibles :
 *   - blocked / denied / fail → rouge
 *   - success / login / logout / paid → vert
 *   - create / new → bleu
 *   - update / edit / change → jaune
 *   - sinon → gris
 */
function classifyAction(action: string | null | undefined): {
  cssClass: string;
  label: string;
} {
  const a = String(action ?? '').toLowerCase();
  if (/(block|denied|forbidden|fail|error|reject)/.test(a)) return { cssClass: 'badge--blocked', label: action ?? '' };
  if (/(success|login|logout|paid|validate)/.test(a)) return { cssClass: 'badge--success', label: action ?? '' };
  if (/(create|new|add)/.test(a)) return { cssClass: 'badge--create', label: action ?? '' };
  if (/(update|edit|change|patch)/.test(a)) return { cssClass: 'badge--update', label: action ?? '' };
  return { cssClass: 'badge--neutral', label: action ?? '—' };
}

function describeDevice(entry: AuditEntry): string {
  const ctx = entry.context;
  if (ctx && (ctx.device || ctx.browser || ctx.os)) {
    const parts = [
      ctx.device || (/(mobile|android|iphone)/i.test(entry.user_agent ?? '') ? 'Mobile' : 'Desktop'),
      ctx.browser ?? null,
      ctx.os ?? null,
    ].filter((x): x is string => Boolean(x));
    return parts.join(' · ');
  }
  // Fallback : parser le user_agent basique
  const ua = String(entry.user_agent ?? '');
  if (!ua) return '—';
  const isMobile = /(mobile|android|iphone|ipad)/i.test(ua);
  const device = isMobile ? 'Mobile' : 'Desktop';
  const browser = /(chrome)/i.test(ua)
    ? 'Chrome'
    : /(firefox)/i.test(ua)
      ? 'Firefox'
      : /(safari)/i.test(ua)
        ? 'Safari'
        : /(edge)/i.test(ua)
          ? 'Edge'
          : 'Navigateur inconnu';
  const os = /(windows)/i.test(ua)
    ? 'Windows'
    : /(android)/i.test(ua)
      ? 'Android'
      : /(iphone|ipad|ios)/i.test(ua)
        ? 'iOS'
        : /(mac os)/i.test(ua)
          ? 'macOS'
          : /(linux)/i.test(ua)
            ? 'Linux'
            : 'OS inconnu';
  return `${device} · ${browser} · ${os}`;
}

@Component({
  selector: 'app-audit-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeaderComponent],
  template: `
    <section class="audit-page">
      <app-page-header
        title="Journal d'audit"
        subtitle="Traçabilité des actions de sécurité, des tentatives de connexion et de l'activité métier."
      ></app-page-header>

      @if (!isSuperAdmin()) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Accès non autorisé</p>
          <p class="state-desc">
            Cette page est réservée aux super administrateurs.
          </p>
        </div>
      } @else {
        <!-- Filtre période -->
        <section class="filters-card">
          <div class="filters-grid">
            <div class="field">
              <label class="label" for="audit-period">Période</label>
              <select
                id="audit-period"
                class="input"
                (change)="onPeriodChange($event)"
              >
                <option value="today" [selected]="period() === 'today'">Aujourd'hui</option>
                <option value="yesterday" [selected]="period() === 'yesterday'">Hier</option>
                <option value="7d" [selected]="period() === '7d'">7 derniers jours</option>
                <option value="30d" [selected]="period() === '30d'">30 derniers jours</option>
                <option value="custom" [selected]="period() === 'custom'">Personnalisé</option>
              </select>
            </div>
            <div class="field">
              <label class="label" for="audit-from">Date début</label>
              <input
                id="audit-from"
                type="date"
                class="input"
                [value]="dateFrom()"
                (change)="onDateChange('from', $event)"
              />
            </div>
            <div class="field">
              <label class="label" for="audit-to">Date fin</label>
              <input
                id="audit-to"
                type="date"
                class="input"
                [value]="dateTo()"
                (change)="onDateChange('to', $event)"
              />
            </div>
            <div class="field">
              <label class="label" for="audit-ip">IP</label>
              <input
                id="audit-ip"
                type="text"
                class="input"
                placeholder="ex. 192.168.1.1"
                [value]="ip()"
                (input)="onIpInput($event)"
              />
            </div>
            <div class="field">
              <label class="label" for="audit-actor">Acteur</label>
              <input
                id="audit-actor"
                type="text"
                class="input"
                placeholder="username"
                [value]="actor()"
                (input)="onActorInput($event)"
              />
            </div>
            <div class="field">
              <label class="label" for="audit-search">Recherche</label>
              <input
                id="audit-search"
                type="search"
                class="input"
                placeholder="Action, détail…"
                [value]="search()"
                (input)="onSearchInput($event)"
              />
            </div>
          </div>
        </section>

        <!-- Onglets -->
        <nav class="tabs" role="tablist">
          <button
            type="button"
            class="tab"
            [class.tab--active]="activeTab() === 'security'"
            role="tab"
            [attr.aria-selected]="activeTab() === 'security'"
            (click)="setTab('security')"
          >
            Sécurité
          </button>
          <button
            type="button"
            class="tab"
            [class.tab--active]="activeTab() === 'login'"
            role="tab"
            [attr.aria-selected]="activeTab() === 'login'"
            (click)="setTab('login')"
          >
            Connexions
          </button>
          <button
            type="button"
            class="tab"
            [class.tab--active]="activeTab() === 'activity'"
            role="tab"
            [attr.aria-selected]="activeTab() === 'activity'"
            (click)="setTab('activity')"
          >
            Activité
          </button>
        </nav>

        @if (loading()) {
          <div class="state-card" role="status">
            <p class="state-title">Chargement…</p>
          </div>
        } @else if (errorMsg(); as err) {
          <div class="state-card state-card--error" role="alert">
            <p class="state-title">Impossible de charger les données</p>
            <p class="state-desc">{{ err }}</p>
          </div>
        } @else if (activeTab() === 'login') {
          @if (loginAttempts().length === 0) {
            <div class="state-card">
              <p class="state-title">Aucune tentative de connexion</p>
            </div>
          } @else {
            <div class="table-card">
              <div class="table-wrap">
                <table class="audit-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Identifiant</th>
                      <th>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of loginAttempts(); track a.id) {
                      <tr>
                        <td class="cell-nowrap">{{ formatDate(a.created_at) }}</td>
                        <td>{{ a.identifier_key || '—' }}</td>
                        <td class="cell-nowrap">{{ a.ip_address || '—' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <div class="pagination-bar">
                <span class="pagination-info">
                  {{ totalCount() }} tentative(s) · Page {{ page() }} sur {{ totalPages() }}
                </span>
                <div class="pagination-btns">
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    [disabled]="page() <= 1 || loading()"
                    (click)="goToPage(page() - 1)"
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    [disabled]="page() >= totalPages() || loading()"
                    (click)="goToPage(page() + 1)"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            </div>
          }
        } @else {
          @if (entries().length === 0) {
            <div class="state-card">
              <p class="state-title">Aucune entrée d'audit</p>
              <p class="state-desc">Aucun événement ne correspond aux filtres.</p>
            </div>
          } @else {
            <div class="table-card">
              <div class="table-wrap">
                <table class="audit-table">
                  <thead>
                    <tr>
                      <th>Date / heure</th>
                      <th>Action</th>
                      <th>Acteur</th>
                      <th>IP</th>
                      <th>Appareil</th>
                      <th>Détails</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (e of entries(); track e.id) {
                      <tr>
                        <td class="cell-nowrap">{{ formatDate(e.created_at) }}</td>
                        <td>
                          <span [class]="'badge ' + classifyAction(e.action).cssClass">
                            {{ classifyAction(e.action).label }}
                          </span>
                        </td>
                        <td>{{ actorDisplay(e) }}</td>
                        <td class="cell-nowrap">{{ e.ip_address || '—' }}</td>
                        <td>{{ describeDevice(e) }}</td>
                        <td>
                          <button
                            type="button"
                            class="btn-link"
                            (click)="toggleDetails(e.id)"
                          >
                            {{ expandedId() === e.id ? 'Masquer' : 'Voir' }}
                          </button>
                        </td>
                      </tr>
                      @if (expandedId() === e.id) {
                        <tr class="details-row">
                          <td colspan="6">
                            <pre class="details-pre">{{ prettyDetails(e) }}</pre>
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
              <div class="pagination-bar">
                <span class="pagination-info">
                  {{ totalCount() }} entrée(s) · Page {{ page() }} sur {{ totalPages() }}
                </span>
                <div class="pagination-btns">
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    [disabled]="page() <= 1 || loading()"
                    (click)="goToPage(page() - 1)"
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    class="btn-secondary btn-sm"
                    [disabled]="page() >= totalPages() || loading()"
                    (click)="goToPage(page() + 1)"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            </div>
          }
        }
      }
    </section>
  `,
  styles: [`
    .audit-page { display: flex; flex-direction: column; gap: 1.2rem; }

    .filters-card, .table-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }
    .filters-card { padding: 1rem 1.2rem; }
    .table-card { overflow: hidden; }

    .filters-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(140px, 1fr));
      gap: 0.75rem 0.9rem;
      align-items: end;
    }
    @media (max-width: 900px) { .filters-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 560px) { .filters-grid { grid-template-columns: 1fr; } }

    .field { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
    .label { font-size: 0.78rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }
    .input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.48rem 0.65rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.85rem;
    }

    .tabs {
      display: flex;
      gap: 0.25rem;
      border-bottom: 1px solid #e2e8f0;
    }
    .tab {
      padding: 0.6rem 1.1rem;
      border: none;
      background: transparent;
      color: #64748b;
      font-weight: 600;
      font-size: 0.86rem;
      cursor: pointer;
      border-bottom: 2px solid transparent;
      transition: all 0.15s ease;
    }
    .tab:hover { color: var(--jd-navy, #0a2a66); }
    .tab--active {
      color: var(--jd-navy, #0a2a66);
      border-bottom-color: var(--jd-orange, #f97316);
    }

    .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }

    .audit-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 0.84rem;
    }
    .audit-table th {
      padding: 0.72rem 0.8rem;
      background: #f8fafc;
      color: var(--jd-navy, #0a2a66);
      font-size: 0.72rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }
    .audit-table td {
      padding: 0.72rem 0.8rem;
      border-bottom: 1px solid #f1f5f9;
      color: #1e293b;
      vertical-align: top;
    }
    .cell-nowrap { white-space: nowrap; }

    .badge {
      display: inline-block;
      padding: 0.16rem 0.48rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      white-space: nowrap;
    }
    .badge--success { background: #dcfce7; color: #166534; }
    .badge--blocked { background: #fee2e2; color: #991b1b; }
    .badge--create  { background: #dbeafe; color: #1e40af; }
    .badge--update  { background: #fef9c3; color: #854d0e; }
    .badge--neutral { background: #e2e8f0; color: #475569; }

    .btn-link {
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.8rem;
      background: none;
      border: none;
      padding: 0;
      cursor: pointer;
    }
    .btn-link:hover { text-decoration: underline; }

    .details-row td { background: #f8fafc; padding: 0.75rem 1rem; }
    .details-pre {
      margin: 0;
      font-size: 0.76rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      color: #334155;
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 240px;
      overflow: auto;
    }

    .pagination-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.75rem 1rem;
      background: #f8fafc;
      flex-wrap: wrap;
      font-size: 0.84rem;
      color: #475569;
    }
    .pagination-btns { display: flex; gap: 0.5rem; }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.54rem 0.95rem;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--jd-navy, #0a2a66);
      font-weight: 600;
      font-size: 0.86rem;
      cursor: pointer;
    }
    .btn-secondary:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-sm { padding: 0.4rem 0.75rem; font-size: 0.8rem; }

    .state-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 2rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.65rem;
    }
    .state-card--error { border-color: #fecaca; background: #fffafa; }
    .state-title { margin: 0; font-weight: 700; font-size: 1rem; color: var(--jd-navy, #0a2a66); }
    .state-desc { margin: 0; max-width: 480px; font-size: 0.88rem; color: #64748b; }
  `],
})
export class AuditPageComponent implements OnInit, OnDestroy {
  private readonly auditApi = inject(AuditApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();
  private readonly searchInput$ = new Subject<void>();
  private readonly ipInput$ = new Subject<void>();
  private readonly actorInput$ = new Subject<void>();
  private readonly subs = new Subscription();

  protected readonly formatDate = formatDateTime;
  protected readonly classifyAction = classifyAction;
  protected readonly describeDevice = describeDevice;

  protected readonly isSuperAdmin = computed(() => this.auth.hasRole('SUPER_ADMIN'));

  protected readonly activeTab = signal<AuditTab>('security');
  protected readonly period = signal<Period>('today');
  protected readonly dateFrom = signal<string>(todayIso());
  protected readonly dateTo = signal<string>(todayIso());
  protected readonly ip = signal<string>('');
  protected readonly actor = signal<string>('');
  protected readonly search = signal<string>('');

  protected readonly entries = signal<AuditEntry[]>([]);
  protected readonly loginAttempts = signal<LoginAttempt[]>([]);
  protected readonly totalCount = signal<number>(0);
  protected readonly page = signal<number>(1);
  protected readonly pageSize = 20;

  protected readonly loading = signal<boolean>(false);
  protected readonly errorMsg = signal<string | null>(null);

  protected readonly expandedId = signal<number | string | null>(null);

  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalCount() / this.pageSize)),
  );

  ngOnInit(): void {
    if (!this.isSuperAdmin()) {
      return;
    }

    this.subs.add(
      this.searchInput$.pipe(debounceTime(300)).subscribe(() => this.fetch(1)),
    );
    this.subs.add(
      this.ipInput$.pipe(debounceTime(300)).subscribe(() => this.fetch(1)),
    );
    this.subs.add(
      this.actorInput$.pipe(debounceTime(300)).subscribe(() => this.fetch(1)),
    );

    this.fetch(1);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.subs.unsubscribe();
  }

  // --- Onglets ---

  protected setTab(tab: AuditTab): void {
    if (this.activeTab() === tab) return;
    this.activeTab.set(tab);
    this.expandedId.set(null);
    this.fetch(1);
  }

  // --- Période ---

  protected onPeriodChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as Period;
    this.period.set(val);
    const today = new Date();
    switch (val) {
      case 'today': {
        const t = formatIsoDate(today);
        this.dateFrom.set(t);
        this.dateTo.set(t);
        break;
      }
      case 'yesterday': {
        const y = formatIsoDate(subtractDays(today, 1));
        this.dateFrom.set(y);
        this.dateTo.set(y);
        break;
      }
      case '7d': {
        this.dateFrom.set(formatIsoDate(subtractDays(today, 6)));
        this.dateTo.set(formatIsoDate(today));
        break;
      }
      case '30d': {
        this.dateFrom.set(formatIsoDate(subtractDays(today, 29)));
        this.dateTo.set(formatIsoDate(today));
        break;
      }
      case 'custom': {
        return;
      }
    }
    this.fetch(1);
  }

  protected onDateChange(bound: 'from' | 'to', event: Event): void {
    const target = event.target as HTMLInputElement;
    if (bound === 'from') this.dateFrom.set(target.value);
    else this.dateTo.set(target.value);
    this.period.set('custom');
    this.fetch(1);
  }

  // --- Filtres texte ---

  protected onIpInput(event: Event): void {
    this.ip.set((event.target as HTMLInputElement).value);
    this.ipInput$.next();
  }

  protected onActorInput(event: Event): void {
    this.actor.set((event.target as HTMLInputElement).value);
    this.actorInput$.next();
  }

  protected onSearchInput(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.searchInput$.next();
  }

  // --- Pagination ---

  protected goToPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.totalPages()) return;
    this.fetch(targetPage);
  }

  // --- Détails expandables ---

  protected toggleDetails(id: number | string): void {
    this.expandedId.set(this.expandedId() === id ? null : id);
  }

  protected actorDisplay(e: AuditEntry): string {
    return e.actor_label || e.actor?.username || 'Système';
  }

  protected prettyDetails(e: AuditEntry): string {
    if (!e.details) return '—';
    try {
      return JSON.stringify(e.details, null, 2);
    } catch {
      return String(e.details);
    }
  }

  // --- Fetch ---

  private fetch(targetPage: number): void {
    if (!this.isSuperAdmin()) return;
    this.loading.set(true);
    this.errorMsg.set(null);
    this.page.set(targetPage);

    const tab = this.activeTab();
    const common = {
      date_from: this.dateFrom() || undefined,
      date_to: this.dateTo() || undefined,
      page: targetPage,
      page_size: this.pageSize,
    };

    if (tab === 'login') {
      this.auditApi
        .listLoginAttempts({
          ...common,
          ip: this.ip() || undefined,
          identifier: this.actor() || undefined,
        })
        .subscribe({
          next: (res) => {
            this.loginAttempts.set(res.results ?? []);
            this.entries.set([]);
            this.totalCount.set(res.count ?? 0);
            this.loading.set(false);
          },
          error: (err) => {
            this.loading.set(false);
            this.errorMsg.set(err?.message || 'Erreur lors du chargement.');
          },
        });
      return;
    }

    const params = {
      ...common,
      ip: this.ip() || undefined,
      actor: this.actor() || undefined,
      search: this.search() || undefined,
    };
    const obs =
      tab === 'security'
        ? this.auditApi.listSecurity(params)
        : this.auditApi.listActivity(params);

    obs.subscribe({
      next: (res) => {
        this.entries.set(res.results ?? []);
        this.loginAttempts.set([]);
        this.totalCount.set(res.count ?? 0);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMsg.set(err?.message || 'Erreur lors du chargement.');
      },
    });
  }
}
