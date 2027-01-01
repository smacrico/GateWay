import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { HrvPoint } from './HrvBaselineChart';
import { formatShortDate, useChartTheme } from './useChartTheme';
import type { JournalEntry } from '../utils/journalMeta';
import { formatJournalTagLabel, getJournalMarkerColor } from '../utils/journalMeta';

type WindowOption = 14 | 28 | 90 | 180;
type TrendMode = 'trend' | 'stability' | 'patterns';

interface HrvTrendsChartProps {
  data: HrvPoint[];
  globalWindowDays?: WindowOption;
  journalByDate?: Map<string, JournalEntry>;
  onSelectDate?: (date: string) => void;
}

interface EnrichedTrendPoint {
  date: string;
  nightlyMs: number | null;
  avg7dMs: number | null;
  mean28Ms: number | null;
  high5mMs: number | null;
  deltaMs: number | null;
  cv7Pct: number | null;
  statusKey: 'balanced' | 'unbalanced' | 'low' | 'poor' | 'warmup';
  statusLabel: string;
  journalEntry: JournalEntry | undefined;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ORDERED_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function normalizeStatus(point: HrvPoint): {
  key: EnrichedTrendPoint['statusKey'];
  label: string;
} {
  const raw = (point.garminStatus ?? '').toUpperCase();
  if (raw === 'BALANCED') return { key: 'balanced', label: 'Balanced' };
  if (raw === 'UNBALANCED') return { key: 'unbalanced', label: 'Unbalanced' };
  if (raw === 'LOW') return { key: 'low', label: 'Low' };
  if (raw === 'POOR') return { key: 'poor', label: 'Poor' };

  if (point.zScore === null) {
    return { key: 'warmup', label: point.confidence === 'warm_up' ? 'Warm-up' : 'Pending' };
  }
  if (point.zScore <= -1.0) return { key: 'poor', label: 'Low / Strained' };
  if (point.zScore < -0.5) return { key: 'unbalanced', label: 'Unbalanced' };
  if (point.zScore <= 0.5) return { key: 'balanced', label: 'Balanced' };
  return { key: 'balanced', label: 'Balanced (High)' };
}

function TrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: EnrichedTrendPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;

  return (
    <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0E1621]/95 px-3 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[205px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-mono font-medium text-slate-900 dark:text-slate-100">{p.date}</span>
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">{p.statusLabel}</span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums text-[11px]">
        <span className="text-slate-500 dark:text-slate-400">Nightly RMSSD</span>
        <span className="text-right text-slate-900 dark:text-slate-100">
          {p.nightlyMs !== null ? `${p.nightlyMs.toFixed(0)} ms` : '—'}
        </span>
        <span className="text-slate-500 dark:text-slate-400">7-day Avg</span>
        <span className="text-right text-teal-700 dark:text-teal-400 font-semibold">
          {p.avg7dMs !== null ? `${p.avg7dMs.toFixed(1)} ms` : '—'}
        </span>
        <span className="text-slate-500 dark:text-slate-400">28-day Mean</span>
        <span className="text-right text-slate-700 dark:text-slate-300">
          {p.mean28Ms !== null ? `${p.mean28Ms.toFixed(1)} ms` : '—'}
        </span>
        <span className="text-slate-500 dark:text-slate-400">5m Peak</span>
        <span className="text-right text-sky-700 dark:text-sky-400">
          {p.high5mMs !== null ? `${p.high5mMs.toFixed(0)} ms` : '—'}
        </span>
        <span className="text-slate-500 dark:text-slate-400">7d CV%</span>
        <span className="text-right text-slate-700 dark:text-slate-300">
          {p.cv7Pct !== null ? `${p.cv7Pct.toFixed(1)}%` : '—'}
        </span>
        <span className="text-slate-500 dark:text-slate-400">Day Shift</span>
        <span className="text-right text-slate-700 dark:text-slate-300">
          {p.deltaMs !== null ? `${p.deltaMs > 0 ? '+' : ''}${p.deltaMs.toFixed(1)} ms` : '—'}
        </span>
      </div>
      {p.journalEntry && p.journalEntry.tags.length > 0 && (
        <div className="pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
          {p.journalEntry.tags.map(formatJournalTagLabel).join(' · ')}
        </div>
      )}
    </div>
  );
}

function StabilityTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: EnrichedTrendPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;

  return (
    <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0E1621]/95 px-3 py-2 shadow-sm text-xs space-y-1 min-w-[180px]">
      <div className="font-mono font-medium text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-1">
        {p.date}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums text-[11px]">
        <span className="text-slate-500 dark:text-slate-400">7d CV%</span>
        <span className="text-right text-violet-700 dark:text-violet-400 font-semibold">
          {p.cv7Pct !== null ? `${p.cv7Pct.toFixed(1)}%` : '—'}
        </span>
        <span className="text-slate-500 dark:text-slate-400">Daily Δ</span>
        <span className="text-right text-slate-800 dark:text-slate-200">
          {p.deltaMs !== null ? `${p.deltaMs > 0 ? '+' : ''}${p.deltaMs.toFixed(1)} ms` : '—'}
        </span>
        <span className="text-slate-500 dark:text-slate-400">Nightly</span>
        <span className="text-right text-slate-600 dark:text-slate-300">
          {p.nightlyMs !== null ? `${p.nightlyMs.toFixed(0)} ms` : '—'}
        </span>
      </div>
    </div>
  );
}

export function HrvTrendsChart({
  data,
  globalWindowDays,
  journalByDate,
  onSelectDate,
}: HrvTrendsChartProps) {
  const { isDark, animate } = useChartTheme();
  const [windowDays, setWindowDays] = useState<WindowOption>(globalWindowDays ?? 28);
  const [mode, setMode] = useState<TrendMode>('trend');
  const [showPeak, setShowPeak] = useState(true);

  useEffect(() => {
    if (globalWindowDays !== undefined) {
      setWindowDays(globalWindowDays);
    }
  }, [globalWindowDays]);

  const enrichedAll = useMemo<EnrichedTrendPoint[]>(() => {
    const out: EnrichedTrendPoint[] = [];
    for (let i = 0; i < data.length; i += 1) {
      const curr = data[i];
      const prev = i > 0 ? data[i - 1] : null;
      const deltaMs =
        curr.nightlyMs !== null && prev && prev.nightlyMs !== null
          ? curr.nightlyMs - prev.nightlyMs
          : null;

      // Rolling 7-day coefficient of variation (sample SD / mean * 100)
      const slice = data
        .slice(Math.max(0, i - 6), i + 1)
        .map((d) => d.nightlyMs)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      let cv7Pct: number | null = null;
      if (slice.length >= 4) {
        const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
        if (mean > 0) {
          const variance =
            slice.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (slice.length - 1);
          cv7Pct = (Math.sqrt(variance) / mean) * 100;
        }
      }

      const norm = normalizeStatus(curr);
      out.push({
        date: curr.date,
        nightlyMs: curr.nightlyMs,
        avg7dMs: curr.avg7dMs,
        mean28Ms: curr.mean28Ms ?? null,
        high5mMs: curr.high5mMs,
        deltaMs,
        cv7Pct,
        statusKey: norm.key,
        statusLabel: norm.label,
        journalEntry: journalByDate?.get(curr.date),
      });
    }
    return out;
  }, [data, journalByDate]);

  const visible = useMemo(() => {
    return enrichedAll.slice(-windowDays);
  }, [enrichedAll, windowDays]);

  const kpis = useMemo(() => {
    const avgPts = visible.filter((d) => d.avg7dMs !== null);
    const latestAvg = avgPts.length > 0 ? avgPts[avgPts.length - 1] : null;
    const firstAvg = avgPts.length > 1 ? avgPts[0] : null;
    const trendDelta =
      latestAvg?.avg7dMs !== null &&
      latestAvg?.avg7dMs !== undefined &&
      firstAvg?.avg7dMs !== null &&
      firstAvg?.avg7dMs !== undefined
        ? latestAvg.avg7dMs - firstAvg.avg7dMs
        : null;

    const cvPts = visible.filter((d) => d.cv7Pct !== null);
    const latestCv = cvPts.length > 0 ? cvPts[cvPts.length - 1].cv7Pct : null;

    const nightlies = visible
      .map((d) => d.nightlyMs)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const minNightly = nightlies.length > 0 ? Math.min(...nightlies) : null;
    const maxNightly = nightlies.length > 0 ? Math.max(...nightlies) : null;

    let peak5m: { value: number; date: string } | null = null;
    for (const d of visible) {
      if (d.high5mMs !== null && (!peak5m || d.high5mMs > peak5m.value)) {
        peak5m = { value: d.high5mMs, date: d.date };
      }
    }

    const stabilityLabel =
      latestCv === null
        ? 'Needs ≥4 nights'
        : latestCv < 6
        ? 'Stable tone'
        : latestCv <= 10
        ? 'Normal variability'
        : 'Volatile / high swing';

    return { latestAvg, trendDelta, latestCv, stabilityLabel, minNightly, maxNightly, peak5m };
  }, [visible]);

  const weekdayStats = useMemo(() => {
    const buckets = new Map<string, number[]>();
    for (const label of ORDERED_WEEKDAYS) buckets.set(label, []);
    for (const d of visible) {
      if (d.nightlyMs === null) continue;
      const dt = new Date(`${d.date}T00:00:00Z`);
      const wd = WEEKDAYS[dt.getUTCDay()];
      buckets.get(wd)?.push(d.nightlyMs);
    }
    const rows = ORDERED_WEEKDAYS.map((day) => {
      const vals = buckets.get(day) ?? [];
      const avgMs = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      return { day, avgMs: avgMs !== null ? Number(avgMs.toFixed(1)) : 0, count: vals.length };
    });
    const validAvgs = rows.filter((r) => r.count > 0).map((r) => r.avgMs);
    const best = validAvgs.length > 0 ? Math.max(...validAvgs) : null;
    const worst = validAvgs.length > 0 ? Math.min(...validAvgs) : null;
    return { rows, best, worst };
  }, [visible]);

  const statusBreakdown = useMemo(() => {
    const counts: Record<EnrichedTrendPoint['statusKey'], number> = {
      balanced: 0,
      unbalanced: 0,
      low: 0,
      poor: 0,
      warmup: 0,
    };
    for (const d of visible) {
      if (d.nightlyMs === null && d.avg7dMs === null) continue;
      counts[d.statusKey] += 1;
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return [
      { key: 'balanced' as const, label: 'Balanced', count: counts.balanced, pct: total > 0 ? Number(((counts.balanced / total) * 100).toFixed(1)) : 0 },
      { key: 'unbalanced' as const, label: 'Unbalanced', count: counts.unbalanced, pct: total > 0 ? Number(((counts.unbalanced / total) * 100).toFixed(1)) : 0 },
      { key: 'low' as const, label: 'Low', count: counts.low, pct: total > 0 ? Number(((counts.low / total) * 100).toFixed(1)) : 0 },
      { key: 'poor' as const, label: 'Poor / Strain', count: counts.poor, pct: total > 0 ? Number(((counts.poor / total) * 100).toFixed(1)) : 0 },
      { key: 'warmup' as const, label: 'Warm-up', count: counts.warmup, pct: total > 0 ? Number(((counts.warmup / total) * 100).toFixed(1)) : 0 },
    ];
  }, [visible]);

  const colors = isDark
    ? {
        grid: '#1E293B',
        axis: '#94A3B8',
        balanced: '#2DD4BF',
        unbalanced: '#FBBF24',
        low: '#FB923C',
        poor: '#FB7185',
        warmup: '#64748B',
        avg7: '#5EEAD4',
        mean28: '#94A3B8',
        peak: '#38BDF8',
        cv: '#A78BFA',
        deltaPos: '#34D399',
        deltaNeg: '#FB7185',
      }
    : {
        grid: '#E2E8F0',
        axis: '#64748B',
        balanced: '#0D9488',
        unbalanced: '#D97706',
        low: '#EA580C',
        poor: '#E11D48',
        warmup: '#94A3B8',
        avg7: '#0F766E',
        mean28: '#64748B',
        peak: '#0284C7',
        cv: '#7C3AED',
        deltaPos: '#059669',
        deltaNeg: '#E11D48',
      };

  const statusColor = (key: EnrichedTrendPoint['statusKey']): string => colors[key];

  const rmssdDomain = useMemo<[number, number]>(() => {
    const vals: number[] = [];
    for (const d of visible) {
      if (d.nightlyMs !== null) vals.push(d.nightlyMs);
      if (d.avg7dMs !== null) vals.push(d.avg7dMs);
      if (d.mean28Ms !== null) vals.push(d.mean28Ms);
      if (showPeak && d.high5mMs !== null) vals.push(d.high5mMs);
    }
    if (vals.length === 0) return [30, 90];
    return [Math.max(0, Math.floor(Math.min(...vals) - 6)), Math.ceil(Math.max(...vals) + 6)];
  }, [visible, showPeak]);

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Garmin HRV Trends &amp; Stability
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Nightly RMSSD colored by Garmin HRV status, rolling 7-day average vs. 28-day mean, coefficient of variation (CV%), and weekday recovery patterns.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {([
              { id: 'trend', label: 'Trend' },
              { id: 'stability', label: 'Stability (CV%)' },
              { id: 'patterns', label: 'Patterns' },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  mode === item.id
                    ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {mode === 'trend' && (
            <button
              type="button"
              onClick={() => setShowPeak((prev) => !prev)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                showPeak
                  ? 'border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              5m Peak
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          No HRV telemetry synced yet. Backfill 90d or 180d history to unlock Garmin HRV trends, rolling CV% stability, and weekday patterns.
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/50 dark:bg-[#0D1520]">
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Latest 7d Avg</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {kpis.latestAvg?.avg7dMs !== null && kpis.latestAvg?.avg7dMs !== undefined
                  ? `${kpis.latestAvg.avg7dMs.toFixed(1)} ms`
                  : '—'}
              </div>
              <div
                className={`mt-0.5 text-[11px] font-mono tabular-nums ${
                  kpis.trendDelta === null
                    ? 'text-slate-400 dark:text-slate-500'
                    : kpis.trendDelta >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {kpis.trendDelta !== null
                  ? `${kpis.trendDelta >= 0 ? '+' : ''}${kpis.trendDelta.toFixed(1)} ms over ${windowDays}d`
                  : `Window: ${windowDays}d`}
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">7d Variability (CV%)</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {kpis.latestCv !== null ? `${kpis.latestCv.toFixed(1)}%` : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {kpis.stabilityLabel}
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Nightly Range ({windowDays}d)</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {kpis.minNightly !== null && kpis.maxNightly !== null
                  ? `${kpis.minNightly.toFixed(0)}–${kpis.maxNightly.toFixed(0)} ms`
                  : '—'}
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {kpis.minNightly !== null && kpis.maxNightly !== null
                  ? `Spread: ${(kpis.maxNightly - kpis.minNightly).toFixed(0)} ms`
                  : 'No nights'}
              </div>
            </div>

            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Peak 5m RMSSD</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {kpis.peak5m ? `${kpis.peak5m.value.toFixed(0)} ms` : '—'}
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {kpis.peak5m ? kpis.peak5m.date : 'No 5m peaks'}
              </div>
            </div>
          </div>

          {/* Chart Body */}
          {mode === 'trend' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: colors.balanced }} />
                    Balanced
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: colors.unbalanced }} />
                    Unbalanced
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: colors.poor }} />
                    Low / Poor
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5" style={{ backgroundColor: colors.avg7 }} />
                    7d Avg
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0 border-t border-dashed border-slate-400" />
                    28d Mean
                  </span>
                  {showPeak && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-0 border-t border-dotted" style={{ borderColor: colors.peak }} />
                      5m Peak
                    </span>
                  )}
                </div>
              </div>

              <div className={`h-[260px] w-full min-w-0 ${onSelectDate ? 'cursor-pointer' : ''}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    key={`hrv-trends-${windowDays}-${showPeak}-${data.length}`}
                    data={visible}
                    margin={{ top: 8, right: 12, left: -10, bottom: 0 }}
                    onClick={(state) => {
                      const lbl = state && typeof state.activeLabel === 'string' ? state.activeLabel : null;
                      if (lbl && onSelectDate) onSelectDate(lbl);
                    }}
                  >
                    <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatShortDate}
                      tick={{ fontSize: 11, fill: colors.axis }}
                      tickLine={false}
                      axisLine={{ stroke: colors.grid }}
                      minTickGap={26}
                    />
                    <YAxis
                      domain={rmssdDomain}
                      tick={{ fontSize: 11, fill: colors.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                    />
                    <Tooltip
                      content={<TrendTooltip />}
                      cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                      isAnimationActive={animate}
                      animationDuration={140}
                    />
                    {journalByDate &&
                      visible
                        .filter((d) => d.journalEntry && d.journalEntry.tags.length > 0)
                        .map((d) => (
                          <ReferenceLine
                            key={`ht-jm-${d.date}`}
                            x={d.date}
                            stroke={getJournalMarkerColor(d.journalEntry!.tags, isDark)}
                            strokeDasharray="3 3"
                            strokeOpacity={0.5}
                          />
                        ))}
                    <Bar
                      dataKey="nightlyMs"
                      maxBarSize={windowDays <= 28 ? 16 : 6}
                      radius={[2, 2, 0, 0]}
                      isAnimationActive={animate}
                      animationDuration={550}
                    >
                      {visible.map((entry) => (
                        <Cell
                          key={entry.date}
                          fill={statusColor(entry.statusKey)}
                          fillOpacity={entry.statusKey === 'warmup' ? 0.35 : 0.42}
                        />
                      ))}
                    </Bar>
                    <Line
                      type="monotone"
                      dataKey="mean28Ms"
                      stroke={colors.mean28}
                      strokeWidth={1.25}
                      strokeDasharray="4 4"
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    {showPeak && (
                      <Line
                        type="monotone"
                        dataKey="high5mMs"
                        stroke={colors.peak}
                        strokeWidth={1.25}
                        strokeDasharray="2 3"
                        dot={false}
                        activeDot={{ r: 3.5, fill: colors.peak, strokeWidth: 1.5, stroke: isDark ? '#111A26' : '#FFFFFF' }}
                        connectNulls
                        isAnimationActive={animate}
                        animationDuration={650}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="avg7dMs"
                      stroke={colors.avg7}
                      strokeWidth={2.25}
                      dot={false}
                      activeDot={{ r: 4.5, fill: colors.avg7, strokeWidth: 2, stroke: isDark ? '#111A26' : '#FFFFFF' }}
                      connectNulls
                      isAnimationActive={animate}
                      animationDuration={720}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {mode === 'stability' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Rolling 7-day HRV CV% (lower indicates steadier recovery) paired with night-to-night RMSSD shifts</span>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5" style={{ backgroundColor: colors.cv }} />
                    7d CV%
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px]" style={{ backgroundColor: colors.deltaPos }} />
                    Daily Δ (ms)
                  </span>
                </div>
              </div>

              <div className={`h-[260px] w-full min-w-0 ${onSelectDate ? 'cursor-pointer' : ''}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    key={`hrv-cv-${windowDays}-${data.length}`}
                    data={visible}
                    margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
                    onClick={(state) => {
                      const lbl = state && typeof state.activeLabel === 'string' ? state.activeLabel : null;
                      if (lbl && onSelectDate) onSelectDate(lbl);
                    }}
                  >
                    <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                    <ReferenceArea
                      yAxisId="cv"
                      y1={0}
                      y2={6}
                      fill={colors.balanced}
                      fillOpacity={isDark ? 0.08 : 0.06}
                      stroke="none"
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatShortDate}
                      tick={{ fontSize: 11, fill: colors.axis }}
                      tickLine={false}
                      axisLine={{ stroke: colors.grid }}
                      minTickGap={26}
                    />
                    <YAxis
                      yAxisId="cv"
                      domain={[0, 'auto']}
                      tickFormatter={(v: number) => `${v}%`}
                      tick={{ fontSize: 11, fill: colors.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                    />
                    <YAxis
                      yAxisId="delta"
                      orientation="right"
                      tickFormatter={(v: number) => (v > 0 ? `+${v}` : `${v}`)}
                      tick={{ fontSize: 11, fill: colors.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={38}
                    />
                    <Tooltip
                      content={<StabilityTooltip />}
                      cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                      isAnimationActive={animate}
                      animationDuration={140}
                    />
                    <ReferenceLine
                      yAxisId="cv"
                      y={10}
                      stroke={colors.unbalanced}
                      strokeDasharray="3 4"
                      strokeOpacity={0.7}
                    />
                    <ReferenceLine yAxisId="delta" y={0} stroke={colors.mean28} strokeOpacity={0.4} />
                    <Bar
                      yAxisId="delta"
                      dataKey="deltaMs"
                      maxBarSize={windowDays <= 28 ? 10 : 4}
                      radius={[2, 2, 0, 0]}
                      isAnimationActive={animate}
                      animationDuration={550}
                    >
                      {visible.map((entry) => (
                        <Cell
                          key={entry.date}
                          fill={(entry.deltaMs ?? 0) >= 0 ? colors.deltaPos : colors.deltaNeg}
                          fillOpacity={0.5}
                        />
                      ))}
                    </Bar>
                    <Area
                      yAxisId="cv"
                      type="monotone"
                      dataKey="cv7Pct"
                      stroke={colors.cv}
                      strokeWidth={2}
                      fill={colors.cv}
                      fillOpacity={isDark ? 0.14 : 0.09}
                      connectNulls
                      isAnimationActive={animate}
                      animationDuration={680}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {mode === 'patterns' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Day-of-week average HRV */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Average Nightly RMSSD by Weekday
                </div>
                <div className="h-[220px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={weekdayStats.rows}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="day"
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={{ stroke: colors.grid }}
                      />
                      <YAxis
                        domain={[
                          (min: number) => Math.max(0, Math.floor(min - 6)),
                          (max: number) => Math.ceil(max + 4),
                        ]}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={false}
                        width={40}
                      />
                      <Tooltip
                        formatter={(val: unknown) => [`${Number(val).toFixed(1)} ms`, 'Avg RMSSD']}
                        contentStyle={{
                          fontSize: '11px',
                          backgroundColor: isDark ? '#0E1621' : '#FFFFFF',
                          borderColor: isDark ? '#334155' : '#E2E8F0',
                          borderRadius: '6px',
                        }}
                      />
                      <Bar dataKey="avgMs" radius={[3, 3, 0, 0]} maxBarSize={34} isAnimationActive={animate}>
                        {weekdayStats.rows.map((r) => (
                          <Cell
                            key={r.day}
                            fill={
                              r.count === 0
                                ? colors.warmup
                                : weekdayStats.best !== null && r.avgMs === weekdayStats.best
                                ? colors.deltaPos
                                : weekdayStats.worst !== null && r.avgMs === weekdayStats.worst
                                ? colors.unbalanced
                                : colors.balanced
                            }
                            fillOpacity={0.82}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Garmin HRV Status Distribution */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  HRV Status Distribution ({windowDays}d)
                </div>
                <div className="h-[220px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={statusBreakdown}
                      layout="vertical"
                      margin={{ top: 8, right: 16, left: 10, bottom: 0 }}
                    >
                      <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        tickFormatter={(v: number) => `${v}%`}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={{ stroke: colors.grid }}
                      />
                      <YAxis
                        type="category"
                        dataKey="label"
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={false}
                        width={82}
                      />
                      <Tooltip
                        formatter={(val: unknown, _name, item) => {
                          const cnt = (item?.payload as { count?: number } | undefined)?.count ?? 0;
                          return [`${Number(val).toFixed(1)}% (${cnt} nights)`, 'Share'];
                        }}
                        contentStyle={{
                          fontSize: '11px',
                          backgroundColor: isDark ? '#0E1621' : '#FFFFFF',
                          borderColor: isDark ? '#334155' : '#E2E8F0',
                          borderRadius: '6px',
                        }}
                      />
                      <Bar dataKey="pct" radius={[0, 3, 3, 0]} maxBarSize={20} isAnimationActive={animate}>
                        {statusBreakdown.map((entry) => (
                          <Cell key={entry.key} fill={statusColor(entry.key)} fillOpacity={0.82} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
