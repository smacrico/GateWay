import { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { PmcPoint } from './PerformanceManagementChart';
import { formatShortDate, useChartTheme } from './useChartTheme';

interface RaceTaperPlannerProps {
  pmc: PmcPoint[];
}

interface SimPoint {
  date: string;
  ctl: number;
  atl: number;
  tsb: number;
  plannedLoad: number;
  phase: 'Build' | 'Taper' | 'Race Day' | 'Recovery';
}

function addDaysIso(iso: string, delta: number): string {
  const parts = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta));
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 14;
  return Math.round((b - a) / 86400000);
}

export function RaceTaperPlanner({ pmc }: RaceTaperPlannerProps) {
  const { isDark, animate } = useChartTheme();
  const latest = pmc.length > 0 ? pmc[pmc.length - 1] : null;
  const anchorDate = latest?.date ?? new Date().toISOString().slice(0, 10);

  const [daysUntilRace, setDaysUntilRace] = useState<number>(14);
  const [taperDays, setTaperDays] = useState<number>(10);
  const [volumeReductionPct, setVolumeReductionPct] = useState<number>(50);

  const raceDate = useMemo(() => addDaysIso(anchorDate, daysUntilRace), [anchorDate, daysUntilRace]);

  const simulation = useMemo(() => {
    if (!latest) return null;

    // Estimate current steady baseline daily load from recent 14d average (fallback to CTL)
    const recentSlice = pmc.slice(-14);
    const avgLoad =
      recentSlice.length > 0
        ? recentSlice.reduce((sum, p) => sum + p.load, 0) / recentSlice.length
        : latest.ctl;
    const baseDailyLoad = Math.max(20, Math.round(avgLoad || latest.ctl || 55));
    const effectiveTaper = Math.min(taperDays, daysUntilRace);
    const taperStartDay = Math.max(1, daysUntilRace - effectiveTaper + 1);

    const kCtl = 1 - Math.exp(-1 / 42);
    const kAtl = 1 - Math.exp(-1 / 7);

    let ctl = latest.ctl;
    let atl = latest.atl;
    const points: SimPoint[] = [
      {
        date: latest.date,
        ctl: Number(ctl.toFixed(1)),
        atl: Number(atl.toFixed(1)),
        tsb: Number((ctl - atl).toFixed(1)),
        plannedLoad: Number(latest.load.toFixed(1)),
        phase: 'Build',
      },
    ];

    const horizon = daysUntilRace + 3;
    for (let d = 1; d <= horizon; d += 1) {
      let phase: SimPoint['phase'] = 'Build';
      let load = baseDailyLoad;
      if (d === daysUntilRace) {
        phase = 'Race Day';
        load = Math.round(baseDailyLoad * 1.45);
      } else if (d > daysUntilRace) {
        phase = 'Recovery';
        load = Math.round(baseDailyLoad * 0.25);
      } else if (d >= taperStartDay) {
        phase = 'Taper';
        const progress = (d - taperStartDay) / Math.max(1, effectiveTaper - 1);
        // Progressive exponential-like drop towards reduced taper volume
        const factor = 1 - (volumeReductionPct / 100) * (0.55 + 0.45 * progress);
        load = Math.round(baseDailyLoad * Math.max(0.15, factor));
      }

      // Compute pre-race form on race morning (prior day's CTL - ATL)
      const raceMorningTsb = ctl - atl;
      ctl = ctl + (load - ctl) * kCtl;
      atl = atl + (load - atl) * kAtl;

      points.push({
        date: addDaysIso(latest.date, d),
        ctl: Number(ctl.toFixed(1)),
        atl: Number(atl.toFixed(1)),
        tsb: Number((d === daysUntilRace ? raceMorningTsb : ctl - atl).toFixed(1)),
        plannedLoad: load,
        phase,
      });
    }

    const racePoint = points[daysUntilRace];
    const ctlRetentionPct =
      latest.ctl > 0 ? Number(((racePoint.ctl / latest.ctl) * 100).toFixed(1)) : 100;
    const raceWeekLoads = points
      .slice(Math.max(1, daysUntilRace - 7), daysUntilRace)
      .reduce((acc, p) => acc + p.plannedLoad, 0);

    let verdict = 'Optimal Peak Form';
    let verdictTone = 'text-emerald-700 dark:text-emerald-400';
    let verdictNote = 'Projected race-morning TSB lands inside the +5 to +20 peaking corridor.';
    if (racePoint.tsb < 5 && racePoint.tsb >= -5) {
      verdict = 'Slightly Under-Tapered';
      verdictTone = 'text-amber-700 dark:text-amber-400';
      verdictNote = 'Increase taper volume reduction or add 2–4 taper days to shed residual fatigue.';
    } else if (racePoint.tsb < -5) {
      verdict = 'Fatigued Entering Race';
      verdictTone = 'text-rose-700 dark:text-rose-400';
      verdictNote = 'Too much load remains ahead of race day; prioritize recovery and reduce volume.';
    } else if (racePoint.tsb > 20) {
      verdict = 'Over-Tapered / Detraining Risk';
      verdictTone = 'text-sky-700 dark:text-sky-400';
      verdictNote = 'Sharpness may dip; keep short race-pace openers or shorten the taper slightly.';
    }

    return {
      points,
      baseDailyLoad,
      racePoint,
      ctlRetentionPct,
      raceWeekLoads: Math.round(raceWeekLoads),
      verdict,
      verdictTone,
      verdictNote,
    };
  }, [latest, pmc, daysUntilRace, taperDays, volumeReductionPct]);

  const colors = isDark
    ? {
        grid: '#1E293B',
        axis: '#94A3B8',
        ctl: '#2DD4BF',
        atl: '#FBBF24',
        tsb: '#818CF8',
        peakBand: '#10B981',
        raceLine: '#F43F5E',
      }
    : {
        grid: '#E2E8F0',
        axis: '#64748B',
        ctl: '#0F766E',
        atl: '#D97706',
        tsb: '#4F46E5',
        peakBand: '#059669',
        raceLine: '#E11D48',
      };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Race Taper Planner &amp; Peak Form Projection
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Forward simulates <span className="font-mono">CTL (42d)</span>, <span className="font-mono">ATL (7d)</span>, and morning <span className="font-mono">TSB</span> from your latest PMC state into the peaking zone (<span className="font-mono">+5 to +20</span>).
          </p>
        </div>

        {/* Interactive Taper Controls */}
        <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
          <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span>Race Date</span>
            <input
              type="date"
              value={raceDate}
              min={addDaysIso(anchorDate, 3)}
              max={addDaysIso(anchorDate, 60)}
              onChange={(e) => {
                const diff = diffDaysIso(anchorDate, e.target.value);
                if (diff >= 3 && diff <= 60) setDaysUntilRace(diff);
              }}
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1520] text-slate-800 dark:text-slate-100 font-mono text-[11px]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span>Taper</span>
            <select
              value={taperDays}
              onChange={(e) => setTaperDays(Number(e.target.value))}
              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1520] text-slate-800 dark:text-slate-100 font-mono text-[11px] cursor-pointer"
            >
              {[7, 10, 14, 21].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
            <span className="whitespace-nowrap">Drop {volumeReductionPct}%</span>
            <input
              type="range"
              min={25}
              max={75}
              step={5}
              value={volumeReductionPct}
              onChange={(e) => setVolumeReductionPct(Number(e.target.value))}
              className="w-20 accent-teal-600 cursor-pointer"
            />
          </label>
        </div>
      </div>

      {!simulation ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Run a sync/backfill so CTL and ATL are calibrated before projecting a race taper.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/40 dark:bg-[#0B111A]/40">
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Race-Day Form (TSB)</div>
              <div className={`mt-1 text-xl font-semibold font-mono tabular-nums ${simulation.verdictTone}`}>
                {simulation.racePoint.tsb > 0 ? `+${simulation.racePoint.tsb.toFixed(1)}` : simulation.racePoint.tsb.toFixed(1)}
              </div>
              <div className={`mt-0.5 text-[11px] font-medium ${simulation.verdictTone}`}>
                {simulation.verdict}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">CTL Retention</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {simulation.ctlRetentionPct.toFixed(1)}%
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {latest!.ctl.toFixed(1)} → {simulation.racePoint.ctl.toFixed(1)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Final 7d Load Cap</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {simulation.raceWeekLoads} TSS
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Base avg: {simulation.baseDailyLoad} TSS/d
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Coaching Readout</div>
              <div className="mt-1 text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
                {simulation.verdictNote}
              </div>
            </div>
          </div>

          <div className="h-[265px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={simulation.points}
                margin={{ top: 10, right: 14, left: -8, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="taperTsbGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={colors.tsb} stopOpacity={isDark ? 0.25 : 0.18} />
                    <stop offset="95%" stopColor={colors.tsb} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                <ReferenceArea
                  yAxisId="form"
                  y1={5}
                  y2={20}
                  fill={colors.peakBand}
                  fillOpacity={isDark ? 0.1 : 0.08}
                  stroke="none"
                />
                <ReferenceLine
                  yAxisId="form"
                  y={0}
                  stroke={colors.axis}
                  strokeDasharray="3 3"
                  strokeOpacity={0.45}
                />
                <ReferenceLine
                  yAxisId="load"
                  x={raceDate}
                  stroke={colors.raceLine}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  label={{
                    value: 'Race Day',
                    position: 'insideTopRight',
                    fill: colors.raceLine,
                    fontSize: 10,
                  }}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatShortDate}
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={{ stroke: colors.grid }}
                  minTickGap={22}
                />
                <YAxis
                  yAxisId="load"
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={38}
                />
                <YAxis
                  yAxisId="form"
                  orientation="right"
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={38}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const p = payload[0]?.payload as SimPoint | undefined;
                    if (!p) return null;
                    return (
                      <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0E1621]/95 px-3 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[200px]">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1">
                          <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                            {p.date}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {p.phase}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums text-[11px]">
                          <span className="text-slate-500 dark:text-slate-400">TSB (Form)</span>
                          <span className="text-right font-semibold text-indigo-700 dark:text-indigo-400">
                            {p.tsb > 0 ? `+${p.tsb.toFixed(1)}` : p.tsb.toFixed(1)}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">CTL</span>
                          <span className="text-right text-teal-700 dark:text-teal-400">{p.ctl.toFixed(1)}</span>
                          <span className="text-slate-500 dark:text-slate-400">ATL</span>
                          <span className="text-right text-amber-700 dark:text-amber-400">{p.atl.toFixed(1)}</span>
                          <span className="text-slate-500 dark:text-slate-400">Planned Load</span>
                          <span className="text-right text-slate-700 dark:text-slate-300">{p.plannedLoad} TSS</span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  yAxisId="form"
                  type="monotone"
                  dataKey="tsb"
                  stroke={colors.tsb}
                  strokeWidth={1.75}
                  fill="url(#taperTsbGrad)"
                  dot={false}
                  isAnimationActive={animate}
                />
                <Line
                  yAxisId="load"
                  type="monotone"
                  dataKey="atl"
                  stroke={colors.atl}
                  strokeWidth={1.75}
                  strokeDasharray="4 3"
                  dot={false}
                  isAnimationActive={animate}
                />
                <Line
                  yAxisId="load"
                  type="monotone"
                  dataKey="ctl"
                  stroke={colors.ctl}
                  strokeWidth={2.25}
                  dot={false}
                  isAnimationActive={animate}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-teal-600 dark:bg-teal-400" />
              Projected CTL
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 border-t-2 border-dashed border-amber-600 dark:border-amber-400" />
              Projected ATL
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-1.5 rounded-[2px] bg-indigo-500/35 border border-indigo-600 dark:border-indigo-400" />
              Projected TSB
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-emerald-500/20 border border-emerald-500/60" />
              Peaking Corridor (+5 to +20 TSB)
            </span>
          </div>
        </>
      )}
    </section>
  );
}
