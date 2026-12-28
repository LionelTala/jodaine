import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, Subscription, takeUntil } from 'rxjs';
import { debounceTime } from 'rxjs/operators';

import { NgApexchartsModule } from 'ng-apexcharts';
import type {
  ApexAxisChartSeries,
  ApexChart,
  ApexDataLabels,
  ApexFill,
  ApexGrid,
  ApexLegend,
  ApexResponsive,
  ApexStroke,
  ApexTitleSubtitle,
  ApexTooltip,
  ApexXAxis,
} from 'ng-apexcharts';

import { AuthService } from '../../core/auth/auth.service';
import {
  FinanceApiService,
  FinanceFormat,
  FinanceGranularity,
  FinancePeriod,
  FinanceProductLine,
  FinanceSummary,
  FinancePaginated,
  FinanceEvolutionResponse,
} from '../../core/finance/finance.api';
import { Depot } from '../../core/models/depot.model';
import { environment } from '../../../environments/environment';
import { DepotService } from '../../core/services/depot.service';
import { PageHeaderComponent } from '../../shared/page-header';

function formatAmount(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || String(raw).trim() === '') return '0';
  const normalized = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) return String(raw);
  const negative = normalized.startsWith('-');
  const unsigned = normalized.replace(/^[+-]/, '');
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.');
  const digits = intPartRaw.replace(/^0+(?=\d)/, '') || '0';
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fracClean = fracPartRaw.replace(/0+$/, '');
  const prefix = negative ? '-' : '';
  return fracClean ? `${prefix}${grouped},${fracClean}` : `${prefix}${grouped}`;
}

function toNumber(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s+/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function formatPercent(raw: string | number | null | undefined): string {
  const n = toNumber(raw);
  return `${n.toFixed(2).replace('.', ',')} %`;
}

function formatQuantity(raw: string | number | null | undefined): string {
  const n = toNumber(raw);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',');
}

function fcfaNumber(v: number): string {
  return new Intl.NumberFormat('fr-FR').format(Math.round(v)) + ' FCFA';
}

const FORMAT_LABELS: Record<string, string> = {
  PACK: 'Casier',
  HALF: 'Demi-casier',
  UNIT: 'Bouteille',
};

const FORMAT_ORDER: FinanceFormat[] = ['PACK', 'HALF', 'UNIT'];

interface ByFormatRow {
  format: FinanceFormat;
  label: string;
  quantity: number;
  revenue: number;
  cost: number;
  profit: number;
  margin_percent: number;
  is_best: boolean;
  recommendation: string | null;
}

