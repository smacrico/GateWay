import { useEffect, useMemo, useState } from 'react';
import {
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
import { formatShortDate, useChartTheme } from './useChartTheme';
import type { JournalEntry } from '../utils/journalMeta';
import { getJournalMarkerColor } from '../utils/journalMeta';

export interface SleepPoint {
  date: string;
  durationHrs: number | null;
  deepHrs: number;
  lightHrs: number;
  remHrs: number;
  awakeHrs: number;
  sleepScore: number | null;
  avgSpo2: number | null;
  debt7dHrs: number | null;
  confidence: string;
  sourceOrigin: string;
}

interface SleepTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: SleepPoint }>;
}

function SleepTooltip({ active, payload }: SleepTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3.5 py-2.5 shadow-md text-xs space-y-1.5 backdrop-blur-xs min-w-[205px]">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{formatShortDate(p.date)}</span>
        <span className="font-mono text-[10px] text-teal-700 dark:text-teal-400">
          Score {p.sleepScore ?? '—'}
        </span>
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Total Sleep</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {p.durationHrs !== null ? `${p.durationHrs.toFixed(1)}h` : '—'}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Deep / REM / Light</span>
          <span className="text-slate-700 dark:text-slate-300">
            {p.deepHrs.toFixed(1)} / {p.remHrs.toFixed(1)} / {p.lightHrs.toFixed(1)}h
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Awake / SpO2</span>
          <span className="text-slate-700 dark:text-slate-300">
            {Math.round(p.awakeHrs * 60)}m · {p.avgSpo2 ?? '—'}%
          </span>
        </div>
        <div className="flex justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
          <span className="font-sans text-slate-500 dark:text-slate-400">7d Sleep Debt</span>
          <span className="text-amber-700 dark:text-amber-400">
            {p.debt7dHrs !== null ? `${p.debt7dHrs.toFixed(1)}h` : '—'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function SleepArchitectureChart({
  data,
  globalWindowDays,
  targetSleepHrs = 7.5,
  journalByDate,
  onSelectDate,
}: {
  data: SleepPoint[];
  globalWindowDays?: 14 | 28 | 90 | 180;
  targetSleepHrs?: number;
  journalByDate?: Map<string, JournalEntry>;
  onSelectDate?: (date: string) => void;
}) {
  const { isDark, animate } = useChartTheme();
  const [windowDays, setWindowDays] = useState<14 | 28 | 90 | 180>(globalWindowDays ?? 28);

  useEffect(() => {
    if (globalWindowDays !== undefined) {
      setWindowDays(globalWindowDays);
    }
  }, [globalWindowDays]);

  const visible = useMemo(() => data.slice(-windowDays), [data, windowDays]);
  const latest = visible.length > 0 ? visible[visible.length - 1] : null;
  const avgHrs = useMemo(() => {
    const valid = visible.map((d) => d.durationHrs).filter((v): v is number => v !== null && v > 0);
    return valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
  }, [visible]);

  const colors = isDark
    ? { grid: '#1E293B', axis: '#94A3B8', deep: '#0F766E', light: '#334155', rem: '#6366F1', awake: '#B45309', debt: '#FBBF24', target: '#475569' }
    : { grid: '#E2E8F0', axis: '#64748B', deep: '#0F766E', light: '#CBD5E1', rem: '#6366F1', awake: '#F59E0B', debt: '#D97706', target: '#94A3B8' };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Sleep Stages &amp; 7-Day Debt
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Stacked Deep, Light, REM, and Awake hours with UTC-epoch duration and {targetSleepHrs.toFixed(1)}h target (<span className="font-mono">sleep-debt-v1.0</span>).
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
          {([14, 28, 90, 180] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWindowDays(w)}
              className={`px-2 py-1 text-xs font-medium rounded-md tabular-nums cursor-pointer transition-colors ${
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

      {data.length === 0 ? (
        <div className="h-[240px] flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-md text-xs text-slate-500 dark:text-slate-400">
          No sleep sessions synced yet.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <span>
              Avg: <strong className="text-slate-900 dark:text-slate-100">{avgHrs !== null ? `${avgHrs.toFixed(1)}h` : '—'}</strong>
            </span>
            <span>
              7d Debt: <strong className="text-amber-700 dark:text-amber-400">{latest?.debt7dHrs !== null && latest?.debt7dHrs !== undefined ? `${latest.debt7dHrs.toFixed(1)}h` : '—'}</strong>
            </span>
            <span className="font-sans text-[11px] flex items-center gap-3">
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-teal-700" />Deep</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-indigo-500" />REM</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-slate-300 dark:bg-slate-600" />Light</span>
              <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-amber-500" />Awake</span>
            </span>
          </div>
          <div className={`h-[240px] w-full min-w-0 ${onSelectDate ? 'cursor-pointer' : ''}`}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                key={`sleep-${windowDays}-${data.length}`}
                data={visible}
                margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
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
                  yAxisId="hrs"
                  domain={[0, 10]}
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={34}
                />
                <YAxis
                  yAxisId="debt"
                  orientation="right"
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={34}
                />
                <Tooltip
                  content={<SleepTooltip />}
                  cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                  isAnimationActive={animate}
                  animationDuration={140}
                />
                <ReferenceLine yAxisId="hrs" y={targetSleepHrs} stroke={colors.target} strokeDasharray="4 4" />
                {journalByDate &&
                  visible
                    .filter((pt) => {
                      const entry = journalByDate.get(pt.date);
                      return entry && entry.tags.length > 0;
                    })
                    .map((pt) => {
                      const entry = journalByDate.get(pt.date)!;
                      return (
                        <ReferenceLine
                          key={`j-${pt.date}`}
                          yAxisId="hrs"
                          x={pt.date}
                          stroke={getJournalMarkerColor(entry.tags, isDark)}
                          strokeDasharray="2 3"
                          strokeOpacity={0.65}
                        />
                      );
                    })}
                <Bar yAxisId="hrs" dataKey="deepHrs" stackId="sleep" fill={colors.deep} maxBarSize={18} isAnimationActive={animate} animationDuration={550} />
                <Bar yAxisId="hrs" dataKey="remHrs" stackId="sleep" fill={colors.rem} maxBarSize={18} isAnimationActive={animate} animationBegin={60} animationDuration={550} />
                <Bar yAxisId="hrs" dataKey="lightHrs" stackId="sleep" fill={colors.light} maxBarSize={18} isAnimationActive={animate} animationBegin={120} animationDuration={550} />
                <Bar yAxisId="hrs" dataKey="awakeHrs" stackId="sleep" fill={colors.awake} radius={[2, 2, 0, 0]} maxBarSize={18} isAnimationActive={animate} animationBegin={180} animationDuration={550} />
                <Line
                  yAxisId="debt"
                  type="monotone"
                  dataKey="debt7dHrs"
                  stroke={colors.debt}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4.5, strokeWidth: 2, stroke: isDark ? '#111A26' : '#FFFFFF', fill: colors.debt }}
                  isAnimationActive={animate}
                  animationBegin={220}
                  animationDuration={750}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </section>
  );
}
