import { useEffect, useMemo } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Flame,
  HeartPulse,
  Moon,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatShortDate, useChartTheme } from './useChartTheme';
import { formatStrainRecoveryState } from './StrainRecoveryChart';
import type { StrainRecoveryPoint } from './StrainRecoveryChart';

interface StrainRecoveryBreakdownModalProps {
  data: StrainRecoveryPoint[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onClose: () => void;
}

interface ContributionDatum {
  label: string;
  group: 'Strain' | 'Recovery';
  points: number;
  detail: string;
  colorLight: string;
  colorDark: string;
}

function ContributionTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ContributionDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3 py-2 shadow-md text-xs space-y-1 backdrop-blur-xs">
      <div className="font-semibold text-slate-900 dark:text-slate-100">{d.label}</div>
      <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
        {d.group === 'Strain' ? `${d.points.toFixed(1)} strain pts` : `${d.points.toFixed(1)} weighted pts`}
      </div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{d.detail}</div>
    </div>
  );
}

export function StrainRecoveryBreakdownModal({
  data,
  selectedDate,
  onSelectDate,
  onClose,
}: StrainRecoveryBreakdownModalProps) {
  const { isDark, animate } = useChartTheme();

  const currentIdx = useMemo(() => {
    const found = data.findIndex((p) => p.date === selectedDate);
    return found >= 0 ? found : Math.max(0, data.length - 1);
  }, [data, selectedDate]);

  const point = data[currentIdx] ?? null;
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx < data.length - 1;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && hasPrev) {
        onSelectDate(data[currentIdx - 1].date);
      } else if (e.key === 'ArrowRight' && hasNext) {
        onSelectDate(data[currentIdx + 1].date);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, onSelectDate, data, currentIdx, hasPrev, hasNext]);

  // Prevent background scrolling while dialog is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (!point) return null;

  const meta = formatStrainRecoveryState(point.stateLabel);
  const strainTotal = point.strainScore ?? 0;
  const recoveryTotal = point.recoveryScore ?? 0;

  // Derive safe component shares even if viewing older cached rows
  const stressBump =
    point.stressLoadBump ??
    (point.stressLevel !== null ? Number((Math.max(0, point.stressLevel - 20) * 0.35).toFixed(1)) : 0);
  const effectiveLoad = point.effectiveLoad ?? Number((point.activityTss + stressBump).toFixed(1));
  const workoutSharePct =
    point.workoutLoadSharePct ??
    (effectiveLoad > 0 ? Number(((point.activityTss / effectiveLoad) * 100).toFixed(1)) : 0);
  const passiveStressStrainPct =
    point.passiveStressSharePct ??
    (effectiveLoad > 0 ? Number(((stressBump / effectiveLoad) * 100).toFixed(1)) : 0);

  const workoutStrainPts =
    point.strainScore !== null ? Number(((strainTotal * workoutSharePct) / 100).toFixed(1)) : 0;
  const passiveStrainPts =
    point.strainScore !== null ? Number(((strainTotal * passiveStressStrainPct) / 100).toFixed(1)) : 0;

  const hrvWeightPct = point.hrvWeightPct ?? 0;
  const sleepWeightPct = point.sleepWeightPct ?? 0;
  const stressWeightPct = point.stressWeightPct ?? 0;

  const hrvComp = point.hrvComponent ?? null;
  const sleepComp = point.sleepComponent ?? null;
  const stressComp = point.stressComponent ?? null;
  const sleepScoreRaw = point.sleepScoreRaw ?? null;

  const hrvContributionPts =
    hrvComp !== null ? Number(((hrvComp * hrvWeightPct) / 100).toFixed(1)) : 0;
  const sleepContributionPts =
    sleepComp !== null ? Number(((sleepComp * sleepWeightPct) / 100).toFixed(1)) : 0;
  const stressContributionPts =
    stressComp !== null ? Number(((stressComp * stressWeightPct) / 100).toFixed(1)) : 0;

  const sleepDeficitMin =
    point.sleepDeficitMin ??
    (point.sleepHrs !== null ? Math.round(Math.max(0, (7.5 - point.sleepHrs) * 60)) : null);
  const sleepDebt7dHrs = point.sleepDebt7dHrs ?? null;

  const barData: ContributionDatum[] = [
    {
      label: 'Workout Load',
      group: 'Strain',
      points: workoutStrainPts,
      detail: `${point.activityTss.toFixed(1)} TSS (${workoutSharePct.toFixed(0)}% of effective load)`,
      colorLight: '#D97706',
      colorDark: '#F59E0B',
    },
    {
      label: 'Passive Stress (Strain)',
      group: 'Strain',
      points: passiveStrainPts,
      detail:
        point.stressLevel !== null
          ? `Avg stress ${point.stressLevel} → +${stressBump.toFixed(1)} load units (${passiveStressStrainPct.toFixed(0)}%)`
          : 'No daytime stress reading recorded',
      colorLight: '#EA580C',
      colorDark: '#FB923C',
    },
    {
      label: 'HRV Reserve',
      group: 'Recovery',
      points: hrvContributionPts,
      detail:
        hrvComp !== null
          ? `${hrvComp.toFixed(1)} × ${hrvWeightPct.toFixed(0)}% weight`
          : 'No HRV reserve signal',
      colorLight: '#0F766E',
      colorDark: '#2DD4BF',
    },
    {
      label: 'Sleep & Debt',
      group: 'Recovery',
      points: sleepContributionPts,
      detail:
        sleepComp !== null
          ? `${sleepComp.toFixed(1)} × ${sleepWeightPct.toFixed(0)}% weight${
              sleepDebt7dHrs !== null ? ` · 7d debt ${sleepDebt7dHrs.toFixed(1)}h` : ''
            }`
          : 'No overnight sleep record',
      colorLight: '#0284C7',
      colorDark: '#38BDF8',
    },
    {
      label: 'Stress Reserve',
      group: 'Recovery',
      points: stressContributionPts,
      detail:
        stressComp !== null
          ? `${stressComp.toFixed(1)} × ${stressWeightPct.toFixed(0)}% weight`
          : 'No daytime stress reading',
      colorLight: '#7C3AED',
      colorDark: '#A78BFA',
    },
  ];

  // Build concise plain-English synthesis
  const strainDriver =
    effectiveLoad <= 0
      ? 'No recorded exertion or elevated passive stress.'
      : workoutSharePct >= 65
      ? `Workout load drove ${workoutSharePct.toFixed(0)}% of today’s acute strain (${point.activityTss.toFixed(1)} TSS).`
      : passiveStressStrainPct >= 65
      ? `Passive daytime stress drove ${passiveStressStrainPct.toFixed(0)}% of today’s strain (${point.stressLevel ?? '—'} avg stress).`
      : `Acute strain split between workout load (${workoutSharePct.toFixed(0)}%) and passive stress (${passiveStressStrainPct.toFixed(0)}%).`;

  const sleepNote =
    sleepDeficitMin !== null && sleepDeficitMin > 0
      ? `Overnight sleep fell ${sleepDeficitMin} min short of the 7.5h target${
          sleepDebt7dHrs !== null && sleepDebt7dHrs > 0
            ? ` (${sleepDebt7dHrs.toFixed(1)}h rolling 7d debt).`
            : '.'
        }`
      : sleepDebt7dHrs !== null && sleepDebt7dHrs >= 2.0
      ? `Last night hit target duration, though ${sleepDebt7dHrs.toFixed(1)}h of 7d sleep debt remains.`
      : point.sleepHrs !== null
      ? 'Overnight sleep supported recovery reserves cleanly.'
      : 'No sleep session was recorded for this date.';

  const balanceStr =
    point.balance !== null
      ? point.balance > 0
        ? `+${point.balance.toFixed(1)}`
        : point.balance.toFixed(1)
      : '—';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-xs"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sr-breakdown-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F1724] shadow-xl flex flex-col"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F1724]/95 backdrop-blur-xs flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 text-xs">
              <span className="font-medium text-teal-700 dark:text-teal-400">
                Strain vs. Recovery Breakdown
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className={`font-medium ${meta.toneClass}`}>{meta.label}</span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="font-mono text-slate-500 dark:text-slate-400">{point.confidence}</span>
            </div>
            <h2
              id="sr-breakdown-title"
              className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 font-mono"
            >
              {formatShortDate(point.date)}{' '}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                ({point.date})
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => hasPrev && onSelectDate(data[currentIdx - 1].date)}
              aria-label="Previous day"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={() => hasNext && onSelectDate(data[currentIdx + 1].date)}
              aria-label="Next day"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close breakdown modal"
              className="ml-1 p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-6">
          {/* Top KPI Strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 bg-slate-50/50 dark:bg-[#0B111A]/50">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>Acute Strain</span>
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                {point.strainScore !== null ? point.strainScore.toFixed(1) : '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {effectiveLoad.toFixed(1)} effective load
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 bg-slate-50/50 dark:bg-[#0B111A]/50">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>Recovery Reserve</span>
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {point.recoveryScore !== null ? point.recoveryScore.toFixed(1) : '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                weighted 0–100 score
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3.5 bg-slate-50/50 dark:bg-[#0B111A]/50">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Balance (Rec − Strain)</div>
              <div
                className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                  point.balance === null
                    ? 'text-slate-400'
                    : point.balance >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {balanceStr}
              </div>
              <div className={`text-[10px] font-medium truncate ${meta.toneClass}`}>{meta.label}</div>
            </div>
          </div>

          {/* Side-by-side Proportional Composition */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Acute Strain Composition */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-4">
              <div className="space-y-0.5">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Acute Strain Composition</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  100 × (1 − e^(−effectiveLoad / 110))
                </p>
              </div>

              {/* Stacked share bar */}
              <div className="h-3 w-full rounded-sm bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                {effectiveLoad > 0 && (
                  <>
                    <div
                      className="h-full bg-amber-500 dark:bg-amber-400"
                      style={{
                        width: `${workoutSharePct}%`,
                        transition: animate ? 'width 550ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
                      }}
                      title={`Workout load: ${workoutSharePct.toFixed(1)}%`}
                    />
                    <div
                      className="h-full bg-orange-600 dark:bg-orange-500"
                      style={{
                        width: `${passiveStressStrainPct}%`,
                        transition: animate ? 'width 550ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
                      }}
                      title={`Passive stress: ${passiveStressStrainPct.toFixed(1)}%`}
                    />
                  </>
                )}
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 dark:bg-amber-400 shrink-0" />
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        Workout Load (TSS)
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {point.activityTss.toFixed(1)} load units
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {workoutSharePct.toFixed(0)}%
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {workoutStrainPts.toFixed(1)} pts
                    </div>
                  </div>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-xs bg-orange-600 dark:bg-orange-500 shrink-0" />
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        Passive Daytime Stress
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {point.stressLevel !== null
                          ? `stress ${point.stressLevel} → +${stressBump.toFixed(1)} units`
                          : 'unrecorded'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {passiveStressStrainPct.toFixed(0)}%
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {passiveStrainPts.toFixed(1)} pts
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Recovery Reserve Composition */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 space-y-4">
              <div className="space-y-0.5">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <HeartPulse className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Recovery Reserve Composition</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Normalized weights across observed signals
                </p>
              </div>

              {/* Stacked share bar */}
              <div className="h-3 w-full rounded-sm bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div
                  className="h-full bg-teal-600 dark:bg-teal-400"
                  style={{
                    width: `${hrvWeightPct}%`,
                    transition: animate ? 'width 550ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
                  }}
                  title={`HRV reserve weight: ${hrvWeightPct.toFixed(1)}%`}
                />
                <div
                  className="h-full bg-sky-600 dark:bg-sky-400"
                  style={{
                    width: `${sleepWeightPct}%`,
                    transition: animate ? 'width 550ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
                  }}
                  title={`Sleep weight: ${sleepWeightPct.toFixed(1)}%`}
                />
                <div
                  className="h-full bg-violet-600 dark:bg-violet-400"
                  style={{
                    width: `${stressWeightPct}%`,
                    transition: animate ? 'width 550ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
                  }}
                  title={`Stress reserve weight: ${stressWeightPct.toFixed(1)}%`}
                />
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 dark:bg-teal-400 shrink-0" />
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        Resting HRV Reserve
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {point.hrvMs !== null ? `${point.hrvMs} ms` : '—'}
                        {point.hrvZ !== null
                          ? ` · z ${point.hrvZ > 0 ? `+${point.hrvZ.toFixed(2)}` : point.hrvZ.toFixed(2)}`
                          : point.hrvSource === 'baseline_band'
                          ? ' · band'
                          : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {hrvWeightPct.toFixed(0)}%
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      +{hrvContributionPts.toFixed(1)} pts
                    </div>
                  </div>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 dark:bg-sky-400 shrink-0" />
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        Sleep &amp; Sleep Debt
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {point.sleepHrs !== null ? `${point.sleepHrs.toFixed(1)}h` : '—'}
                        {sleepScoreRaw !== null ? ` · score ${Math.round(sleepScoreRaw)}` : ''}
                        {sleepDebt7dHrs !== null ? ` · ${sleepDebt7dHrs.toFixed(1)}h debt` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {sleepWeightPct.toFixed(0)}%
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      +{sleepContributionPts.toFixed(1)} pts
                    </div>
                  </div>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-xs bg-violet-600 dark:bg-violet-400 shrink-0" />
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        Passive Stress Reserve
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {point.stressLevel !== null ? `avg stress ${point.stressLevel}` : 'unrecorded'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {stressWeightPct.toFixed(0)}%
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      +{stressContributionPts.toFixed(1)} pts
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Sleep Debt Context Strip */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-md px-4 py-3 bg-slate-50/40 dark:bg-[#0B111A]/40 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <Moon className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>
                Single-night shortfall vs. 7.5h target:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {sleepDeficitMin !== null ? `${sleepDeficitMin} min` : '—'}
                </strong>
              </span>
            </div>
            <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
              7-day rolling sleep debt:{' '}
              <strong
                className={
                  sleepDebt7dHrs !== null && sleepDebt7dHrs >= 4
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-900 dark:text-slate-100'
                }
              >
                {sleepDebt7dHrs !== null ? `${sleepDebt7dHrs.toFixed(1)}h` : '—'}
              </strong>
            </div>
          </div>

          {/* Relative Contribution Horizontal Bar Chart */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">
                Relative Point Contributions
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Strain pts vs. weighted recovery pts
              </span>
            </div>
            <div className="h-[195px] w-full min-w-0 border border-slate-100 dark:border-slate-800/80 rounded-md p-2 bg-slate-50/40 dark:bg-[#0B111A]/30">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  key={`srb-${point.date}`}
                  data={barData}
                  layout="vertical"
                  margin={{ top: 6, right: 18, left: 10, bottom: 2 }}
                >
                  <CartesianGrid
                    stroke={isDark ? '#1E293B' : '#E2E8F0'}
                    strokeDasharray="3 3"
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    domain={[0, 'dataMax + 6']}
                    tick={{ fontSize: 10, fill: isDark ? '#94A3B8' : '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={132}
                    tick={{ fontSize: 11, fill: isDark ? '#CBD5E1' : '#334155' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip content={<ContributionTooltip />} cursor={{ fill: isDark ? '#1E293B' : '#F1F5F9', fillOpacity: 0.6 }} />
                  <Bar
                    dataKey="points"
                    radius={[0, 3, 3, 0]}
                    barSize={18}
                    isAnimationActive={animate}
                    animationDuration={480}
                  >
                    {barData.map((entry) => (
                      <Cell
                        key={entry.label}
                        fill={isDark ? entry.colorDark : entry.colorLight}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Plain-English Summary */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            <p>{strainDriver}</p>
            <p>
              {sleepNote} {meta.guidance}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
