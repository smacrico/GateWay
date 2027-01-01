import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatShortDate, useChartTheme } from './useChartTheme';

export interface WeightPoint {
  date: string;
  weightKg: number;
  ewmaKg: number | null;
  bmi: number | null;
  bodyFatPct: number | null;
  confidence: string;
  sourceOrigin: string;
}

interface WeightTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: WeightPoint }>;
  goalKg: number;
}

function WeightTooltip({ active, payload, goalKg }: WeightTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  const delta = p.ewmaKg !== null ? p.ewmaKg - goalKg : p.weightKg - goalKg;

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3.5 py-2.5 shadow-md text-xs space-y-1.5 backdrop-blur-xs min-w-[200px]">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{formatShortDate(p.date)}</span>
        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
          {p.bodyFatPct !== null ? `${p.bodyFatPct.toFixed(1)}% BF` : 'Scale'}
        </span>
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Raw Weigh-in</span>
          <span className="text-slate-800 dark:text-slate-200">{p.weightKg.toFixed(2)} kg</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">EWMA Trend</span>
          <span className="font-semibold text-teal-700 dark:text-teal-400">
            {p.ewmaKg !== null ? `${p.ewmaKg.toFixed(2)} kg` : '—'}
          </span>
        </div>
        <div className="flex justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
          <span className="font-sans text-slate-500 dark:text-slate-400">vs Goal ({goalKg.toFixed(1)})</span>
          <span className={delta <= 0.2 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
            {delta > 0 ? `+${delta.toFixed(2)}` : delta.toFixed(2)} kg
          </span>
        </div>
      </div>
    </div>
  );
}

export function WeightTrendChart({
  data,
  goalKgOverride,
  globalWindowDays,
}: {
  data: WeightPoint[];
  goalKgOverride?: number;
  globalWindowDays?: 14 | 28 | 90 | 180;
}) {
  const { isDark, animate } = useChartTheme();
  const [goalKg, setGoalKg] = useState<number>(() => {
    if (goalKgOverride !== undefined && Number.isFinite(goalKgOverride)) return goalKgOverride;
    try {
      const saved = Number(window.localStorage.getItem('gateway_weight_goal_kg'));
      return Number.isFinite(saved) && saved >= 30 && saved <= 200 ? saved : 70.5;
    } catch {
      return 70.5;
    }
  });

  useEffect(() => {
    if (goalKgOverride !== undefined && Number.isFinite(goalKgOverride)) {
      setGoalKg(goalKgOverride);
    }
  }, [goalKgOverride]);

  useEffect(() => {
    try {
      window.localStorage.setItem('gateway_weight_goal_kg', String(goalKg));
    } catch {
      // ignore storage errors
    }
  }, [goalKg]);

  const visibleData = useMemo(
    () => (globalWindowDays ? data.slice(-globalWindowDays) : data),
    [data, globalWindowDays]
  );

  const latest = visibleData.length > 0 ? visibleData[visibleData.length - 1] : null;
  const domain = useMemo<[number, number]>(() => {
    if (visibleData.length === 0) return [65, 75];
    const vals = [...visibleData.map((d) => d.weightKg), goalKg];
    const min = Math.floor((Math.min(...vals) - 0.8) * 10) / 10;
    const max = Math.ceil((Math.max(...vals) + 0.8) * 10) / 10;
    return [min, max];
  }, [visibleData, goalKg]);

  const colors = isDark
    ? { grid: '#1E293B', axis: '#94A3B8', raw: '#64748B', ewma: '#2DD4BF', goal: '#10B981' }
    : { grid: '#E2E8F0', axis: '#64748B', raw: '#94A3B8', ewma: '#0F766E', goal: '#059669' };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Weight EWMA Trend vs. Goal
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Canonical grams converted to kg with exponential smoothing (<span className="font-mono">weight-ewma-v1.0</span>, α=0.12).
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span>Goal (kg)</span>
          <input
            type="number"
            step="0.1"
            min="30"
            max="200"
            value={goalKg}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 30 && v <= 200) setGoalKg(v);
            }}
            className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
          />
        </label>
      </div>

      {data.length === 0 ? (
        <div className="h-[220px] flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-md text-xs text-slate-500 dark:text-slate-400">
          No weigh-ins synced yet.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <span>
              EWMA: <strong className="text-teal-700 dark:text-teal-400">{latest?.ewmaKg?.toFixed(2) ?? '—'} kg</strong>
            </span>
            <span>
              Raw: <strong className="text-slate-900 dark:text-slate-100">{latest?.weightKg.toFixed(2) ?? '—'} kg</strong>
            </span>
            <span>
              Body Fat: <strong className="text-slate-800 dark:text-slate-200">{latest?.bodyFatPct?.toFixed(1) ?? '—'}%</strong>
            </span>
            <span>
              Weigh-ins: <strong className="text-slate-800 dark:text-slate-200">{visibleData.length}</strong>
            </span>
          </div>
          <div className="h-[220px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart key={`weight-${visibleData.length}-${globalWindowDays ?? 'all'}`} data={visibleData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatShortDate}
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={{ stroke: colors.grid }}
                  minTickGap={28}
                />
                <YAxis
                  domain={domain}
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={42}
                />
                <Tooltip
                  content={<WeightTooltip goalKg={goalKg} />}
                  cursor={{ stroke: colors.axis, strokeDasharray: '4 4', strokeOpacity: 0.6 }}
                  isAnimationActive={animate}
                  animationDuration={140}
                />
                <ReferenceLine
                  y={goalKg}
                  stroke={colors.goal}
                  strokeDasharray="5 4"
                  label={{ value: `Goal ${goalKg.toFixed(1)}`, position: 'insideTopRight', fill: colors.goal, fontSize: 10 }}
                />
                <Scatter
                  dataKey="weightKg"
                  fill={colors.raw}
                  fillOpacity={0.65}
                  isAnimationActive={animate}
                  animationDuration={500}
                />
                <Line
                  type="monotone"
                  dataKey="ewmaKg"
                  stroke={colors.ewma}
                  strokeWidth={2.25}
                  dot={false}
                  activeDot={{ r: 4.5, strokeWidth: 2, stroke: isDark ? '#111A26' : '#FFFFFF', fill: colors.ewma }}
                  isAnimationActive={animate}
                  animationBegin={140}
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
