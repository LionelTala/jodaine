import { CustomerPeriodPreset } from './customer-statistics.model';

export interface CustomerPeriodOption {
  value: CustomerPeriodPreset;
  label: string;
}

export const CUSTOMER_PERIOD_OPTIONS: ReadonlyArray<CustomerPeriodOption> = [
  { value: 'ALL', label: 'Toutes les périodes' },
  { value: 'TODAY', label: "Aujourd'hui" },
  { value: 'YESTERDAY', label: 'Hier' },
  { value: 'THIS_WEEK', label: 'Cette semaine' },
  { value: 'THIS_MONTH', label: 'Ce mois' },
  { value: 'LAST_MONTH', label: 'Le mois dernier' },
  { value: 'THIS_YEAR', label: 'Cette année' },
  { value: 'CUSTOM', label: 'Période personnalisée' },
];

interface DoualaParts {
  year: number;
  month: number;
  day: number;
  weekdayShort: string;
}

function getDoualaParts(now: Date = new Date()): DoualaParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Douala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  });

  const parts = formatter.formatToParts(now);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  return {
    year: Number.parseInt(map['year'] ?? '1970', 10),
    month: Number.parseInt(map['month'] ?? '1', 10),
    day: Number.parseInt(map['day'] ?? '1', 10),
    weekdayShort: map['weekday'] ?? 'Mon',
  };
}

function formatIsoFromUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addUtcDays(year: number, month: number, day: number, deltaDays: number): Date {
  return new Date(Date.UTC(year, month - 1, day + deltaDays));
}

function daysInUtcMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function weekdayOffsetFromMonday(weekdayShort: string): number {
  switch (weekdayShort) {
    case 'Mon':
      return 0;
    case 'Tue':
      return 1;
    case 'Wed':
      return 2;
    case 'Thu':
      return 3;
    case 'Fri':
      return 4;
    case 'Sat':
      return 5;
    case 'Sun':
      return 6;
    default:
      return 0;
  }
}

export function resolvePeriodDates(
  preset: CustomerPeriodPreset,
  customFrom: string,
  customTo: string,
  now: Date = new Date(),
): { dateFrom?: string; dateTo?: string } {
  if (preset === 'ALL') {
    return {};
  }

  if (preset === 'CUSTOM') {
    return {
      dateFrom: customFrom.trim() || undefined,
      dateTo: customTo.trim() || undefined,
    };
  }

  const d = getDoualaParts(now);

  switch (preset) {
    case 'TODAY': {
      const todayIso = formatIsoFromUtcDate(addUtcDays(d.year, d.month, d.day, 0));
      return { dateFrom: todayIso, dateTo: todayIso };
    }
    case 'YESTERDAY': {
      const yIso = formatIsoFromUtcDate(addUtcDays(d.year, d.month, d.day, -1));
      return { dateFrom: yIso, dateTo: yIso };
    }
    case 'THIS_WEEK': {
      const offset = weekdayOffsetFromMonday(d.weekdayShort);
      const startIso = formatIsoFromUtcDate(addUtcDays(d.year, d.month, d.day, -offset));
      const endIso = formatIsoFromUtcDate(addUtcDays(d.year, d.month, d.day, 6 - offset));
      return { dateFrom: startIso, dateTo: endIso };
    }
    case 'THIS_MONTH': {
      const lastDay = daysInUtcMonth(d.year, d.month);
      const startIso = formatIsoFromUtcDate(addUtcDays(d.year, d.month, 1, 0));
      const endIso = formatIsoFromUtcDate(addUtcDays(d.year, d.month, lastDay, 0));
      return { dateFrom: startIso, dateTo: endIso };
    }
    case 'LAST_MONTH': {
      const prevYear = d.month === 1 ? d.year - 1 : d.year;
      const prevMonth = d.month === 1 ? 12 : d.month - 1;
      const lastDay = daysInUtcMonth(prevYear, prevMonth);
      const startIso = formatIsoFromUtcDate(addUtcDays(prevYear, prevMonth, 1, 0));
      const endIso = formatIsoFromUtcDate(addUtcDays(prevYear, prevMonth, lastDay, 0));
      return { dateFrom: startIso, dateTo: endIso };
    }
    case 'THIS_YEAR': {
      const startIso = `${d.year}-01-01`;
      const endIso = `${d.year}-12-31`;
      return { dateFrom: startIso, dateTo: endIso };
    }
  }
}

export function formatFcfaAmount(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '0 FCFA';
  const cleaned = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return '0 FCFA';

  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    return `${String(raw)} FCFA`;
  }

  const sign = match[1] === '-' ? '-' : '';
  const intPart = match[2].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fracPart = match[3] ? match[3].replace(/0+$/, '') : '';

  return fracPart
    ? `${sign}${intPart},${fracPart} FCFA`
    : `${sign}${intPart} FCFA`;
}

export function formatDoualaDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return String(iso);
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Douala',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}
