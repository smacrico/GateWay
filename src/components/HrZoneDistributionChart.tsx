import { useMemo } from 'react';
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
import type { ActivityListItem } from './TrainingLoadCalendar';
import type { AthleteTargets } from '../utils/journalMeta';
import { useChartTheme } from './useChartTheme';

interface HrZoneDistributionChartProps {
  activities: ActivityListItem[];
  targets: AthleteTargets;
}

interface ZoneBucket {
  id: 'Z1' | 'Z2' | 'Z3' | 'Z4' | 'Z5';
  label: string;
  descriptor: string;
  rangeBpm: string;
  minutes: number;
  hours: number;
  pct: number;
  count: number;
  colorLight: string;
  colorDark: string;
}

const ZONE_DEFS: Array<{
  id: ZoneBucket['id'];
  label: string;
  descriptor: string;
  hrrMin: number;
  hrrMax: number;
  maxMin: number;
  maxMax: number;
  colorLight: string;
  colorDark: string;
}> = [
  { id: 'Z1', label: 'Z1', descriptor: 'Recovery', hrrMin: 0.0, hrrMax: 0.6, maxMin: 0.0, maxMax: 0.6, colorLight: '#64748B', colorDark: '#94A3B8' },
  { id: 'Z2', label: 'Z2', descriptor: 'Aerobic Base', hrrMin: 0.6, hrrMax: 0.7, maxMin: 0.6, maxMax: 0.7, colorLight: '#0D9488', colorDark: '#2DD4BF' },
  { id: 'Z3', label: 'Z3', descriptor: 'Tempo / Grey Zone', hrrMin: 0.7, hrrMax: 0.8, maxMin: 0.7, maxMax: 0.8, colorLight: '#D97706', colorDark: '#FBBF24' },
  { id: 'Z4', label: 'Z4', descriptor: 'Threshold', hrrMin: 0.8, hrrMax: 0.9, maxMin: 0.8, maxMax: 0.9, colorLight: '#EA580C', colorDark: '#FB923C' },
  { id: 'Z5', label: 'Z5', descriptor: 'VO2max / Anaerobic', hrrMin: 0.9, hrrMax: 2.0, maxMin: 0.9, maxMax: 2.0, colorLight: '#E11D48', colorDark: '#FB7185' },
];

