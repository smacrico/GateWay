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
import { SlidersHorizontal } from 'lucide-react';
import { formatShortDate, useChartTheme } from './useChartTheme';
import { StrainRecoveryBreakdownModal } from './StrainRecoveryBreakdownModal';
import type { JournalEntry } from '../utils/journalMeta';
import { getJournalMarkerColor } from '../utils/journalMeta';

export interface StrainRecoveryPoint {
  date: string;
  strainScore: number | null;
  recoveryScore: number | null;
  balance: number | null;
  confidence: string;
  stateLabel: string;
  activityTss: number;
  stressLoadBump?: number;
  effectiveLoad?: number;
  workoutLoadSharePct?: number;
  passiveStressSharePct?: number;
  stressLevel: number | null;
  hrvMs: number | null;
  hrvZ: number | null;
  hrvSource: string | null;
  hrvComponent?: number | null;
  hrvWeightPct?: number;
  sleepHrs: number | null;
  sleepScoreRaw?: number | null;
  sleepDeficitMin?: number | null;
  sleepDebt7dHrs?: number | null;
  sleepComponent?: number | null;
  sleepWeightPct?: number;
  stressComponent?: number | null;
  stressWeightPct?: number;
}

const STATE_META: Record<string, { label: string; guidance: string; toneClass: string }> = {
  overreaching: {
    label: 'Overreaching',
    guidance: 'Acute strain far exceeds resting reserves — favor easy recovery.',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  recovery_day: {
    label: 'Recovery Day',
    guidance: 'Low strain protecting suppressed recovery — keep effort light.',
    toneClass: 'text-sky-700 dark:text-sky-400',
  },
  primed_low_strain: {
    label: 'Primed & Rested',
    guidance: 'High reserves with low recent strain — good window for key work.',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
  optimal_build: {
    label: 'Optimal Build',
    guidance: 'Exertion tracks available recovery reserves productively.',
    toneClass: 'text-teal-700 dark:text-teal-400',
  },
  balanced: {
    label: 'Balanced',
    guidance: 'Acute strain and recovery reserves are closely aligned.',
    toneClass: 'text-slate-700 dark:text-slate-300',
  },
  insufficient_data: {
    label: 'Insufficient Data',
    guidance: 'Missing strain or recovery signals for this date.',
    toneClass: 'text-slate-500 dark:text-slate-400',
  },
};

export function formatStrainRecoveryState(stateLabel: string): {
  label: string;
  guidance: string;
  toneClass: string;
} {
  return (
    STATE_META[stateLabel] ?? {
      label: stateLabel.replace(/_/g, ' '),
      guidance: 'Calculated daily balance between acute strain and recovery reserve.',
      toneClass: 'text-slate-600 dark:text-slate-300',
    }
  );
}

interface StrainRecoveryTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: StrainRecoveryPoint }>;
}

function StrainRecoveryTooltip({ active, payload }: StrainRecoveryTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;

  const meta = formatStrainRecoveryState(p.stateLabel);
  const balanceStr =
    p.balance !== null ? (p.balance > 0 ? `+${p.balance.toFixed(1)}` : p.balance.toFixed(1)) : '—';

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3.5 py-2.5 shadow-md text-xs space-y-2 backdrop-blur-xs min-w-[235px]">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
          {formatShortDate(p.date)}
        </span>
        <span className={`font-medium text-[11px] ${meta.toneClass}`}>{meta.label}</span>
      </div>

      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Acute Strain</span>
          <span className="font-semibold text-amber-700 dark:text-amber-400">
            {p.strainScore !== null ? p.strainScore.toFixed(1) : '—'}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Recovery Reserve</span>
          <span className="font-semibold text-teal-700 dark:text-teal-400">
            {p.recoveryScore !== null ? p.recoveryScore.toFixed(1) : '—'}
          </span>
        </div>
        <div className="flex justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
          <span className="font-sans text-slate-500 dark:text-slate-400">Balance (Rec − Strain)</span>
          <span
            className={
              p.balance === null
                ? 'text-slate-400'
                : p.balance >= 0
                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                : 'text-rose-700 dark:text-rose-400 font-semibold'
            }
          >
            {balanceStr}
          </span>
        </div>
      </div>

      <div className="space-y-0.5 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
        <div className="flex justify-between gap-3">
          <span className="font-sans">Activity TSS</span>
          <span>{p.activityTss.toFixed(1)}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans">Avg Stress</span>
          <span>{p.stressLevel !== null ? p.stressLevel : '—'}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans">HRV</span>
          <span>
            {p.hrvMs !== null ? `${p.hrvMs} ms` : '—'}
            {p.hrvZ !== null
              ? ` (z ${p.hrvZ > 0 ? `+${p.hrvZ.toFixed(2)}` : p.hrvZ.toFixed(2)})`
              : p.hrvSource === 'baseline_band'
              ? ' (band)'
              : ''}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans">Sleep</span>
          <span>{p.sleepHrs !== null ? `${p.sleepHrs.toFixed(1)}h` : '—'}</span>
        </div>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5">
        {meta.guidance}
      </p>
    </div>
  );
}

