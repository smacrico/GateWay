import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import type { PmcPoint } from './PerformanceManagementChart';
import type { HrvPoint } from './HrvBaselineChart';
import type { SleepPoint } from './SleepArchitectureChart';
import type { StrainRecoveryPoint } from './StrainRecoveryChart';
import type { TrainingReadinessPoint } from './TrainingReadinessWidget';
import type { RestingHrPoint } from '../utils/thresholdAlerts';
import type { JournalEntry } from '../utils/journalMeta';
import { formatJournalTagLabel } from '../utils/journalMeta';
import { formatShortDate, useChartTheme } from './useChartTheme';

interface ReadinessLite {
  calendar_date: string;
  avg_stress_level: number | null;
}

interface CorrelationExplorerProps {
  readiness: ReadinessLite[];
  hrv: HrvPoint[];
  sleep: SleepPoint[];
  pmc: PmcPoint[];
  rhr: RestingHrPoint[];
  strainRecovery: StrainRecoveryPoint[];
  trainingReadiness: TrainingReadinessPoint[];
  journalByDate: Map<string, JournalEntry>;
  windowDays: 14 | 28 | 90 | 180;
  onSelectDate?: (date: string) => void;
}

type MetricId = 'sleepHrs' | 'sleepScore' | 'hrvMs' | 'rhrBpm' | 'stress' | 'tss' | 'readiness' | 'recovery';

const METRICS: Array<{ id: MetricId; label: string; shortLabel: string; unit: string }> = [
  { id: 'sleepHrs', label: 'Sleep Hours', shortLabel: 'Sleep h', unit: 'h' },
  { id: 'sleepScore', label: 'Sleep Score', shortLabel: 'Sleep Sc', unit: '' },
  { id: 'hrvMs', label: 'HRV (RMSSD)', shortLabel: 'HRV', unit: 'ms' },
  { id: 'rhrBpm', label: 'Resting HR', shortLabel: 'RHR', unit: 'bpm' },
  { id: 'stress', label: 'Avg Stress', shortLabel: 'Stress', unit: '' },
  { id: 'tss', label: 'Daily TSS', shortLabel: 'TSS', unit: '' },
  { id: 'readiness', label: 'Readiness', shortLabel: 'Ready', unit: '' },
  { id: 'recovery', label: 'Recovery Res.', shortLabel: 'Recov.', unit: '' },
];

type DayRecord = Record<MetricId, number | null> & { date: string };