@Component({
  selector: 'app-finance-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageHeaderComponent, NgApexchartsModule],
  template: `
    <section class="finance-page">
      <app-page-header
        title="Finance"
        subtitle="Benefices, marges et evolution dans le temps."
      >
        <div actions class="header-actions">
          @if (showDepotSelector()) {
            <div class="depot-slot">
              <label for="finance-depot" class="depot-label">Depot</label>
              <select id="finance-depot" class="depot-select"
                      [value]="depotId() ?? ''" (change)="onDepotChange($event)">
                <option value="">Tous les depots (global)</option>
                @for (d of depots(); track d.id) {
                  <option [value]="d.id">{{ d.code }} - {{ d.name }}</option>
                }
              </select>
            </div>
          } @else if (!showDepotSelector() && auth.user()?.depot; as empDepot) {
            <span class="depot-badge">{{ empDepot.code }} - {{ empDepot.name }}</span>
          }
          @if (canView()) {
            <button
              type="button"
              class="btn-report"
              (click)="openFinancePdf()"
              title="Generer le rapport financier PDF"
            >
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" style="width:16px;height:16px;margin-right:6px;">
                <path d="M6 3h8a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V5a2 2 0 012-2z"
                      stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
                <path d="M8 8h4M8 11h4M8 14h2"
                      stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
              </svg>
              Rapport PDF
            </button>
          }
        </div>
      </app-page-header>

      <div class="info-banner" role="note">
        <span aria-hidden="true">i</span>
        Benefices calcules en proportionnalisant le prix d'achat au format vendu
        (casier, demi-casier, bouteille).
      </div>

      <section class="filters-card">
        <div class="filters-grid">
          <div class="field">
            <label class="label" for="finance-period">Periode</label>
            <select id="finance-period" class="select" (change)="onPeriodChange($event)">
              <option value="today" [selected]="period() === 'today'">Aujourd'hui</option>
              <option value="yesterday" [selected]="period() === 'yesterday'">Hier</option>
              <option value="this_week" [selected]="period() === 'this_week'">Cette semaine</option>
              <option value="this_month" [selected]="period() === 'this_month'">Ce mois</option>
              <option value="last_month" [selected]="period() === 'last_month'">Mois precedent</option>
              <option value="this_year" [selected]="period() === 'this_year'">Cette annee</option>
              <option value="custom" [selected]="period() === 'custom'">Personnalise</option>
            </select>
          </div>

          @if (period() === 'custom') {
            <div class="field">
              <label class="label" for="finance-from">Date debut</label>
              <input id="finance-from" type="date" class="input"
                     [value]="dateFrom()" (change)="onDateChange('from', $event)" />
            </div>
            <div class="field">
              <label class="label" for="finance-to">Date fin</label>
              <input id="finance-to" type="date" class="input"
                     [value]="dateTo()" (change)="onDateChange('to', $event)" />
            </div>
          }

          <div class="field">
            <label class="label" for="finance-granularity">Granularite</label>
            <select id="finance-granularity" class="select" (change)="onGranularityChange($event)">
              <option value="day" [selected]="granularity() === 'day'">Jour</option>
              <option value="week" [selected]="granularity() === 'week'">Semaine</option>
              <option value="month" [selected]="granularity() === 'month'">Mois</option>
            </select>
          </div>
        </div>
      </section>

      @if (loadingSummary()) {
        <div class="state-card" role="status">
          <div class="spinner" aria-hidden="true"></div>
          <p class="state-title">Chargement des donnees financieres...</p>
        </div>
      } @else if (summaryError(); as err) {
        <div class="state-card state-card--error" role="alert">
          <p class="state-title">Impossible de charger le resume financier</p>
          <p class="state-desc">{{ err }}</p>
          <button type="button" class="btn-secondary" (click)="reload()">Reessayer</button>
        </div>
      } @else if (summary(); as s) {
        <p class="period-meta">
          Periode : <strong>{{ periodLabel() }}</strong> ({{ periodRange() }})
          - Perimetre :
          <strong>{{ s.scope === 'GLOBAL' ? 'Tous les depots' : 'Depot #' + (s.depot_id ?? '-') }}</strong>
        </p>

        <div class="kpi-grid">
          <article class="kpi-card">
            <span class="kpi-label">Chiffre d'affaires</span>
            <strong class="kpi-value">{{ formatAmount(s.total_revenue) }} FCFA</strong>
          </article>
          <article class="kpi-card kpi-card--orange">
            <span class="kpi-label">Cout d'achat</span>
            <strong class="kpi-value">{{ formatAmount(s.total_cost) }} FCFA</strong>
          </article>
          <article class="kpi-card"
                   [class.kpi-card--green]="isPositive(s.total_profit)"
                   [class.kpi-card--red]="isNegative(s.total_profit)">
            <span class="kpi-label">Benefice net</span>
            <strong class="kpi-value">{{ formatAmount(s.total_profit) }} FCFA</strong>
          </article>
          <article class="kpi-card">
            <span class="kpi-label">Marge %</span>
            <strong class="kpi-value">{{ formatPercent(s.margin_percent) }}</strong>
          </article>
          <article class="kpi-card">
            <span class="kpi-label">Nombre de commandes</span>
            <strong class="kpi-value">{{ s.orders_count }}</strong>
          </article>
          <article class="kpi-card">
            <span class="kpi-label">Lignes vendues</span>
            <strong class="kpi-value">{{ s.lines_count }}</strong>
          </article>
        </div>

        <!-- GRAPHIQUE 1 : Visualisation des ventes sur la periode -->
        <section class="panel-card chart-card-full">
          <div class="panel-head">
            <div>
              <h2 class="panel-title">Visualisation des ventes sur la periode</h2>
              <span class="panel-subtitle">Chiffre d'affaires, cout et benefice par {{ granularityLabel() }}</span>
            </div>
          </div>

          @if (loadingEvolution()) {
            <div class="chart-state">
              <div class="spinner" aria-hidden="true"></div>
              <p class="state-desc">Chargement des donnees...</p>
            </div>
          } @else if (evolutionError(); as eerr) {
            <div class="chart-state chart-state--error">
              <p class="state-desc">{{ eerr }}</p>
              <button type="button" class="btn-secondary btn-sm" (click)="reloadEvolution()">Reessayer</button>
            </div>
          } @else if (hasEvolutionData()) {
            <apx-chart
              [series]="salesLineSeries()"
              [chart]="salesLineChart"
              [xaxis]="evolutionLineXAxis()"
              [stroke]="salesLineStroke"
              [fill]="salesLineFill"
              [colors]="salesLineColors"
              [dataLabels]="hideDataLabels"
              [legend]="topLegend"
              [grid]="lightGrid"
              [tooltip]="amountTooltip"
              [responsive]="chartResponsive"
            ></apx-chart>
          } @else {
            <div class="chart-state">
              <p class="state-desc">Aucune donnee sur cette periode.</p>
            </div>
          }
        </section>

        <!-- GRAPHIQUE 2 : Evolution du benefice (1 seule courbe + moyenne) -->
        <section class="panel-card chart-card-full">
          <div class="panel-head">
            <div>
              <h2 class="panel-title">Evolution du benefice</h2>
              <span class="panel-subtitle">Benefice net par {{ granularityLabel() }} et moyenne</span>
            </div>
          </div>

          @if (loadingEvolution()) {
            <div class="chart-state">
              <div class="spinner" aria-hidden="true"></div>
              <p class="state-desc">Chargement...</p>
            </div>
          } @else if (evolutionError(); as eerr) {
            <div class="chart-state chart-state--error">
              <p class="state-desc">{{ eerr }}</p>
              <button type="button" class="btn-secondary btn-sm" (click)="reloadEvolution()">Reessayer</button>
            </div>
          } @else if (hasEvolutionData()) {
            <div class="average-banner">
              <span class="average-banner__label">Benefice moyen</span>
              <strong class="average-banner__value">{{ formatAmount(averageProfit()) }} FCFA</strong>
              <span class="average-banner__unit">par {{ granularityLabel() }}</span>
            </div>

            <div class="trend-banner" [class]="trendBanner().cssClass">
              <span class="trend-icon">{{ trendBanner().icon }}</span>
              <span class="trend-text">{{ trendBanner().text }}</span>
              @if (bestDayLabel()) {
                <span class="trend-detail">Meilleur : {{ bestDayLabel() }}</span>
              }
              @if (worstDayLabel()) {
                <span class="trend-detail">Plus faible : {{ worstDayLabel() }}</span>
              }
            </div>

            <apx-chart
              [series]="profitOnlySeries()"
              [chart]="profitLineChart"
              [xaxis]="evolutionLineXAxis()"
              [yaxis]="profitLineYAxis"
              [stroke]="profitLineStroke"
              [fill]="profitLineFill"
              [colors]="profitLineColors"
              [markers]="profitLineMarkers"
              [dataLabels]="hideDataLabels"
              [legend]="topLegend"
              [grid]="profitLineGrid"
              [tooltip]="amountTooltip"
              [responsive]="chartResponsive"
            ></apx-chart>
          } @else {
            <div class="chart-state">
              <p class="state-desc">Aucune donnee sur cette periode.</p>
            </div>
          }
        </section>

        <!-- TABLEAU BENEFICE PAR FORMAT -->
        <section class="panel-card">
          <h2 class="panel-title">Benefice par format</h2>
          @if (byFormatRows().length === 0) {
            <p class="muted-text">Aucune vente sur cette periode.</p>
          } @else {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Format</th>
                    <th class="col-num">Quantite</th>
                    <th class="col-num">CA</th>
                    <th class="col-num">Cout</th>
                    <th class="col-num">Benefice</th>
                    <th class="col-num">Marge %</th>
                    <th>Recommandation</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of byFormatRows(); track row.format) {
                    <tr [class.row--best]="row.is_best">
                      <td class="cell-name">
                        {{ row.label }}
                        @if (row.is_best) {
                          <span class="badge badge--best">Le plus rentable</span>
                        }
                      </td>
                      <td class="col-num">{{ formatQuantity(row.quantity) }}</td>
                      <td class="col-num">{{ formatAmount(row.revenue) }} FCFA</td>
                      <td class="col-num">{{ formatAmount(row.cost) }} FCFA</td>
                      <td class="col-num cell-strong" [class.cell-neg]="row.profit < 0">
                        {{ formatAmount(row.profit) }} FCFA
                      </td>
                      <td class="col-num cell-strong">{{ formatPercent(row.margin_percent) }}</td>
                      <td class="cell-note">{{ row.recommendation || '-' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>

        <!-- TOP 10 PRODUITS -->
        <section class="panel-card">
          <h2 class="panel-title">Top 10 produits par benefice</h2>
          @if (!s.top_products || s.top_products.length === 0) {
            <p class="muted-text">Aucun produit vendu sur cette periode.</p>
          } @else {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Marque</th>
                    <th class="col-num">Quantite</th>
                    <th class="col-num">CA</th>
                    <th class="col-num">Cout</th>
                    <th class="col-num">Benefice</th>
                    <th class="col-num">Marge %</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of s.top_products; track p.product_id) {
                    <tr>
                      <td class="cell-name">
                        {{ p.name }}
                        @if (p.reference) {
                          <span class="cell-mono">({{ p.reference }})</span>
                        }
                      </td>
                      <td>{{ p.brand || '-' }}</td>
                      <td class="col-num">{{ formatQuantity(p.quantity_sold) }}</td>
                      <td class="col-num">{{ formatAmount(p.revenue) }} FCFA</td>
                      <td class="col-num">{{ formatAmount(p.cost) }} FCFA</td>
                      <td class="col-num cell-strong" [class.cell-neg]="isNegative(p.profit)">
                        {{ formatAmount(p.profit) }} FCFA
                      </td>
                      <td class="col-num cell-strong">{{ formatPercent(p.margin_percent) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      }

      <!-- DETAIL PAR PRODUIT -->
      <section class="panel-card">
        <div class="panel-head">
          <h2 class="panel-title">Detail par produit</h2>
          <div class="search-inline">
            <input type="search" class="input" placeholder="Rechercher un produit..."
                   [value]="searchQuery()" (input)="onSearchInput($event)" />
          </div>
        </div>

        @if (loadingProducts()) {
          <div class="state-card" role="status">
            <div class="spinner" aria-hidden="true"></div>
            <p class="state-title">Chargement du detail par produit...</p>
          </div>
        } @else if (productsError(); as perr) {
          <div class="state-card state-card--error" role="alert">
            <p class="state-title">Impossible de charger le detail par produit</p>
            <p class="state-desc">{{ perr }}</p>
          </div>
        } @else if (products().length === 0) {
          <p class="muted-text">Aucun produit ne correspond a votre recherche.</p>
        } @else {
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Produit</th>
                  <th>Marque</th>
                  <th class="col-num">Quantite</th>
                  <th class="col-num">CA</th>
                  <th class="col-num">Cout</th>
                  <th class="col-num">Benefice</th>
                  <th class="col-num">Marge %</th>
                </tr>
              </thead>
              <tbody>
                @for (p of products(); track p.product_id) {
                  <tr>
                    <td class="cell-name">
                      {{ p.name }}
                      @if (p.reference) {
                        <span class="cell-mono">({{ p.reference }})</span>
                      }
                    </td>
                    <td>{{ p.brand || '-' }}</td>
                    <td class="col-num">{{ formatQuantity(p.quantity_sold) }}</td>
                    <td class="col-num">{{ formatAmount(p.revenue) }} FCFA</td>
                    <td class="col-num">{{ formatAmount(p.cost) }} FCFA</td>
                    <td class="col-num cell-strong" [class.cell-neg]="isNegative(p.profit)">
                      {{ formatAmount(p.profit) }} FCFA
                    </td>
                    <td class="col-num cell-strong">{{ formatPercent(p.margin_percent) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="pagination-bar">
            <span class="pagination-info">
              {{ productsTotal() }} produit(s) - Page {{ productsPage() }} sur {{ productsTotalPages() }}
            </span>
            <div class="pagination-btns">
              <button type="button" class="btn-secondary btn-sm"
                      [disabled]="productsPage() <= 1 || loadingProducts()"
                      (click)="goToProductsPage(productsPage() - 1)">Precedent</button>
              <button type="button" class="btn-secondary btn-sm"
                      [disabled]="productsPage() >= productsTotalPages() || loadingProducts()"
                      (click)="goToProductsPage(productsPage() + 1)">Suivant</button>
            </div>
          </div>
        }
      </section>
    </section>
  `,
  styles: [`
    .finance-page { display: flex; flex-direction: column; gap: 1.5rem; }
    .btn-report {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 0.55rem 0.95rem; border-radius: 8px;
      border: 1px solid #0d47a1; background: #0d47a1;
      color: #ffffff; font-weight: 600; font-size: 0.86rem;
      cursor: pointer; transition: background-color 0.15s ease;
    }
    .btn-report:hover { background: #0a3a7d; }
    .btn-report:disabled { opacity: 0.5; cursor: not-allowed; }
    .header-actions { display: flex; align-items: flex-end; gap: 0.6rem; flex-wrap: wrap; }
    .depot-slot { display: flex; flex-direction: column; gap: 0.25rem; min-width: 14rem; }
    .depot-label { font-size: 0.75rem; font-weight: 600; color: var(--jd-muted, #5b6b82); }
    .depot-select {
      border: 1px solid var(--jd-border, #e3e8f0); border-radius: 8px; background: #ffffff;
      color: var(--jd-text, #1f2a44); padding: 0.45rem 0.7rem; font-size: 0.86rem;
      font-family: inherit; cursor: pointer;
    }
    .depot-badge {
      display: inline-flex; align-items: center; padding: 0.42rem 0.65rem; border-radius: 8px;
      background: var(--jd-bg, #f4f7fc); border: 1px solid var(--jd-border, #e3e8f0);
      font-size: 0.82rem; font-weight: 600; color: var(--jd-navy, #0a2a66); white-space: nowrap;
    }
    .info-banner {
      display: flex; align-items: center; gap: 0.55rem; padding: 0.7rem 1rem;
      background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 10px;
      color: #1e40af; font-size: 0.85rem;
    }
    .filters-card, .panel-card {
      background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;
      padding: 1.25rem; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
    }
    .panel-card { display: flex; flex-direction: column; gap: 0.85rem; }
    .chart-card-full { min-height: 480px; }
    .panel-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 0.75rem; flex-wrap: wrap; }
    .panel-title { margin: 0; font-size: 1rem; font-weight: 700; color: var(--jd-navy, #0a2a66); }
    .panel-subtitle { font-size: 0.82rem; color: #64748b; }
    .filters-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.85rem; }
    @media (max-width: 900px) { .filters-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 600px) { .filters-grid { grid-template-columns: 1fr; } }
    .field { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
    .label { font-size: 0.8rem; font-weight: 600; color: var(--jd-navy, #0a2a66); }
    .input, .select {
      width: 100%; box-sizing: border-box; padding: 0.5rem 0.7rem; border: 1px solid #cbd5e1;
      border-radius: 8px; background: #ffffff; color: #0f172a; font-size: 0.86rem; font-family: inherit;
    }
    .period-meta { margin: 0; font-size: 0.85rem; color: #64748b; }
    .kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.9rem; }
    @media (max-width: 1100px) { .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (max-width: 600px) { .kpi-grid { grid-template-columns: 1fr; } }
    .kpi-card {
      background: #ffffff; border: 1px solid #e2e8f0;
      border-top: 3px solid var(--jd-navy, #0a2a66); border-radius: 10px;
      padding: 1rem 1.15rem; display: flex; flex-direction: column; gap: 0.35rem;
      box-shadow: 0 1px 3px rgba(10, 42, 102, 0.04);
    }
    .kpi-card--green { border-top-color: #10b981; }
    .kpi-card--orange { border-top-color: #f97316; }
    .kpi-card--red { border-top-color: #ef4444; }
    .kpi-label { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; color: #475569; }
    .kpi-value { font-size: 1.5rem; font-weight: 700; color: var(--jd-navy, #0a2a66); line-height: 1.15; word-break: break-word; }
    .average-banner {
      display: flex; align-items: baseline; gap: 0.6rem; flex-wrap: wrap;
      padding: 0.75rem 1.1rem; border-radius: 10px;
      background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46;
    }
    .average-banner__label { font-size: 0.78rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.85; }
    .average-banner__value { font-size: 1.3rem; font-weight: 700; }
    .average-banner__unit { font-size: 0.82rem; opacity: 0.8; }
    .trend-banner {
      display: flex; align-items: center; gap: 0.7rem; flex-wrap: wrap;
      padding: 0.8rem 1.1rem; border-radius: 10px; font-size: 0.88rem; border: 1px solid;
    }
    .trend-banner.trend-banner--up { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
    .trend-banner.trend-banner--down { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
    .trend-banner.trend-banner--stable { background: #f1f5f9; border-color: #cbd5e1; color: #475569; }
    .trend-icon {
      display: inline-flex; align-items: center; justify-content: center;
      width: 1.5rem; height: 1.5rem; border-radius: 999px;
      background: currentColor; color: #fff; font-weight: 700; font-size: 0.8rem;
    }
    .trend-text { font-weight: 700; }
    .trend-detail { font-size: 0.82rem; opacity: 0.85; }
    .chart-state {
      display: flex; flex-direction: column; align-items: center; gap: 0.5rem;
      padding: 2rem 1rem; text-align: center;
    }
    .chart-state--error { color: #991b1b; }
    .table-wrap { overflow-x: auto; }
    .data-table { width: 100%; border-collapse: collapse; text-align: left; font-size: 0.86rem; }
    .data-table th {
      padding: 0.7rem 0.75rem; background: #f8fafc;
      color: var(--jd-navy, #0a2a66); font-size: 0.76rem;
      text-transform: uppercase; letter-spacing: 0.04em;
      border-bottom: 1px solid #e2e8f0; white-space: nowrap;
    }
    .data-table td { padding: 0.72rem 0.75rem; border-bottom: 1px solid #f1f5f9; color: #1e293b; vertical-align: middle; }
    .row--best { background: #f0fdf4; }
    .row--best td { font-weight: 600; }
    .cell-name { font-weight: 700; color: #0f172a; }
    .cell-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.78rem; color: #64748b; margin-left: 0.35rem; }
    .cell-strong { font-weight: 700; color: var(--jd-navy, #0a2a66); }
    .cell-neg { color: #ef4444; }
    .cell-note { font-size: 0.78rem; color: #64748b; }
    .col-num { text-align: right; }
    .badge { display: inline-block; padding: 0.2rem 0.5rem; border-radius: 999px; font-size: 0.72rem; font-weight: 700; }
    .badge--best { background: #fef3c7; color: #92400e; margin-left: 0.5rem; }
    .search-inline { min-width: 240px; }
    .search-inline .input { padding: 0.4rem 0.65rem; font-size: 0.82rem; }
    .pagination-bar {
      display: flex; align-items: center; justify-content: space-between;
      gap: 0.75rem; padding: 0.6rem 0.85rem; background: #f8fafc;
      flex-wrap: wrap; font-size: 0.84rem; color: #475569;
    }
    .pagination-btns { display: flex; gap: 0.5rem; }
    .btn-secondary {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 0.54rem 0.95rem; border-radius: 8px;
      border: 1px solid #cbd5e1; background: #ffffff;
      color: var(--jd-navy, #0a2a66); font-weight: 600; font-size: 0.86rem; cursor: pointer;
    }
    .btn-secondary:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-sm { padding: 0.4rem 0.75rem; font-size: 0.8rem; }
    .muted-text { margin: 0; font-size: 0.86rem; color: #64748b; }
    .state-card {
      background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;
      padding: 2rem 1.5rem; text-align: center;
      display: flex; flex-direction: column; align-items: center; gap: 0.65rem;
    }
    .state-card--error { border-color: #fecaca; background: #fffafa; }
    .state-title { margin: 0; font-weight: 700; font-size: 1rem; color: var(--jd-navy, #0a2a66); }
    .state-desc { margin: 0; max-width: 480px; font-size: 0.88rem; color: #64748b; }
    .spinner {
      width: 22px; height: 22px;
      border: 2.5px solid #e2e8f0; border-top-color: var(--jd-orange, #f97316);
      border-radius: 999px; animation: spin 0.75s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
  `],
})
export class FinancePageComponent implements OnInit, OnDestroy {
  private readonly financeApi = inject(FinanceApiService);
  private readonly depotService = inject(DepotService);
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroy$ = new Subject<void>();
  private readonly searchInput$ = new Subject<string>();
  private readonly subs = new Subscription();