export function HrZoneDistributionChart({
  activities,
  targets,
}: HrZoneDistributionChartProps) {
  const { isDark, animate } = useChartTheme();

  const analysis = useMemo(() => {
    const maxHr = targets.max_hr_bpm >= 130 ? targets.max_hr_bpm : 188;
    const restingHr =
      targets.resting_hr_baseline_bpm !== null &&
      targets.resting_hr_baseline_bpm >= 30 &&
      targets.resting_hr_baseline_bpm < maxHr - 30
        ? targets.resting_hr_baseline_bpm
        : null;
    const method: 'karvonen' | 'hrmax' = restingHr !== null ? 'karvonen' : 'hrmax';

    const bpmAt = (fracHrr: number, fracMax: number): number => {
      if (method === 'karvonen' && restingHr !== null) {
        return Math.round(restingHr + (maxHr - restingHr) * fracHrr);
      }
      return Math.round(maxHr * fracMax);
    };

    const buckets: ZoneBucket[] = ZONE_DEFS.map((z, idx) => {
      const low = idx === 0 ? 0 : bpmAt(z.hrrMin, z.maxMin);
      const hi = idx === ZONE_DEFS.length - 1 ? maxHr : bpmAt(z.hrrMax, z.maxMax) - 1;
      const rangeBpm =
        idx === 0
          ? `< ${bpmAt(z.hrrMax, z.maxMax)} bpm`
          : idx === ZONE_DEFS.length - 1
          ? `≥ ${low} bpm`
          : `${low}–${hi} bpm`;
      return {
        id: z.id,
        label: z.label,
        descriptor: z.descriptor,
        rangeBpm,
        minutes: 0,
        hours: 0,
        pct: 0,
        count: 0,
        colorLight: z.colorLight,
        colorDark: z.colorDark,
      };
    });

    let totalMinutes = 0;
    let trackedCount = 0;
    let hrWeightedSum = 0;
    let missingHrCount = 0;

    for (const act of activities) {
      const durMin = act.duration_sec && act.duration_sec > 0 ? act.duration_sec / 60 : 0;
      if (durMin <= 0 || !act.avg_hr_bpm || act.avg_hr_bpm <= 0) {
        missingHrCount += 1;
        continue;
      }
      const hr = act.avg_hr_bpm;
      const intensity =
        method === 'karvonen' && restingHr !== null
          ? (hr - restingHr) / Math.max(1, maxHr - restingHr)
          : hr / maxHr;

      let zIdx = 0;
      if (intensity >= 0.9) zIdx = 4;
      else if (intensity >= 0.8) zIdx = 3;
      else if (intensity >= 0.7) zIdx = 2;
      else if (intensity >= 0.6) zIdx = 1;
      else zIdx = 0;

      buckets[zIdx].minutes += durMin;
      buckets[zIdx].count += 1;
      totalMinutes += durMin;
      hrWeightedSum += hr * durMin;
      trackedCount += 1;
    }

    for (const b of buckets) {
      b.hours = Number((b.minutes / 60).toFixed(2));
      b.pct = totalMinutes > 0 ? Number(((b.minutes / totalMinutes) * 100).toFixed(1)) : 0;
    }

    const easyPct = Number((buckets[0].pct + buckets[1].pct).toFixed(1));
    const moderatePct = buckets[2].pct;
    const highPct = Number((buckets[3].pct + buckets[4].pct).toFixed(1));

    let splitLabel = 'Insufficient HR data';
    let splitTone = 'text-slate-600 dark:text-slate-400';
    let splitHint = 'Sync activities with average heart rate to classify intensity distribution.';
    if (totalMinutes > 0) {
      if (easyPct >= 75 && highPct >= 10 && moderatePct <= 10) {
        splitLabel = 'Polarized (80/20)';
        splitTone = 'text-emerald-700 dark:text-emerald-400';
        splitHint = 'Strong aerobic base paired with focused high-intensity sessions.';
      } else if (easyPct >= 75 && highPct < 10) {
        splitLabel = 'Base / Aerobic Heavy';
        splitTone = 'text-teal-700 dark:text-teal-400';
        splitHint = 'High low-intensity share; room to add structured Z4–Z5 work if peaking.';
      } else if (moderatePct >= 25) {
        splitLabel = 'Pyramidal / Grey-Zone Heavy';
        splitTone = 'text-amber-700 dark:text-amber-400';
        splitHint = 'Substantial Z3 tempo load. Consider making easy days easier to protect recovery.';
      } else if (highPct > 28) {
        splitLabel = 'High-Intensity Skewed';
        splitTone = 'text-rose-700 dark:text-rose-400';
        splitHint = 'Heavy Z4–Z5 share relative to easy volume; monitor HRV and sleep debt closely.';
      } else {
        splitLabel = 'Pyramidal / Balanced';
        splitTone = 'text-sky-700 dark:text-sky-400';
        splitHint = 'Healthy distribution blending aerobic volume with moderate and hard efforts.';
      }
    }

    // Polarized Index (Treff et al.): positive values indicate strong polarization
    const avgHr = totalMinutes > 0 ? Math.round(hrWeightedSum / totalMinutes) : null;
    const easyFrac = easyPct / 100;
    const highFrac = highPct / 100;
    const modFrac = moderatePct / 100;
    const polarizedScore =
      totalMinutes > 0
        ? Math.max(
            0,
            Math.min(
              100,
              Math.round(
                100 -
                  (Math.abs(easyPct - 80) * 0.7 +
                    Math.abs(moderatePct - 5) * 1.1 +
                    Math.abs(highPct - 15) * 0.9)
              )
            )
          )
        : null;

    return {
      method,
      maxHr,
      restingHr,
      buckets,
      totalHours: totalMinutes / 60,
      trackedCount,
      missingHrCount,
      avgHr,
      easyPct,
      moderatePct,
      highPct,
      splitLabel,
      splitTone,
      splitHint,
      polarizedScore,
      isPolarizedClassic: easyFrac >= 0.75 && highFrac >= 0.12 && modFrac <= 0.1,
    };
  }, [activities, targets.max_hr_bpm, targets.resting_hr_baseline_bpm]);

  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            HR Zone Distribution &amp; Polarized 80/20 Split
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Estimated from session average heart rate using{' '}
            <span className="font-mono">
              {analysis.method === 'karvonen'
                ? `Karvonen HRR (${analysis.restingHr}–${analysis.maxHr} bpm)`
                : `%HRmax (max ${analysis.maxHr} bpm)`}
            </span>
            . Configure max &amp; resting HR in Correlations &amp; Journal → Athlete Targets.
          </p>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
          {analysis.trackedCount} HR activities · {analysis.totalHours.toFixed(1)}h tracked
        </div>
      </div>

      {analysis.trackedCount === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          No activities with heart rate data fall in the active date range. Expand the global date range or sync workout history.
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/40 dark:bg-[#0B111A]/40">
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Distribution Profile</div>
              <div className={`mt-1 text-sm font-semibold ${analysis.splitTone}`}>
                {analysis.splitLabel}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {analysis.splitHint}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">80/20 Alignment Score</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {analysis.polarizedScore !== null ? `${analysis.polarizedScore}/100` : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Target: 80% Easy · 5% Mod · 15% High
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Weighted Avg HR</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {analysis.avgHr !== null ? `${analysis.avgHr} bpm` : '—'}
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {analysis.avgHr !== null ? `${Math.round((analysis.avgHr / analysis.maxHr) * 100)}% of HRmax` : '—'}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Total HR-Tracked Time</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {analysis.totalHours.toFixed(1)} h
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {analysis.missingHrCount > 0
                  ? `${analysis.missingHrCount} workouts without HR skipped`
                  : '100% of range workouts covered'}
              </div>
            </div>
          </div>

          {/* 3-Zone Polarized Comparison Bars */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    Actual Intensity Split
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {analysis.easyPct.toFixed(0)}% / {analysis.moderatePct.toFixed(0)}% / {analysis.highPct.toFixed(0)}%
                  </span>
                </div>
                <div className="h-5 w-full rounded-md overflow-hidden flex border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                  {analysis.easyPct > 0 && (
                    <div
                      className="h-full bg-teal-600 dark:bg-teal-500 transition-all duration-300"
                      style={{ width: `${analysis.easyPct}%` }}
                      title={`Easy Z1–Z2: ${analysis.easyPct}%`}
                    />
                  )}
                  {analysis.moderatePct > 0 && (
                    <div
                      className="h-full bg-amber-500 dark:bg-amber-400 transition-all duration-300"
                      style={{ width: `${analysis.moderatePct}%` }}
                      title={`Moderate Z3: ${analysis.moderatePct}%`}
                    />
                  )}
                  {analysis.highPct > 0 && (
                    <div
                      className="h-full bg-rose-600 dark:bg-rose-500 transition-all duration-300"
                      style={{ width: `${analysis.highPct}%` }}
                      title={`High Z4–Z5: ${analysis.highPct}%`}
                    />
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600 dark:text-slate-400">
                    Polarized 80/20 Reference
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    80% / 5% / 15%
                  </span>
                </div>
                <div className="h-3.5 w-full rounded-md overflow-hidden flex border border-slate-200 dark:border-slate-800 opacity-75">
                  <div className="h-full bg-teal-600/70 dark:bg-teal-500/70" style={{ width: '80%' }} />
                  <div className="h-full bg-amber-500/70 dark:bg-amber-400/70" style={{ width: '5%' }} />
                  <div className="h-full bg-rose-600/70 dark:bg-rose-500/70" style={{ width: '15%' }} />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-1 text-xs">
                <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/40 dark:bg-[#0D1520]">
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <span className="w-2 h-2 rounded-[2px] bg-teal-600 dark:bg-teal-500" />
                    Easy (Z1–Z2)
                  </div>
                  <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {analysis.easyPct.toFixed(1)}%
                  </div>
                </div>
                <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/40 dark:bg-[#0D1520]">
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <span className="w-2 h-2 rounded-[2px] bg-amber-500 dark:bg-amber-400" />
                    Mod (Z3)
                  </div>
                  <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {analysis.moderatePct.toFixed(1)}%
                  </div>
                </div>
                <div className="border border-slate-200 dark:border-slate-800 rounded-md p-2.5 bg-slate-50/40 dark:bg-[#0D1520]">
                  <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <span className="w-2 h-2 rounded-[2px] bg-rose-600 dark:bg-rose-500" />
                    High (Z4–Z5)
                  </div>
                  <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {analysis.highPct.toFixed(1)}%
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Method note: zones are allocated from each workout&apos;s average HR rather than 1Hz time-in-zone streams. Interval sessions may under-count Z4–Z5 peaks until per-second <span className="font-mono">.FIT</span> decoding is connected.
              </div>
            </div>

            {/* 5-Zone Breakdown Chart */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Time Share by Zone (Z1–Z5)
              </div>
              <div className="h-[225px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analysis.buckets}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid stroke={gridColor} strokeDasharray="3 3" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={[0, (max: number) => Math.max(25, Math.ceil(max / 10) * 10)]}
                      tickFormatter={(v: number) => `${v}%`}
                      tick={{ fontSize: 11, fill: axisColor }}
                      tickLine={false}
                      axisLine={{ stroke: gridColor }}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      tick={{ fontSize: 11, fill: axisColor }}
                      tickLine={false}
                      axisLine={false}
                      width={34}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const z = payload[0]?.payload as ZoneBucket | undefined;
                        if (!z) return null;
                        return (
                          <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0E1621]/95 px-3 py-2 shadow-sm text-xs space-y-1">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {z.label} · {z.descriptor}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {z.rangeBpm}
                            </div>
                            <div className="font-mono tabular-nums text-[11px] text-slate-800 dark:text-slate-200">
                              {z.pct.toFixed(1)}% · {z.hours.toFixed(1)}h ({z.count} sessions)
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="pct" radius={[0, 3, 3, 0]} maxBarSize={22} isAnimationActive={animate}>
                      {analysis.buckets.map((z) => (
                        <Cell
                          key={z.id}
                          fill={isDark ? z.colorDark : z.colorLight}
                          fillOpacity={0.85}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-5 gap-1.5 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {analysis.buckets.map((z) => (
                  <div key={z.id} className="truncate text-center">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">{z.id}</span>{' '}
                    {z.rangeBpm.replace(' bpm', '')}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