function pearson(pairs: Array<{ x: number; y: number }>): {
  r: number | null;
  slope: number | null;
  intercept: number | null;
} {
  const n = pairs.length;
  if (n < 5) return { r: null, slope: null, intercept: null };
  let sx = 0;
  let sy = 0;
  for (const p of pairs) {
    sx += p.x;
    sy += p.y;
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (const p of pairs) {
    const dx = p.x - mx;
    const dy = p.y - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 <= 0 || dy2 <= 0) return { r: null, slope: null, intercept: null };
  const r = num / Math.sqrt(dx2 * dy2);
  const slope = num / dx2;
  const intercept = my - slope * mx;
  return { r, slope, intercept };
}

function addDaysIso(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

interface ScatterPoint {
  date: string;
  yDate: string;
  x: number;
  y: number;
  tags: string[];
}

export function CorrelationExplorer({
  readiness,
  hrv,
  sleep,
  pmc,
  rhr,
  strainRecovery,
  trainingReadiness,
  journalByDate,
  windowDays,
  onSelectDate,
}: CorrelationExplorerProps) {
  const { isDark, animate } = useChartTheme();
  const [xMetric, setXMetric] = useState<MetricId>('sleepHrs');
  const [yMetric, setYMetric] = useState<MetricId>('hrvMs');
  const [lagDays, setLagDays] = useState<0 | 1>(0);

  const byDate = useMemo(() => {
    const map = new Map<string, DayRecord>();
    const ensure = (date: string): DayRecord => {
      let rec = map.get(date);
      if (!rec) {
        rec = {
          date,
          sleepHrs: null,
          sleepScore: null,
          hrvMs: null,
          rhrBpm: null,
          stress: null,
          tss: null,
          readiness: null,
          recovery: null,
        };
        map.set(date, rec);
      }
      return rec;
    };
    for (const r of readiness) ensure(r.calendar_date).stress = r.avg_stress_level;
    for (const h of hrv) ensure(h.date).hrvMs = h.nightlyMs;
    for (const s of sleep) {
      const rec = ensure(s.date);
      rec.sleepHrs = s.durationHrs;
      rec.sleepScore = s.sleepScore;
    }
    for (const p of pmc) ensure(p.date).tss = p.load;
    for (const r of rhr) ensure(r.date).rhrBpm = r.restingHrBpm;
    for (const sr of strainRecovery) ensure(sr.date).recovery = sr.recoveryScore;
    for (const tr of trainingReadiness) ensure(tr.date).readiness = tr.score;
    return map;
  }, [readiness, hrv, sleep, pmc, rhr, strainRecovery, trainingReadiness]);

  const sortedDates = useMemo(() => {
    return Array.from(byDate.keys()).sort().slice(-windowDays);
  }, [byDate, windowDays]);

  const computePairStats = useMemo(() => {
    return (mx: MetricId, my: MetricId) => {
      const pts: ScatterPoint[] = [];
      for (const date of sortedDates) {
        const rx = byDate.get(date);
        const yDate = lagDays === 0 ? date : addDaysIso(date, lagDays);
        const ry = byDate.get(yDate);
        if (!rx || !ry) continue;
        const xv = rx[mx];
        const yv = ry[my];
        if (xv === null || yv === null || !Number.isFinite(xv) || !Number.isFinite(yv)) continue;
        const entry = journalByDate.get(date);
        pts.push({ date, yDate, x: xv, y: yv, tags: entry?.tags ?? [] });
      }
      return { pts, ...pearson(pts) };
    };
  }, [sortedDates, byDate, lagDays, journalByDate]);

  const activeStats = useMemo(() => computePairStats(xMetric, yMetric), [computePairStats, xMetric, yMetric]);

  const trendLine = useMemo(() => {
    if (activeStats.pts.length < 5 || activeStats.slope === null || activeStats.intercept === null) return [];
    const xs = activeStats.pts.map((p) => p.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    return [
      { x: minX, trendY: activeStats.slope * minX + activeStats.intercept },
      { x: maxX, trendY: activeStats.slope * maxX + activeStats.intercept },
    ];
  }, [activeStats]);

  const xMeta = METRICS.find((m) => m.id === xMetric)!;
  const yMeta = METRICS.find((m) => m.id === yMetric)!;

  const strengthLabel = (r: number | null): string => {
    if (r === null) return 'Insufficient overlap (need ≥ 5 days)';
    const a = Math.abs(r);
    const dir = r >= 0 ? 'positive' : 'inverse';
    if (a >= 0.65) return `Strong ${dir} relationship`;
    if (a >= 0.4) return `Moderate ${dir} relationship`;
    if (a >= 0.2) return `Weak ${dir} relationship`;
    return 'Near-zero linear relationship';
  };

  const cellBg = (r: number | null, same: boolean): string => {
    if (same) return 'bg-slate-200/70 dark:bg-slate-700/60 text-slate-500 dark:text-slate-300';
    if (r === null) return 'bg-slate-50 dark:bg-[#0B111A] text-slate-400';
    const a = Math.abs(r);
    if (r > 0) {
      if (a >= 0.55) return 'bg-teal-600/80 text-white';
      if (a >= 0.3) return 'bg-teal-500/35 text-teal-950 dark:text-teal-100';
      return 'bg-teal-500/12 text-slate-700 dark:text-slate-300';
    }
    if (a >= 0.55) return 'bg-rose-600/80 text-white';
    if (a >= 0.3) return 'bg-rose-500/35 text-rose-950 dark:text-rose-100';
    return 'bg-rose-500/12 text-slate-700 dark:text-slate-300';
  };

  const colors = isDark
    ? { grid: '#1E293B', axis: '#94A3B8', dot: '#2DD4BF', tagged: '#FBBF24', trend: '#A78BFA' }
    : { grid: '#E2E8F0', axis: '#64748B', dot: '#0F766E', tagged: '#D97706', trend: '#7C3AED' };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Multi-Metric Correlation Explorer
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click any cell in the {windowDays}-day Pearson matrix to plot paired observations. Journal-tagged days are highlighted in amber.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            <button
              type="button"
              onClick={() => setLagDays(0)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                lagDays === 0
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Same Day (d → d)
            </button>
            <button
              type="button"
              onClick={() => setLagDays(1)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                lagDays === 1
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Next-Day Lag (d → d+1)
            </button>
          </div>
        </div>
      </div>

      {sortedDates.length < 5 ? (
        <div className="h-[220px] flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-md text-xs text-slate-500 dark:text-slate-400">
          Sync at least 5 days of telemetry to explore cross-metric correlations.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Matrix Heatmap */}
          <div className="xl:col-span-6 overflow-x-auto">
            <table className="w-full border-collapse text-[11px] font-mono tabular-nums">
              <thead>
                <tr>
                  <th className="p-1.5 text-left font-sans text-slate-500 dark:text-slate-400 font-medium">
                    X \ Y
                  </th>
                  {METRICS.map((m) => (
                    <th key={m.id} className="p-1.5 text-center font-sans text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap">
                      {m.shortLabel}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {METRICS.map((rowM) => (
                  <tr key={rowM.id}>
                    <td className="p-1.5 font-sans text-slate-700 dark:text-slate-300 font-medium whitespace-nowrap">
                      {rowM.shortLabel}
                    </td>
                    {METRICS.map((colM) => {
                      const same = rowM.id === colM.id;
                      const stats = computePairStats(rowM.id, colM.id);
                      const selected = rowM.id === xMetric && colM.id === yMetric;
                      return (
                        <td key={colM.id} className="p-0.5">
                          <button
                            type="button"
                            disabled={same}
                            onClick={() => {
                              setXMetric(rowM.id);
                              setYMetric(colM.id);
                            }}
                            title={`${rowM.label} vs ${colM.label} (n=${stats.pts.length})`}
                            className={`w-full py-2 px-1 rounded text-center transition-all cursor-pointer disabled:cursor-default ${cellBg(
                              same ? 1 : stats.r,
                              same
                            )} ${selected ? 'ring-2 ring-slate-900 dark:ring-white font-semibold' : ''}`}
                          >
                            {same ? '1.00' : stats.r !== null ? stats.r.toFixed(2) : '—'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Scatter Plot */}
          <div className="xl:col-span-6 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {xMeta.label} {lagDays === 1 ? '(day d)' : ''} vs. {yMeta.label} {lagDays === 1 ? '(day d+1)' : ''}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  {strengthLabel(activeStats.r)}
                </span>
              </div>
              <div className="font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                r = <strong>{activeStats.r !== null ? activeStats.r.toFixed(2) : '—'}</strong> · n ={' '}
                {activeStats.pts.length}
              </div>
            </div>

            <div className="h-[260px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart margin={{ top: 10, right: 16, left: -8, bottom: 8 }}>
                  <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" />
                  <XAxis
                    type="number"
                    dataKey="x"
                    name={xMeta.label}
                    domain={['auto', 'auto']}
                    tick={{ fontSize: 11, fill: colors.axis }}
                    tickLine={false}
                    axisLine={{ stroke: colors.grid }}
                  />
                  <YAxis
                    type="number"
                    dataKey="y"
                    name={yMeta.label}
                    domain={['auto', 'auto']}
                    tick={{ fontSize: 11, fill: colors.axis }}
                    tickLine={false}
                    axisLine={false}
                    width={42}
                  />
                  <ZAxis range={[36, 36]} />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3', stroke: colors.axis }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0]?.payload as ScatterPoint | undefined;
                      if (!pt || !pt.date) return null;
                      return (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3 py-2 shadow-md text-xs space-y-1">
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {formatShortDate(pt.date)}
                            {lagDays === 1 ? ` → ${formatShortDate(pt.yDate)}` : ''}
                          </div>
                          <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {xMeta.shortLabel}: {pt.x.toFixed(1)}
                            {xMeta.unit} · {yMeta.shortLabel}: {pt.y.toFixed(1)}
                            {yMeta.unit}
                          </div>
                          {pt.tags.length > 0 && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-400">
                              Tags: {pt.tags.map(formatJournalTagLabel).join(', ')}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                  <Scatter
                    data={activeStats.pts}
                    isAnimationActive={animate}
                    animationDuration={450}
                    onClick={(pointData: unknown) => {
                      const d =
                        pointData && typeof pointData === 'object'
                          ? (pointData as { payload?: { date?: string }; date?: string })
                          : null;
                      const iso = d?.payload?.date ?? d?.date;
                      if (typeof iso === 'string' && onSelectDate) onSelectDate(iso);
                    }}
                  >
                    {activeStats.pts.map((pt) => (
                      <Cell
                        key={`${pt.date}-${pt.yDate}`}
                        fill={pt.tags.length > 0 ? colors.tagged : colors.dot}
                        fillOpacity={pt.tags.length > 0 ? 0.95 : 0.72}
                        className={onSelectDate ? 'cursor-pointer' : undefined}
                      />
                    ))}
                  </Scatter>
                  {trendLine.length === 2 && (
                    <Line
                      data={trendLine}
                      type="linear"
                      dataKey="trendY"
                      stroke={colors.trend}
                      strokeWidth={1.8}
                      strokeDasharray="4 3"
                      dot={false}
                      activeDot={false}
                      isAnimationActive={false}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Teal dots = regular days · Amber dots = days with journal tags · Dashed line = least-squares trend. Correlation does not imply causation.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
