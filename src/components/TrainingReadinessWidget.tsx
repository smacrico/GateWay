import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatShortDate, useChartTheme } from './useChartTheme';

export interface TrainingReadinessPoint {
  date: string;
  score: number;
  tier: string;
  limiter: string | null;
  confidence: string;
  factorsPresent: number;
  sleepFactor: number | null;
  recoveryFactor: number | null;
  loadFactor: number | null;
  stressFactor: number | null;
  sleepHrs: number | null;
  sleepScoreRaw: number | null;
  sleepDebt7dHrs: number | null;
  hrvMs: number | null;
  hrvZ: number | null;
  hrvSource: string | null;
  pmcCtl: number | null;
  pmcAtl: number | null;
  pmcTsb: number | null;
  acwr: number | null;
  stressToday: number | null;
  stress3dAvg: number | null;
}

const TIER_META: Record<
  string,
  { label: string; strokeLight: string; strokeDark: string; textClass: string; guidance: string }
> = {
  prime: {
    label: 'Prime',
    strokeLight: '#4A806A',
    strokeDark: '#74A892',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    guidance: 'All major readiness reserves align strongly — ideal day for high-intensity or key progression work.',
  },
  high: {
    label: 'High',
    strokeLight: '#3B7A91',
    strokeDark: '#6BA3BE',
    textClass: 'text-teal-700 dark:text-teal-400',
    guidance: 'Solid recovery capacity across your signals — well positioned to execute planned training load.',
  },
  moderate: {
    label: 'Moderate',
    strokeLight: '#9E7F43',
    strokeDark: '#C7A972',
    textClass: 'text-amber-700 dark:text-amber-400',
    guidance: 'Readiness is serviceable but slightly constrained — keep intensity controlled and monitor perceived effort.',
  },
  low: {
    label: 'Low',
    strokeLight: '#B5795E',
    strokeDark: '#C9906F',
    textClass: 'text-orange-700 dark:text-orange-400',
    guidance: 'Accumulated strain or incomplete recovery is suppressing readiness — favor Zone 1–2 aerobic movement.',
  },
  poor: {
    label: 'Poor',
    strokeLight: '#A35E53',
    strokeDark: '#C48176',
    textClass: 'text-rose-700 dark:text-rose-400',
    guidance: 'Multiple recovery pillars are deeply depleted — prioritize rest, hydration, and earlier sleep.',
  },
};

const LIMITER_COPY: Record<string, string> = {
  sleep: 'Sleep quality and 7-day debt are currently the primary constraint.',
  recovery: 'Autonomic HRV reserve is currently the primary constraint.',
  load: 'Recent acute training load relative to chronic base is the primary constraint.',
  stress: 'Elevated 3-day daytime stress history is currently the primary constraint.',
};

export function formatTrainingReadinessTier(tier: string) {
  return (
    TIER_META[tier] ?? {
      label: tier.replace(/_/g, ' '),
      strokeLight: '#64748B',
      strokeDark: '#94A3B8',
      textClass: 'text-slate-700 dark:text-slate-300',
      guidance: 'Composite readiness across sleep, recovery, acute load, and stress history.',
    }
  );
}

function factorBarColor(score: number | null): string {
  if (score === null) return 'bg-slate-300 dark:bg-slate-700';
  if (score >= 80) return 'bg-emerald-600 dark:bg-emerald-400';
  if (score >= 65) return 'bg-teal-600 dark:bg-teal-400';
  if (score >= 45) return 'bg-amber-500 dark:bg-amber-400';
  return 'bg-rose-600 dark:bg-rose-400';
}

interface ReadinessTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: TrainingReadinessPoint }>;
}

function ReadinessTooltip({ active, payload }: ReadinessTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  const meta = formatTrainingReadinessTier(p.tier);

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3.5 py-2.5 shadow-md text-xs space-y-1.5 backdrop-blur-xs min-w-[215px]">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
          {formatShortDate(p.date)}
        </span>
        <span className={`font-medium text-[11px] ${meta.textClass}`}>
          {meta.label} · {p.score}
        </span>
      </div>
      <div className="space-y-1 font-mono tabular-nums text-[11px]">
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Recovery (HRV)</span>
          <span className="text-slate-800 dark:text-slate-200">
            {p.recoveryFactor !== null ? p.recoveryFactor.toFixed(0) : '—'}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Sleep + Debt</span>
          <span className="text-slate-800 dark:text-slate-200">
            {p.sleepFactor !== null ? p.sleepFactor.toFixed(0) : '—'}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Acute Load</span>
          <span className="text-slate-800 dark:text-slate-200">
            {p.loadFactor !== null ? p.loadFactor.toFixed(0) : '—'}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Stress History</span>
          <span className="text-slate-800 dark:text-slate-200">
            {p.stressFactor !== null ? p.stressFactor.toFixed(0) : '—'}
          </span>
        </div>
      </div>
    </div>
  );
}