  protected readonly formatAmount = formatAmount;
  protected readonly formatPercent = formatPercent;
  protected readonly formatQuantity = formatQuantity;

  protected readonly canView = computed(() => this.auth.hasRole('SUPER_ADMIN', 'ADMIN'));

  protected readonly showDepotSelector = computed(() => {
    const u = this.auth.user();
    return Boolean(u && (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'));
  });

  protected readonly depotId = signal<number | null>(null);
  protected readonly depots = signal<Depot[]>([]);

  protected readonly period = signal<FinancePeriod>('today');
  protected readonly granularity = signal<FinanceGranularity>('day');
  protected readonly dateFrom = signal<string>('');
  protected readonly dateTo = signal<string>('');

  protected readonly summary = signal<FinanceSummary | null>(null);
  protected readonly loadingSummary = signal<boolean>(false);
  protected readonly summaryError = signal<string | null>(null);

  protected readonly evolution = signal<FinanceEvolutionResponse | null>(null);
  protected readonly loadingEvolution = signal<boolean>(false);
  protected readonly evolutionError = signal<string | null>(null);

  protected readonly products = signal<FinanceProductLine[]>([]);
  protected readonly productsTotal = signal<number>(0);
  protected readonly productsPage = signal<number>(1);
  protected readonly productsPageSize = 20;
  protected readonly loadingProducts = signal<boolean>(false);
  protected readonly productsError = signal<string | null>(null);
  protected readonly searchQuery = signal<string>('');

  protected readonly productsTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.productsTotal() / this.productsPageSize)),
  );

  protected readonly byFormatRows = computed<ByFormatRow[]>(() => {
    const s = this.summary();
    const map = s?.by_format;
    if (! map) return [];
    const rows: ByFormatRow[] = [];
    for (const fmt of FORMAT_ORDER) {
      const info = map[fmt];
      if (! info) continue;
      rows.push({
        format: fmt,
        label: FORMAT_LABELS[fmt] ?? fmt,
        quantity: toNumber(info.quantity),
        revenue: toNumber(info.revenue),
        cost: toNumber(info.cost),
        profit: toNumber(info.profit),
        margin_percent: toNumber(info.margin_percent),
        is_best: Boolean(info.is_best),
        recommendation: info.recommendation ?? null,
      });
    }
    return rows;
  });

  protected readonly periodLabel = computed<string>(() => {
    const s = this.summary();
    if (! s) return '';
    if (typeof s.period === 'string') return s.period;
    return s.period?.label ?? s.period?.code ?? '';
  });

  protected readonly periodRange = computed<string>(() => {
    const s = this.summary();
    if (! s || typeof s.period === 'string') return '';
    const from = s.period?.date_from ?? '';
    const to = s.period?.date_to ?? '';
    if (! from && ! to) return '';
    return `${from} -> ${to}`;
  });

  protected readonly granularityLabel = computed<string>(() => {
    const g = this.granularity();
    return g === 'day' ? 'jour' : g === 'week' ? 'semaine' : 'mois';
  });

  protected readonly hasEvolutionData = computed<boolean>(() => {
    const e = this.evolution();
    return Boolean(e && Array.isArray(e.series) && e.series.length > 0);
  });

  /** Moyenne du benefice par point (jour/semaine/mois) */
  protected readonly averageProfit = computed<number>(() => {
    const e = this.evolution();
    const avg = (e as { trend?: { average_profit?: number | string } } | null)?.trend?.average_profit;
    return toNumber(avg);
  });

  protected readonly trendBanner = computed<{ text: string; cssClass: string; icon: string }>(() => {
    const e = this.evolution();
    if (! e) return { text: '', cssClass: 'trend-banner--stable', icon: '=' };
    const dir = String(e.trend?.profit_direction ?? 'stable');
    const pct = toNumber(e.trend?.profit_change_percent);
    if (dir === 'up') {
      return {
        text: `En hausse de ${pct.toFixed(2).replace('.', ',')} % vs periode precedente`,
        cssClass: 'trend-banner--up',
        icon: '+',
      };
    }
    if (dir === 'down') {
      return {
        text: `En baisse de ${Math.abs(pct).toFixed(2).replace('.', ',')} % vs periode precedente`,
        cssClass: 'trend-banner--down',
        icon: '-',
      };
    }
    return { text: 'Stable', cssClass: 'trend-banner--stable', icon: '=' };
  });

  protected readonly bestDayLabel = computed<string | null>(() => {
    const b = this.evolution()?.trend?.best_day;
    if (! b || ! b.date) return null;
    return `${this.formatEvolutionDate(b.date)} (${formatAmount(b.profit)} FCFA)`;
  });

  protected readonly worstDayLabel = computed<string | null>(() => {
    const w = this.evolution()?.trend?.worst_day;
    if (! w || ! w.date) return null;
    return `${this.formatEvolutionDate(w.date)} (${formatAmount(w.profit)} FCFA)`;
  });

  // ==================== OPTIONS COMMUNES APEXCHARTS ====================

  protected readonly hideDataLabels: ApexDataLabels = { enabled: false };

  protected readonly topLegend: ApexLegend = {
    position: 'top', horizontalAlign: 'left', fontSize: '12px',
  };

  protected readonly amountTooltip: ApexTooltip = {
    y: { formatter: (val: number) => fcfaNumber(val) },
  };

  protected readonly lightGrid: ApexGrid = {
    borderColor: '#e2e8f0',
    strokeDashArray: 4,
    yaxis: { lines: { show: true } },
    xaxis: { lines: { show: false } },
  };

  protected readonly chartResponsive: ApexResponsive[] = [
    { breakpoint: 900, options: { chart: { height: 300 }, legend: { position: 'bottom' } } },
  ];

  // ==================== GRAPHIQUE 1 : VENTES (CA + COUT + BENEFICE) ====================

  protected readonly salesLineChart: ApexChart = {
    type: 'line', height: 400, toolbar: { show: false }, animations: { enabled: true },
  };

  protected readonly salesLineStroke: ApexStroke = {
    curve: 'smooth', width: [3, 3, 3],
  };

  protected readonly salesLineFill: ApexFill = {
    type: ['solid', 'solid', 'gradient'],
    gradient: { opacityFrom: 0.4, opacityTo: 0.05 },
  };

  protected readonly salesLineColors: string[] = ['#1d4ed8', '#dc2626', '#059669'];

  protected readonly salesLineSeries = computed<ApexAxisChartSeries>(() => {
    const pts = this.evolution()?.series ?? [];
    return [
      { name: "Chiffre d'affaires", data: pts.map((p) => toNumber(p.revenue)) },
      { name: "Cout d'achat", data: pts.map((p) => toNumber(p.cost)) },
      { name: 'Benefice', data: pts.map((p) => toNumber(p.profit)) },
    ];
  });

  protected readonly evolutionLineXAxis = computed<ApexXAxis>(() => ({
    categories: (this.evolution()?.series ?? []).map((p) => this.formatEvolutionDate(p.date)),
  }));

  // ==================== GRAPHIQUE 2 : BENEFICE UNIQUEMENT + MOYENNE ====================

  protected readonly profitLineChart: ApexChart = {
    type: 'line', height: 350, toolbar: { show: false }, animations: { enabled: true },
  };

  protected readonly profitLineStroke: ApexStroke = {
    curve: 'smooth', width: [4, 2], dashArray: [0, 5],
  };

  protected readonly profitLineFill: ApexFill = {
    type: ['solid', 'solid'],
    opacity: [1, 1],
  };

  protected readonly profitLineColors: string[] = ['#059669', '#f97316'];

  protected readonly profitLineMarkers = {
    size: 5,
    colors: ['#059669'],
    strokeColors: '#fff',
    strokeWidth: 2,
    hover: { size: 7 },
  };

  protected readonly profitLineGrid: ApexGrid = {
    borderColor: '#cbd5e1',
    strokeDashArray: 3,
    yaxis: { lines: { show: true } },
    xaxis: { lines: { show: false } },
  };

  protected readonly profitLineYAxis = {
    labels: {
      formatter: (val: number) => new Intl.NumberFormat('fr-FR').format(Math.round(val)),
      style: { fontSize: '12px', colors: '#475569' },
    },
  };

  protected readonly profitOnlySeries = computed<ApexAxisChartSeries>(() => {
    const pts = this.evolution()?.series ?? [];
    const avg = this.averageProfit();
    const profitData = pts.map((p) => toNumber(p.profit));
    const avgLine = pts.map(() => avg);
    return [
      { name: 'Benefice', data: profitData },
      { name: 'Moyenne', data: avgLine },
    ];
  });

  // ==================== LIFECYCLE ====================

  ngOnInit(): void {
    if (this.showDepotSelector()) {
      this.depotService.list({ page: 1, page_size: 100 }).subscribe({
        next: (res) => this.depots.set(res.results ?? []),
        error: () => this.depots.set([]),
      });
    }

    this.subs.add(
      this.searchInput$.pipe(debounceTime(300)).subscribe(() => {
        this.loadProducts(1);
      }),
    );

    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe((params) => {
      const qDepotRaw = params.get('depot');
      const qDepot = qDepotRaw ? Number.parseInt(qDepotRaw, 10) : NaN;
      const nextDepotId = Number.isFinite(qDepot) && qDepot > 0 ? qDepot : null;
      this.depotId.set(nextDepotId);

      const qPeriodRaw = params.get('period') as FinancePeriod | null;
      const allowed: FinancePeriod[] = [
        'today', 'yesterday', 'this_week', 'this_month',
        'last_month', 'this_year', 'custom',
      ];
      const nextPeriod: FinancePeriod = qPeriodRaw && allowed.includes(qPeriodRaw) ? qPeriodRaw : 'today';
      this.period.set(nextPeriod);

      if (nextPeriod === 'custom') {
        this.dateFrom.set(params.get('date_from') ?? '');
        this.dateTo.set(params.get('date_to') ?? '');
      }

      const qGranRaw = params.get('granularity') as FinanceGranularity | null;
      const allowedG: FinanceGranularity[] = ['day', 'week', 'month'];
      this.granularity.set(qGranRaw && allowedG.includes(qGranRaw) ? qGranRaw : 'day');

      this.loadSummary();
      this.loadProducts(1);
      this.loadEvolution();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.subs.unsubscribe();
  }

  // ==================== EVENEMENTS ====================

  protected openFinancePdf(): void {
    const params = new URLSearchParams();
    if (this.period() !== 'today') params.set('period', this.period());
    if (this.period() === 'custom') {
      if (this.dateFrom()) params.set('date_from', this.dateFrom());
      if (this.dateTo()) params.set('date_to', this.dateTo());
    }
    if (this.depotId() !== null) params.set('depot', String(this.depotId()));
    const qs = params.toString();
    const base = (environment as any).apiUrl || `${window.location.origin}/api/v1`;
    const url = `${base}/finance/report/pdf${qs ? '?' + qs : ''}`;
    window.open(url, '_blank', 'noopener');
  }

  protected onDepotChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const raw = select.value;
    const next = raw ? Number.parseInt(raw, 10) : null;
    const valid = next !== null && Number.isFinite(next) && next > 0 ? next : null;
    this.depotId.set(valid);
    void this.router.navigate([], {
      relativeTo: this.route, queryParams: { depot: valid }, queryParamsHandling: 'merge',
    });
  }

  protected onGranularityChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as FinanceGranularity;
    this.granularity.set(val);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { granularity: val === 'day' ? null : val },
      queryParamsHandling: 'merge',
    });
  }

  protected onPeriodChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as FinancePeriod;
    this.period.set(val);
    const queryParams: Record<string, string | number | null> = {
      period: val === 'today' ? null : val,
    };
    if (val !== 'custom') {
      queryParams['date_from'] = null;
      queryParams['date_to'] = null;
    }
    void this.router.navigate([], {
      relativeTo: this.route, queryParams, queryParamsHandling: 'merge',
    });
  }

  protected onDateChange(bound: 'from' | 'to', event: Event): void {
    const val = (event.target as HTMLInputElement).value || '';
    if (bound === 'from') this.dateFrom.set(val);
    else this.dateTo.set(val);
    if (this.period() !== 'custom') return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        period: 'custom',
        date_from: this.dateFrom() || null,
        date_to: this.dateTo() || null,
      },
      queryParamsHandling: 'merge',
    });
  }

  protected onSearchInput(event: Event): void {
    this.searchQuery.set((event.target as HTMLInputElement).value);
    this.searchInput$.next(this.searchQuery());
  }

  protected goToProductsPage(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.productsTotalPages()) return;
    this.loadProducts(targetPage);
  }

  protected reload(): void {
    this.loadSummary();
    this.loadProducts(this.productsPage());
    this.loadEvolution();
  }

  protected reloadEvolution(): void {
    this.loadEvolution();
  }

  protected isPositive(v: string | number | null | undefined): boolean {
    return toNumber(v) > 0;
  }

  protected isNegative(v: string | number | null | undefined): boolean {
    return toNumber(v) < 0;
  }

  // ==================== CHARGEMENT ====================

  private periodQuery(): { period?: FinancePeriod; date_from?: string; date_to?: string } {
    if (this.period() === 'custom') {
      return { period: 'custom', date_from: this.dateFrom(), date_to: this.dateTo() };
    }
    return { period: this.period() };
  }

  private loadSummary(): void {
    this.loadingSummary.set(true);
    this.summaryError.set(null);
    const pq = this.periodQuery();
    this.financeApi.getSummary({
      period: pq.period, date_from: pq.date_from, date_to: pq.date_to, depot: this.depotId(),
    }).subscribe({
      next: (res) => { this.summary.set(res); this.loadingSummary.set(false); },
      error: (err) => {
        this.summary.set(null);
        this.loadingSummary.set(false);
        this.summaryError.set(err?.message || 'Erreur lors du chargement du resume.');
      },
    });
  }

  private loadProducts(targetPage: number): void {
    this.loadingProducts.set(true);
    this.productsError.set(null);
    this.productsPage.set(targetPage);
    const pq = this.periodQuery();
    this.financeApi.getByProduct({
      period: pq.period, date_from: pq.date_from, date_to: pq.date_to,
      depot: this.depotId(), search: this.searchQuery().trim(),
      page: targetPage, page_size: this.productsPageSize,
    }).subscribe({
      next: (res: FinancePaginated<FinanceProductLine>) => {
        this.products.set(res.results ?? []);
        this.productsTotal.set(res.count ?? 0);
        this.loadingProducts.set(false);
      },
      error: (err) => {
        this.products.set([]); this.productsTotal.set(0);
        this.loadingProducts.set(false);
        this.productsError.set(err?.message || 'Erreur lors du chargement du detail.');
      },
    });
  }

  private loadEvolution(): void {
    this.loadingEvolution.set(true);
    this.evolutionError.set(null);
    const pq = this.periodQuery();
    this.financeApi.getEvolution({
      period: pq.period, date_from: pq.date_from, date_to: pq.date_to,
      granularity: this.granularity(), depot: this.depotId(),
    }).subscribe({
      next: (res) => { this.evolution.set(res); this.loadingEvolution.set(false); },
      error: (err) => {
        this.evolution.set(null);
        this.loadingEvolution.set(false);
        this.evolutionError.set(err?.message || "Erreur lors du chargement de l'evolution.");
      },
    });
  }

  private formatEvolutionDate(raw: string | null | undefined): string {
    const s = String(raw ?? '');
    const g = this.granularity();
    if (g === 'day') {
      const parts = s.split('-');
      return parts.length === 3 ? `${parts[2]}/${parts[1]}` : s;
    }
    if (g === 'week') {
      const m = s.match(/^(\d{4})-W(\d{2})$/);
      if (m) {
        const year = Number(m[1]);
        const week = Number(m[2]);
        const firstMonday = new Date(year, 0, 4);
        const day = firstMonday.getDay() || 7;
        const sow = new Date(firstMonday);
        sow.setDate(firstMonday.getDate() - day + 1 + (week - 1) * 7);
        const dd = String(sow.getDate()).padStart(2, '0');
        const mm = String(sow.getMonth() + 1).padStart(2, '0');
        return `Sem. du ${dd}/${mm}`;
      }
      return s;
    }
    if (g === 'month') {
      const m = s.match(/^(\d{4})-(\d{2})$/);
      if (m) {
        const d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
        return new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' })
          .format(d).replace('.', '');
      }
      return s;
    }
    return s;
  }
}