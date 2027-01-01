import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { JournalEntry } from '../utils/journalMeta';
import { getJournalMarkerColor } from '../utils/journalMeta';

export interface PmcPoint {
  date: string;
  ctl: number;
  atl: number;
  tsb: number;
  load: number;
  confidence: string;
  dayIndex: number;
}

interface PerformanceManagementChartProps {
  data: PmcPoint[];
  globalWindowDays?: WindowOption;
  journalByDate?: Map<string, JournalEntry>;
  onSelectDate?: (date: string) => void;
}

type WindowOption = 14 | 28 | 90 | 180;

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{ payload?: PmcPoint }>;
  prevByDate?: Map<string, PmcPoint>;
}

function formatShortDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const d = new Date(Date.UTC(year, month, day));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatSigned(val: number, digits = 1): string {
  return val > 0 ? `+${val.toFixed(digits)}` : val.toFixed(digits);
}

function classifyForm(tsb: number): { label: string; guidance: string; className: string } {
  if (tsb >= 15) {
    return {
      label: 'Fresh / Tapered',
      guidance: 'Ready for peak effort or race day',
      className: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (tsb >= 5) {
    return {
      label: 'Race-Ready',
      guidance: 'Low fatigue with strong aerobic base',
      className: 'text-teal-700 dark:text-teal-400',
    };
  }
  if (tsb >= -10) {
    return {
      label: 'Optimal / Neutral',
      guidance: 'Balanced training and recovery',
      className: 'text-slate-700 dark:text-slate-300',
    };
  }
  if (tsb >= -25) {
    return {
      label: 'Productive Load',
      guidance: 'Building fitness; prioritize sleep',
      className: 'text-amber-700 dark:text-amber-400',
    };
  }
  return {
    label: 'High Fatigue',
    guidance: 'Consider an easy recovery block',
    className: 'text-rose-700 dark:text-rose-400',
  };
}

function PmcTooltip({ active, label, payload, prevByDate }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const prev = prevByDate?.get(point.date);
  const ctlDelta = prev ? point.ctl - prev.ctl : null;
  const atlDelta = prev ? point.atl - prev.atl : null;
  const tsbDelta = prev ? point.tsb - prev.tsb : null;
  const formState = classifyForm(point.tsb);

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3.5 py-3 shadow-md text-xs space-y-2 backdrop-blur-xs min-w-[225px] transition-opacity duration-150">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1.5">
        <div>
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
            {formatShortDate(point.date)}
          </div>
          <div className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{label}</div>
        </div>
        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
          {point.confidence === 'high' ? 'calibrated' : `warm_up d${point.dayIndex}`}
        </span>
      </div>

      <div className="space-y-1.5 font-mono tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600 dark:text-slate-400 flex items-center gap-2 font-sans">
            <span className="w-3 h-0.5 rounded-full bg-teal-600 dark:bg-teal-400 inline-block" />
            CTL (Fitness)
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{point.ctl.toFixed(1)}</span>
            {ctlDelta !== null && (
              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                {formatSigned(ctlDelta)}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600 dark:text-slate-400 flex items-center gap-2 font-sans">
            <span className="w-3 border-t-2 border-dashed border-amber-600 dark:border-amber-400 inline-block" />
            ATL (Fatigue)
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{point.atl.toFixed(1)}</span>
            {atlDelta !== null && (
              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                {formatSigned(atlDelta)}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600 dark:text-slate-400 flex items-center gap-2 font-sans">
            <span className="w-3 h-1.5 rounded-[2px] bg-indigo-500/35 border border-indigo-600 dark:border-indigo-400 inline-block" />
            TSB (Form)
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className={`font-semibold ${formState.className}`}>{formatSigned(point.tsb)}</span>
            {tsbDelta !== null && (
              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                {formatSigned(tsbDelta)}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1.5 border-t border-slate-100 dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400 font-sans flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-slate-300 dark:bg-slate-600 inline-block" />
            Daily Load
          </span>
          <span className="text-slate-800 dark:text-slate-200 font-medium">
            {point.load > 0 ? `${point.load.toFixed(1)} TSS` : 'Rest day (0)'}
          </span>
        </div>
      </div>

      <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-0.5">
        <div className={`text-[11px] font-medium ${formState.className}`}>{formState.label}</div>
        <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
          {formState.guidance}
        </div>
      </div>
    </div>
  );
}

export function PerformanceManagementChart({
  data,
  globalWindowDays,
  journalByDate,
  onSelectDate,
}: PerformanceManagementChartProps) {
  const [windowDays, setWindowDays] = useState<WindowOption>(globalWindowDays ?? 28);
  const [showCtl, setShowCtl] = useState(true);
  const [showAtl, setShowAtl] = useState(true);
  const [showTsb, setShowTsb] = useState(true);
  const [showLoad, setShowLoad] = useState(true);

  useEffect(() => {
    if (globalWindowDays !== undefined) setWindowDays(globalWindowDays);
  }, [globalWindowDays]);
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const visibleData = useMemo(() => {
    if (data.length <= windowDays) return data;
    return data.slice(-windowDays);
  }, [data, windowDays]);

  const prevByDate = useMemo(() => {
    const map = new Map<string, PmcPoint>();
    for (let i = 1; i < data.length; i += 1) {
      map.set(data[i].date, data[i - 1]);
    }
    return map;
  }, [data]);

  const animate = !prefersReducedMotion;

  const latest = visibleData.length > 0 ? visibleData[visibleData.length - 1] : null;
  const previous = visibleData.length > 7 ? visibleData[visibleData.length - 8] : visibleData[0] ?? null;
  const ctlDelta = latest && previous ? latest.ctl - previous.ctl : 0;
  const formState = latest ? classifyForm(latest.tsb) : null;
  const isWarmUp = latest ? latest.confidence !== 'high' : false;

  const colors = isDark
    ? {
        grid: '#1E293B',
        axis: '#94A3B8',
        ctl: '#2DD4BF',
        atl: '#FBBF24',
        tsb: '#818CF8',
        loadFill: '#334155',
        zeroLine: '#475569',
      }
    : {
        grid: '#E2E8F0',
        axis: '#64748B',
        ctl: '#0F766E',
        atl: '#D97706',
        tsb: '#4F46E5',
        loadFill: '#CBD5E1',
        zeroLine: '#94A3B8',
      };

  return (
    <section
      className={`border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5 transition-all duration-500 ease-out ${
        entered || prefersReducedMotion ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Performance Management Chart (PMC)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Exponentially weighted Fitness (<span className="font-mono">CTL</span> · 42d), Fatigue (<span className="font-mono">ATL</span> · 7d), and Form (<span className="font-mono">TSB = CTL − ATL</span>) computed from canonical SQLite <span className="font-mono">derived_metrics</span> (<span className="font-mono">pmc-v1.0</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {([14, 28, 90, 180] as WindowOption[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowDays(w)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors tabular-nums cursor-pointer ${
                  windowDays === w
                    ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {w}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center space-y-2 bg-slate-50/40 dark:bg-[#0B111A]/50">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
            No training load series available yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Run <strong className="font-medium text-slate-700 dark:text-slate-200">Backfill Mock (28d)</strong> above (or sync live Garmin activities and recompute derived metrics) to plot CTL, ATL, and TSB.
          </p>
        </div>
      ) : (
        <>
          {/* Summary Metrics Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg divide-y md:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/40 dark:bg-[#0B111A]/40">
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">CTL · Fitness (42d)</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl font-semibold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                  {latest?.ctl.toFixed(1)}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {ctlDelta >= 0 ? `+${ctlDelta.toFixed(1)}` : ctlDelta.toFixed(1)} / 7d
                </span>
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">ATL · Fatigue (7d)</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {latest?.atl.toFixed(1)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">TSB · Form (Balance)</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl font-semibold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                  {latest ? (latest.tsb > 0 ? `+${latest.tsb.toFixed(1)}` : latest.tsb.toFixed(1)) : '—'}
                </span>
                {formState && (
                  <span className={`text-[11px] font-medium truncate ${formState.className}`}>
                    {formState.label}
                  </span>
                )}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Window & Calibration</div>
              <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {visibleData.length} days
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {isWarmUp ? `Warm-up (${latest?.dayIndex ?? 0}/42d)` : 'Calibrated (42d+)'}
              </div>
            </div>
          </div>

          {/* Interactive Series Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCtl((v) => !v)}
                aria-pressed={showCtl}
                className={`inline-flex items-center gap-2 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  showCtl
                    ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                }`}
              >
                <span className="w-2.5 h-0.5 rounded-full bg-teal-600 dark:bg-teal-400" />
                CTL (Fitness)
              </button>
              <button
                type="button"
                onClick={() => setShowAtl((v) => !v)}
                aria-pressed={showAtl}
                className={`inline-flex items-center gap-2 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  showAtl
                    ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                }`}
              >
                <span className="w-2.5 h-0.5 rounded-full bg-amber-600 dark:bg-amber-400" />
                ATL (Fatigue)
              </button>
              <button
                type="button"
                onClick={() => setShowTsb((v) => !v)}
                aria-pressed={showTsb}
                className={`inline-flex items-center gap-2 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  showTsb
                    ? 'border-indigo-300 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                }`}
              >
                <span className="w-2.5 h-0.5 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                TSB (Form)
              </button>
              <button
                type="button"
                onClick={() => setShowLoad((v) => !v)}
                aria-pressed={showLoad}
                className={`inline-flex items-center gap-2 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  showLoad
                    ? 'border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                }`}
              >
                <span className="w-2 h-2 rounded-[2px] bg-slate-400 dark:bg-slate-500" />
                Daily TSS
              </button>
            </div>
            {isWarmUp && (
              <span className="text-[11px] text-amber-700 dark:text-amber-400">
                Early ramp: CTL/ATL stabilize after 42 consecutive days.
              </span>
            )}
          </div>

          {/* Recharts Composed Chart */}
          <div className={`h-[310px] w-full min-w-0 ${onSelectDate ? 'cursor-pointer' : ''}`}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                key={`pmc-${windowDays}-${data.length}`}
                data={visibleData}
                margin={{ top: 10, right: 12, left: -8, bottom: 0 }}
                onClick={(state) => {
                  const lbl = state && typeof state.activeLabel === 'string' ? state.activeLabel : null;
                  if (lbl && onSelectDate) onSelectDate(lbl);
                }}
              >
                <defs>
                  <linearGradient id="pmcTsbFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={colors.tsb} stopOpacity={isDark ? 0.28 : 0.2} />
                    <stop offset="95%" stopColor={colors.tsb} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatShortDate}
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={{ stroke: colors.grid }}
                  minTickGap={24}
                />
                <YAxis
                  yAxisId="load"
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={40}
                />
                <YAxis
                  yAxisId="form"
                  orientation="right"
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={40}
                />
                <Tooltip
                  content={<PmcTooltip prevByDate={prevByDate} />}
                  cursor={{
                    stroke: colors.zeroLine,
                    strokeWidth: 1,
                    strokeDasharray: '4 4',
                    strokeOpacity: 0.7,
                  }}
                  isAnimationActive={animate}
                  animationDuration={140}
                  animationEasing="ease-out"
                  allowEscapeViewBox={{ x: false, y: false }}
                />
                {showTsb && (
                  <ReferenceLine
                    yAxisId="form"
                    y={0}
                    stroke={colors.zeroLine}
                    strokeDasharray="4 4"
                    strokeOpacity={0.8}
                  />
                )}
                {journalByDate &&
                  visibleData
                    .filter((pt) => {
                      const entry = journalByDate.get(pt.date);
                      return entry && entry.tags.length > 0;
                    })
                    .map((pt) => {
                      const entry = journalByDate.get(pt.date)!;
                      return (
                        <ReferenceLine
                          key={`j-${pt.date}`}
                          yAxisId="load"
                          x={pt.date}
                          stroke={getJournalMarkerColor(entry.tags, isDark)}
                          strokeDasharray="2 3"
                          strokeOpacity={0.65}
                        />
                      );
                    })}
                {showLoad && (
                  <Bar
                    yAxisId="load"
                    dataKey="load"
                    fill={colors.loadFill}
                    fillOpacity={isDark ? 0.5 : 0.65}
                    radius={[2, 2, 0, 0]}
                    maxBarSize={14}
                    isAnimationActive={animate}
                    animationBegin={0}
                    animationDuration={550}
                    animationEasing="ease-out"
                  />
                )}
                {showTsb && (
                  <Area
                    yAxisId="form"
                    type="monotone"
                    dataKey="tsb"
                    stroke={colors.tsb}
                    strokeWidth={1.5}
                    fill="url(#pmcTsbFill)"
                    dot={false}
                    activeDot={{
                      r: 4.5,
                      strokeWidth: 2,
                      stroke: isDark ? '#111A26' : '#FFFFFF',
                      fill: colors.tsb,
                    }}
                    isAnimationActive={animate}
                    animationBegin={100}
                    animationDuration={750}
                    animationEasing="ease-out"
                  />
                )}
                {showAtl && (
                  <Line
                    yAxisId="load"
                    type="monotone"
                    dataKey="atl"
                    stroke={colors.atl}
                    strokeWidth={1.75}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{
                      r: 4.5,
                      strokeWidth: 2,
                      stroke: isDark ? '#111A26' : '#FFFFFF',
                      fill: colors.atl,
                    }}
                    isAnimationActive={animate}
                    animationBegin={180}
                    animationDuration={800}
                    animationEasing="ease-out"
                  />
                )}
                {showCtl && (
                  <Line
                    yAxisId="load"
                    type="monotone"
                    dataKey="ctl"
                    stroke={colors.ctl}
                    strokeWidth={2.25}
                    dot={false}
                    activeDot={{
                      r: 5,
                      strokeWidth: 2,
                      stroke: isDark ? '#111A26' : '#FFFFFF',
                      fill: colors.ctl,
                    }}
                    isAnimationActive={animate}
                    animationBegin={240}
                    animationDuration={850}
                    animationEasing="ease-out"
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </section>
  );
}