function ReadinessDial({
  score,
  tier,
  delta,
  isDark,
  animate,
}: {
  score: number;
  tier: string;
  delta: number | null;
  isDark: boolean;
  animate: boolean;
}) {
  const meta = formatTrainingReadinessTier(tier);
  const clamped = Math.max(1, Math.min(100, score));
  const strokeColor = isDark ? meta.strokeDark : meta.strokeLight;
  const trackColor = isDark ? '#2B3945' : '#D2DCE0';

  // 240-degree radial gauge arc centered at (80, 80) with radius 62
  const r = 62;
  const circumference = 2 * Math.PI * r;
  const arcFraction = 240 / 360;
  const arcLength = circumference * arcFraction;
  const filledLength = arcLength * (clamped / 100);

  return (
    <div className="flex flex-col items-center justify-center shrink-0">
      <div className="relative w-[168px] h-[146px] flex items-center justify-center">
        <svg
          width="168"
          height="168"
          viewBox="0 0 160 160"
          className="absolute inset-0 -top-2 overflow-visible"
          role="img"
          aria-label={`Training Readiness score ${score} out of 100, ${meta.label}`}
        >
          <g transform="rotate(150 80 80)">
            <circle
              cx="80"
              cy="80"
              r={r}
              fill="none"
              stroke={trackColor}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={`${arcLength} ${circumference}`}
            />
            <circle
              cx="80"
              cy="80"
              r={r}
              fill="none"
              stroke={strokeColor}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={`${filledLength} ${circumference}`}
              style={
                animate
                  ? { transition: 'stroke-dasharray 700ms cubic-bezier(0.22, 1, 0.36, 1), stroke 250ms ease' }
                  : undefined
              }
            />
          </g>
        </svg>

        <div className="text-center pt-1">
          <div className="font-mono text-4xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-100 leading-none">
            {score}
          </div>
          <div className={`mt-1.5 text-xs font-semibold tracking-tight ${meta.textClass}`}>
            {meta.label}
          </div>
          <div className="mt-1 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
            {delta === null
              ? 'out of 100'
              : delta === 0
              ? 'flat vs prev'
              : `${delta > 0 ? `+${delta}` : delta} vs prev`}
          </div>
        </div>
      </div>
    </div>
  );
}