export function StrainRecoveryChart({
  data,
  globalWindowDays,
  journalByDate,
  onSelectJournalDate,
}: {
  data: StrainRecoveryPoint[];
  globalWindowDays?: 14 | 28 | 90 | 180;
  journalByDate?: Map<string, JournalEntry>;
  onSelectJournalDate?: (date: string) => void;
}) {
  const { isDark, animate } = useChartTheme();
  const [windowDays, setWindowDays] = useState<14 | 28 | 90 | 180>(globalWindowDays ?? 28);
  const [showStrain, setShowStrain] = useState(true);
  const [showRecovery, setShowRecovery] = useState(true);
  const [showBalance, setShowBalance] = useState(true);
  const [modalDate, setModalDate] = useState<string | null>(null);

  useEffect(() => {
    if (globalWindowDays !== undefined) setWindowDays(globalWindowDays);
  }, [globalWindowDays]);

  const visible = useMemo(() => data.slice(-windowDays), [data, windowDays]);
  const latest = useMemo(() => {
    for (let i = visible.length - 1; i >= 0; i -= 1) {
      if (visible[i].strainScore !== null || visible[i].recoveryScore !== null) {
        return visible[i];
      }
    }
    return visible.length > 0 ? visible[visible.length - 1] : null;
  }, [visible]);

  const latestMeta = latest ? formatStrainRecoveryState(latest.stateLabel) : null;

  const colors = isDark
    ? {
        grid: '#1E293B',
        axis: '#94A3B8',
        strain: '#F59E0B',
        recovery: '#2DD4BF',
        balance: '#A78BFA',
        zero: '#475569',
      }
    : {
        grid: '#E2E8F0',
        axis: '#64748B',
        strain: '#D97706',
        recovery: '#0F766E',
        balance: '#7C3AED',
        zero: '#94A3B8',
      };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Strain vs. Recovery Reserve
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Daily acute exertion (TSS + daytime stress) compared against resting HRV, sleep, and stress reserves (
            <span className="font-mono">strain-recovery-v1.0</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowStrain((v) => !v)}
              aria-pressed={showStrain}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                showStrain
                  ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              Strain
            </button>
            <button
              type="button"
              onClick={() => setShowRecovery((v) => !v)}
              aria-pressed={showRecovery}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                showRecovery
                  ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              Recovery
            </button>
            <button
              type="button"
              onClick={() => setShowBalance((v) => !v)}
              aria-pressed={showBalance}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                showBalance
                  ? 'border-violet-300 dark:border-violet-800 bg-violet-50/70 dark:bg-violet-950/30 text-violet-800 dark:text-violet-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              Balance
            </button>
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

          {latest && (
            <div className="flex items-center gap-1.5">
              {onSelectJournalDate && (
                <button
                  type="button"
                  onClick={() => onSelectJournalDate(latest.date)}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300 hover:bg-teal-100/70 dark:hover:bg-teal-900/40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {journalByDate?.get(latest.date) ? 'Edit Journal' : 'Log Journal'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setModalDate(latest.date)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Breakdown</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-[250px] flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-md text-xs text-slate-500 dark:text-slate-400">
          No strain vs. recovery data yet. Load a mock history or run a live Garmin sync to calculate daily scores.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-0.5">
            <button
              type="button"
              onClick={() => latest && setModalDate(latest.date)}
              className="text-left border border-slate-200 dark:border-slate-800 hover:border-amber-400/70 dark:hover:border-amber-600/70 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Latest Strain</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                {latest?.strainScore !== null && latest?.strainScore !== undefined
                  ? latest.strainScore.toFixed(1)
                  : '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {latest ? `TSS ${latest.activityTss.toFixed(1)} · view details` : '—'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => latest && setModalDate(latest.date)}
              className="text-left border border-slate-200 dark:border-slate-800 hover:border-teal-400/70 dark:hover:border-teal-600/70 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Latest Recovery</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {latest?.recoveryScore !== null && latest?.recoveryScore !== undefined
                  ? latest.recoveryScore.toFixed(1)
                  : '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {latest?.hrvMs !== null && latest?.hrvMs !== undefined ? `HRV ${latest.hrvMs} ms · view details` : 'HRV —'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => latest && setModalDate(latest.date)}
              className="text-left border border-slate-200 dark:border-slate-800 hover:border-violet-400/70 dark:hover:border-violet-600/70 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40 transition-colors cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Balance (Rec − Strain)</div>
              <div
                className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${
                  latest?.balance === null || latest?.balance === undefined
                    ? 'text-slate-400'
                    : latest.balance >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {latest?.balance !== null && latest?.balance !== undefined
                  ? latest.balance > 0
                    ? `+${latest.balance.toFixed(1)}`
                    : latest.balance.toFixed(1)
                  : '—'}
              </div>
              <div className={`text-[10px] font-medium truncate ${latestMeta?.toneClass ?? 'text-slate-400'}`}>
                {latestMeta?.label ?? '—'}
              </div>
            </button>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Calibration</div>
              <div className="mt-0.5 font-mono text-base font-semibold text-slate-900 dark:text-slate-100">
                {latest?.confidence ?? '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {latest?.date ?? '—'}
              </div>
            </div>
          </div>

          <div className="h-[250px] w-full min-w-0 cursor-pointer">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                key={`sr-${windowDays}-${data.length}`}
                data={visible}
                margin={{ top: 8, right: showBalance ? 4 : 8, left: -12, bottom: 0 }}
                onClick={(state) => {
                  const clickedLabel = state?.activeLabel;
                  if (typeof clickedLabel === 'string' && clickedLabel.length > 0) {
                    setModalDate(clickedLabel);
                  }
                }}
              >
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
                  yAxisId="score"
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                {showBalance && (
                  <YAxis
                    yAxisId="bal"
                    orientation="right"
                    domain={[-80, 80]}
                    tick={{ fontSize: 11, fill: colors.axis }}
                    tickLine={false}
                    axisLine={false}
                    width={36}
                  />
                )}
                <Tooltip
                  content={<StrainRecoveryTooltip />}
                  cursor={{ stroke: colors.zero, strokeDasharray: '4 4', strokeOpacity: 0.7 }}
                  isAnimationActive={animate}
                  animationDuration={140}
                />
                {showBalance && (
                  <ReferenceLine
                    yAxisId="bal"
                    y={0}
                    stroke={colors.zero}
                    strokeDasharray="4 4"
                    strokeOpacity={0.65}
                  />
                )}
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
                          yAxisId="score"
                          x={pt.date}
                          stroke={getJournalMarkerColor(entry.tags, isDark)}
                          strokeDasharray="2 3"
                          strokeOpacity={0.65}
                        />
                      );
                    })}
                {showStrain && (
                  <Bar
                    yAxisId="score"
                    dataKey="strainScore"
                    fill={colors.strain}
                    fillOpacity={isDark ? 0.55 : 0.45}
                    radius={[2, 2, 0, 0]}
                    maxBarSize={windowDays <= 28 ? 16 : 8}
                    isAnimationActive={animate}
                    animationBegin={60}
                    animationDuration={620}
                  />
                )}
                {showRecovery && (
                  <Line
                    yAxisId="score"
                    type="monotone"
                    dataKey="recoveryScore"
                    stroke={colors.recovery}
                    strokeWidth={2.25}
                    dot={windowDays <= 28 ? { r: 2.25, fill: colors.recovery, strokeWidth: 0 } : false}
                    activeDot={{
                      r: 4.5,
                      strokeWidth: 2,
                      stroke: isDark ? '#111A26' : '#FFFFFF',
                      fill: colors.recovery,
                    }}
                    connectNulls
                    isAnimationActive={animate}
                    animationBegin={160}
                    animationDuration={720}
                  />
                )}
                {showBalance && (
                  <Line
                    yAxisId="bal"
                    type="monotone"
                    dataKey="balance"
                    stroke={colors.balance}
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{
                      r: 4,
                      strokeWidth: 2,
                      stroke: isDark ? '#111A26' : '#FFFFFF',
                      fill: colors.balance,
                    }}
                    connectNulls
                    isAnimationActive={animate}
                    animationBegin={240}
                    animationDuration={780}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Click any day on the chart or any metric card above to inspect workout load, passive stress, HRV reserve, and sleep debt contributions.
          </p>
        </>
      )}

      {modalDate && data.length > 0 && (
        <StrainRecoveryBreakdownModal
          data={data}
          selectedDate={modalDate}
          onSelectDate={setModalDate}
          onClose={() => setModalDate(null)}
        />
      )}
    </section>
  );
}
