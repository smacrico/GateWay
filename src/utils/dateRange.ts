export type DateRangePreset = '14d' | '28d' | '90d' | '180d' | 'custom';

export interface DateRangeSelection {
  preset: DateRangePreset;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
}

export interface ResolvedDateRange extends DateRangeSelection {
  spanDays: number;
  chartWindowDays: 14 | 28 | 90 | 180;
}

const STORAGE_KEY = 'gateway_date_range_v1';
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(val: string | null | undefined): val is string {
  return typeof val === 'string' && ISO_RE.test(val);
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function countDaysInclusive(startDate: string, endDate: string): number {
  const s = Date.parse(`${startDate}T00:00:00Z`);
  const e = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 1;
  return Math.round((e - s) / 86_400_000) + 1;
}

export function spanToChartWindowDays(spanDays: number): 14 | 28 | 90 | 180 {
  if (spanDays <= 14) return 14;
  if (spanDays <= 28) return 28;
  if (spanDays <= 90) return 90;
  return 180;
}

export function presetToDays(preset: Exclude<DateRangePreset, 'custom'>): number {
  if (preset === '14d') return 14;
  if (preset === '28d') return 28;
  if (preset === '90d') return 90;
  return 180;
}

export function computePresetRange(
  preset: Exclude<DateRangePreset, 'custom'>,
  maxDate: string
): DateRangeSelection {
  const endDate = isValidIsoDate(maxDate) ? maxDate : new Date().toISOString().slice(0, 10);
  const startDate = addDaysIso(endDate, -(presetToDays(preset) - 1));
  return { preset, startDate, endDate };
}

export function resolveDateRange(
  selection: DateRangeSelection,
  minBound: string | null,
  maxBound: string | null
): ResolvedDateRange {
  const fallbackEnd = maxBound && isValidIsoDate(maxBound)
    ? maxBound
    : new Date().toISOString().slice(0, 10);

  let startDate: string;
  let endDate: string;

  if (selection.preset !== 'custom') {
    const computed = computePresetRange(selection.preset, fallbackEnd);
    startDate = computed.startDate;
    endDate = computed.endDate;
  } else {
    startDate = isValidIsoDate(selection.startDate) ? selection.startDate : addDaysIso(fallbackEnd, -27);
    endDate = isValidIsoDate(selection.endDate) ? selection.endDate : fallbackEnd;
    if (startDate > endDate) {
      const tmp = startDate;
      startDate = endDate;
      endDate = tmp;
    }
    if (minBound && isValidIsoDate(minBound) && endDate < minBound) {
      startDate = minBound;
      endDate = fallbackEnd;
    }
  }

  const spanDays = countDaysInclusive(startDate, endDate);
  return {
    preset: selection.preset,
    startDate,
    endDate,
    spanDays,
    chartWindowDays: spanToChartWindowDays(spanDays),
  };
}

export function filterByDateRange<T>(
  items: T[],
  startDate: string,
  endDate: string,
  getDate: (item: T) => string
): T[] {
  return items.filter((item) => {
    const d = getDate(item);
    return d >= startDate && d <= endDate;
  });
}

export function filterUpToDate<T>(
  items: T[],
  endDate: string,
  getDate: (item: T) => string
): T[] {
  return items.filter((item) => getDate(item) <= endDate);
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDateRangeLabel(startDate: string, endDate: string): string {
  const fmt = (iso: string, includeYear: boolean) => {
    const [y, m, d] = iso.split('-');
    const mi = Number(m) - 1;
    const label = `${MONTH_SHORT[mi] ?? m} ${Number(d)}`;
    return includeYear ? `${label}, ${y}` : label;
  };
  const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
  if (startDate === endDate) return fmt(startDate, true);
  return `${fmt(startDate, !sameYear)} – ${fmt(endDate, true)}`;
}

export function loadSavedDateRange(): DateRangeSelection {
  const today = new Date().toISOString().slice(0, 10);
  const fallback: DateRangeSelection = {
    preset: '28d',
    startDate: addDaysIso(today, -27),
    endDate: today,
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DateRangeSelection>;
    if (
      parsed.preset === '14d' ||
      parsed.preset === '28d' ||
      parsed.preset === '90d' ||
      parsed.preset === '180d' ||
      parsed.preset === 'custom'
    ) {
      return {
        preset: parsed.preset,
        startDate: isValidIsoDate(parsed.startDate) ? parsed.startDate : fallback.startDate,
        endDate: isValidIsoDate(parsed.endDate) ? parsed.endDate : fallback.endDate,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveDateRange(selection: DateRangeSelection): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
  } catch {
    // Ignore storage quota errors
  }
}