export function TrainingReadinessWidget({
  data,
  globalWindowDays,
}: {
  data: TrainingReadinessPoint[];
  globalWindowDays?: 14 | 28 | 90 | 180;
}) {
  const { isDark, palette, animate } = useChartTheme();
  const [windowDays, setWindowDays] = useState<14 | 28 | 90>(
    globalWindowDays === 14 || globalWindowDays === 28 || globalWindowDays === 90 ? globalWindowDays : 28
  );

  useEffect(() => {
    if (globalWindowDays === 14 || globalWindowDays === 28 || globalWindowDays === 90) {
      setWindowDays(globalWindowDays);
    } else if (globalWindowDays === 180) {
      setWindowDays(90);
    }
  }, [globalWindowDays]);

  const visible = useMemo(() => data.slice(-windowDays), [data, windowDays]);
  const latest = data.length > 0 ? data[data.length - 1] : null;
  const previous = data.length > 1 ? data[data.length - 2] : null;
  const delta = latest && previous ? latest.score - previous.score : null;
  const meta = latest ? formatTrainingReadinessTier(latest.tier) : null;

  const factors = useMemo(() => {
    if (!latest) return [];
    return [
      {
        key: 'recovery',
        label: 'Recovery Reserve',
        weight: '30%',
        score: latest.recoveryFactor,
        detail:
          latest.hrvMs !== null
            ? `${latest.hrvMs} ms${
                latest.hrvZ !== null
                  ? ` · z ${latest.hrvZ > 0 ? `+${latest.hrvZ.toFixed(2)}` : latest.hrvZ.toFixed(2)}`
                  : latest.hrvSource === 'baseline_band'
                  ? ' · band'
                  : ''
              }`
            : 'No HRV night',
      },
      {
        key: 'sleep',
        label: 'Sleep & 7d Debt',
        weight: '28%',
        score: latest.sleepFactor,
        detail:
          latest.sleepHrs !== null
            ? `${latest.sleepHrs.toFixed(1)}h${
                latest.sleepScoreRaw !== null ? ` · score ${Math.round(latest.sleepScoreRaw)}` : ''
              }${
                latest.sleepDebt7dHrs !== null && latest.sleepDebt7dHrs > 0
                  ? ` · ${latest.sleepDebt7dHrs.toFixed(1)}h debt`
                  : ''
              }`
            : 'No sleep record',
      },
      {
        key: 'load',
        label: 'Acute Load Balance',
        weight: '22%',
        score: latest.loadFactor,
        detail:
          latest.pmcTsb !== null
            ? `TSB ${latest.pmcTsb > 0 ? `+${latest.pmcTsb.toFixed(1)}` : latest.pmcTsb.toFixed(1)}${
                latest.acwr !== null ? ` · ACWR ${latest.acwr.toFixed(2)}` : ''
              }`
            : 'No load history',
      },
      {
        key: 'stress',
        label: 'Stress History (3d)',
        weight: '20%',
        score: latest.stressFactor,
        detail:
          latest.stress3dAvg !== null
            ? `3d avg ${latest.stress3dAvg.toFixed(0)}${
                latest.stressToday !== null ? ` · today ${latest.stressToday}` : ''
              }`
            : 'No stress readings',
      },
    ];
  }, [latest]);

  const colors = {
    grid: palette.grid,
    axis: palette.axis,
    stroke: isDark ? (meta?.strokeDark ?? palette.accent) : (meta?.strokeLight ?? palette.accent),
    ref: palette.zeroLine,
    dotStroke: palette.surface,
  };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span className="font-medium text-teal-700 dark:text-teal-400">Training Readiness Indicator</span>
            {latest && (
              <>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="font-mono text-slate-500 dark:text-slate-400">{latest.date}</span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {latest.factorsPresent}/4 pillars · {latest.confidence}
                </span>
              </>
            )}
          </div>
          <h2 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Composite readiness from sleep, HRV recovery, acute load, and stress history
          </h2>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg shrink-0">
          {([14, 28, 90] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWindowDays(w)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md tabular-nums cursor-pointer transition-colors ${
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

      {!latest ? (
        <div className="h-[180px] flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-md text-xs text-slate-500 dark:text-slate-400 px-4 text-center">
          No Training Readiness score yet. Load a mock history or run a live Garmin sync to combine sleep, recovery, acute load, and stress signals.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Gauge */}
          <div className="lg:col-span-3 flex flex-col items-center justify-center border-b lg:border-b-0 lg:border-r border-slate-100 dark:border-slate-800/80 pb-5 lg:pb-0 lg:pr-5">
            <ReadinessDial
              score={latest.score}
              tier={latest.tier}
              delta={delta}
              isDark={isDark}
              animate={animate}
            />
            <span className="mt-1 font-mono text-[10px] text-slate-400 dark:text-slate-500">
              training-readiness-v1.0
            </span>
          </div>

          {/* 4 Factor Breakdown */}
          <div className="lg:col-span-5 space-y-3.5">
            {factors.map((f) => {
              const isLimiter = latest.limiter === f.key;
              return (
                <div key={f.key} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {f.label}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                        {f.weight}
                      </span>
                      {isLimiter && (
                        <span className="text-[10px] font-medium text-amber-700 dark:text-amber-400 shrink-0">
                          · limiter
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                      {f.score !== null ? Math.round(f.score) : '—'}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${factorBarColor(f.score)}`}
                      style={{
                        width: `${f.score !== null ? Math.max(4, Math.min(100, f.score)) : 0}%`,
                        transition: animate ? 'width 600ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
                      }}
                    />
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {f.detail}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Trend Sparkline */}
          <div className="lg:col-span-4 space-y-2 border-t lg:border-t-0 lg:border-l border-slate-100 dark:border-slate-800/80 pt-4 lg:pt-0 lg:pl-5">
            <div className="flex items-baseline justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">{windowDays}-day trend</span>
              <span className="font-mono tabular-nums">
                avg{' '}
                {visible.length > 0
                  ? Math.round(visible.reduce((s, p) => s + p.score, 0) / visible.length)
                  : '—'}
              </span>
            </div>
            <div className="h-[168px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  key={`tr-${windowDays}-${data.length}`}
                  data={visible}
                  margin={{ top: 8, right: 6, left: -24, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="trFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={colors.stroke} stopOpacity={isDark ? 0.28 : 0.22} />
                      <stop offset="100%" stopColor={colors.stroke} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={formatShortDate}
                    tick={{ fontSize: 10, fill: colors.axis }}
                    tickLine={false}
                    axisLine={{ stroke: colors.grid }}
                    minTickGap={26}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[25, 50, 75, 100]}
                    tick={{ fontSize: 10, fill: colors.axis }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <ReferenceLine y={80} stroke={colors.ref} strokeDasharray="3 3" strokeOpacity={0.5} />
                  <ReferenceLine y={65} stroke={colors.ref} strokeDasharray="3 3" strokeOpacity={0.35} />
                  <Tooltip
                    content={<ReadinessTooltip />}
                    cursor={{ stroke: colors.ref, strokeDasharray: '4 4', strokeOpacity: 0.7 }}
                    isAnimationActive={animate}
                    animationDuration={140}
                  />
                  <Area
                    type="monotone"
                    dataKey="score"
                    stroke={colors.stroke}
                    strokeWidth={2}
                    fill="url(#trFill)"
                    dot={windowDays <= 14 ? { r: 2.25, fill: colors.stroke, strokeWidth: 0 } : false}
                    activeDot={{
                      r: 4,
                      strokeWidth: 2,
                      stroke: colors.dotStroke,
                      fill: colors.stroke,
                    }}
                    isAnimationActive={animate}
                    animationDuration={650}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {latest && meta && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-400 leading-relaxed flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span>{meta.guidance}</span>
          {latest.limiter && LIMITER_COPY[latest.limiter] && (
            <span className="text-slate-500 dark:text-slate-400">{LIMITER_COPY[latest.limiter]}</span>
          )}
        </div>
      )}
    </section>
  );
}
