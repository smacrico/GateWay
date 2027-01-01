import { useMemo } from 'react';
import type { PmcPoint } from './PerformanceManagementChart';
import type { HrvPoint } from './HrvBaselineChart';
import type { SleepPoint } from './SleepArchitectureChart';
import type { TrainingReadinessPoint } from './TrainingReadinessWidget';
import type { RestingHrPoint } from '../utils/thresholdAlerts';
import type { AthleteTargets } from '../utils/journalMeta';

interface ActivitySummaryRow {
  activity_id: number;
  start_time_local: string;
  distance_m: number | null;
  duration_sec: number | null;
}

interface WeeklySummaryCardProps {
  activities: ActivitySummaryRow[];
  pmc: PmcPoint[];
  hrv: HrvPoint[];
  sleep: SleepPoint[];
  rhr: RestingHrPoint[];
  trainingReadiness: TrainingReadinessPoint[];
  targets: AthleteTargets;
}

function addDaysIso(isoDate: string, delta: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function avg(values: Array<number | null | undefined>): number | null {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function formatDelta(
  curr: number | null,
  prev: number | null,
  digits: number,
  unit: string,
  preferHigher: boolean | null
): { text: string; toneClass: string } {
  if (curr === null || prev === null) {
    return { text: 'vs. prior: —', toneClass: 'text-slate-400 dark:text-slate-500' };
  }
  const diff = curr - prev;
  const sign = diff > 0 ? '+' : '';
  const text = `${sign}${diff.toFixed(digits)}${unit} vs. prior 7d`;
  if (Math.abs(diff) < 0.05 || preferHigher === null) {
    return { text, toneClass: 'text-slate-500 dark:text-slate-400' };
  }
  const improved = preferHigher ? diff > 0 : diff < 0;
  return {
    text,
    toneClass: improved ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400',
  };
}

export function WeeklySummaryCard({
  activities,
  pmc,
  hrv,
  sleep,
  rhr,
  trainingReadiness,
  targets,
}: WeeklySummaryCardProps) {
  const summary = useMemo(() => {
    const allDates = [
      ...pmc.map((p) => p.date),
      ...hrv.map((p) => p.date),
      ...sleep.map((p) => p.date),
      ...activities.map((a) => a.start_time_local.slice(0, 10)),
    ].sort();
    if (allDates.length === 0) return null;

    const endIso = allDates[allDates.length - 1];
    const currStart = addDaysIso(endIso, -6);
    const prevEnd = addDaysIso(currStart, -1);
    const prevStart = addDaysIso(prevEnd, -6);

    const inCurr = (d: string) => d >= currStart && d <= endIso;
    const inPrev = (d: string) => d >= prevStart && d <= prevEnd;

    const currActs = activities.filter((a) => inCurr(a.start_time_local.slice(0, 10)));
    const prevActs = activities.filter((a) => inPrev(a.start_time_local.slice(0, 10)));

    const currHrs = currActs.reduce((s, a) => s + (a.duration_sec ?? 0), 0) / 3600;
    const prevHrs = prevActs.reduce((s, a) => s + (a.duration_sec ?? 0), 0) / 3600;

    const currKm = currActs.reduce((s, a) => s + (a.distance_m ?? 0), 0) / 1000;
    const prevKm = prevActs.reduce((s, a) => s + (a.distance_m ?? 0), 0) / 1000;

    const currTss = pmc.filter((p) => inCurr(p.date)).reduce((s, p) => s + p.load, 0);
    const prevTss = pmc.filter((p) => inPrev(p.date)).reduce((s, p) => s + p.load, 0);

    const currSleep = avg(sleep.filter((p) => inCurr(p.date)).map((p) => p.durationHrs));
    const prevSleep = avg(sleep.filter((p) => inPrev(p.date)).map((p) => p.durationHrs));

    const currHrv = avg(hrv.filter((p) => inCurr(p.date)).map((p) => p.nightlyMs));
    const prevHrv = avg(hrv.filter((p) => inPrev(p.date)).map((p) => p.nightlyMs));

    const currRhr = avg(rhr.filter((p) => inCurr(p.date)).map((p) => p.restingHrBpm));
    const prevRhr = avg(rhr.filter((p) => inPrev(p.date)).map((p) => p.restingHrBpm));

    const currReady = avg(trainingReadiness.filter((p) => inCurr(p.date)).map((p) => p.score));
    const prevReady = avg(trainingReadiness.filter((p) => inPrev(p.date)).map((p) => p.score));

    return {
      currStart,
      endIso,
      prevStart,
      prevEnd,
      currActsCount: currActs.length,
      prevActsCount: prevActs.length,
      currHrs,
      prevHrs,
      currKm,
      prevKm,
      currTss,
      prevTss,
      currSleep,
      prevSleep,
      currHrv,
      prevHrv,
      currRhr,
      prevRhr,
      currReady,
      prevReady,
    };
  }, [activities, pmc, hrv, sleep, rhr, trainingReadiness]);

  if (!summary) return null;

  const hrsPct = Math.min(100, Math.round((summary.currHrs / Math.max(0.5, targets.weekly_hours_target)) * 100));
  const kmPct = Math.min(100, Math.round((summary.currKm / Math.max(1, targets.weekly_distance_km_target)) * 100));
  const sleepPct =
    summary.currSleep !== null
      ? Math.min(100, Math.round((summary.currSleep / Math.max(5, targets.sleep_goal_hrs)) * 100))
      : 0;

  const metrics = [
    {
      label: 'Training Volume',
      value: `${summary.currHrs.toFixed(1)} h`,
      sub: `${summary.currActsCount} sessions`,
      delta: formatDelta(summary.currHrs, summary.prevHrs, 1, ' h', null),
    },
    {
      label: 'Distance',
      value: `${summary.currKm.toFixed(1)} km`,
      sub: `Goal ${targets.weekly_distance_km_target.toFixed(0)} km`,
      delta: formatDelta(summary.currKm, summary.prevKm, 1, ' km', null),
    },
    {
      label: 'Weekly TSS',
      value: `${Math.round(summary.currTss)}`,
      sub: 'Cumulative load',
      delta: formatDelta(summary.currTss, summary.prevTss, 0, ' TSS', null),
    },
    {
      label: 'Avg Sleep',
      value: summary.currSleep !== null ? `${summary.currSleep.toFixed(1)} h` : '—',
      sub: `Target ${targets.sleep_goal_hrs.toFixed(1)} h`,
      delta: formatDelta(summary.currSleep, summary.prevSleep, 1, ' h', true),
    },
    {
      label: 'Avg HRV',
      value: summary.currHrv !== null ? `${summary.currHrv.toFixed(1)} ms` : '—',
      sub: 'Nightly RMSSD',
      delta: formatDelta(summary.currHrv, summary.prevHrv, 1, ' ms', true),
    },
    {
      label: 'Avg Resting HR',
      value: summary.currRhr !== null ? `${summary.currRhr.toFixed(1)} bpm` : '—',
      sub: '7-day mean',
      delta: formatDelta(summary.currRhr, summary.prevRhr, 1, ' bpm', false),
    },
    {
      label: 'Avg Readiness',
      value: summary.currReady !== null ? `${Math.round(summary.currReady)}` : '—',
      sub: 'Score 1–100',
      delta: formatDelta(summary.currReady, summary.prevReady, 0, ' pts', true),
    },
  ];

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Weekly Training Digest
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Latest 7 days (<span className="font-mono">{summary.currStart}</span> to{' '}
            <span className="font-mono">{summary.endIso}</span>) compared against prior 7 days (
            <span className="font-mono">{summary.prevStart}</span> to{' '}
            <span className="font-mono">{summary.prevEnd}</span>).
          </p>
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40 space-y-0.5"
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{m.label}</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {m.value}
            </div>
            <div className={`text-[10px] font-mono tabular-nums truncate ${m.delta.toneClass}`}>
              {m.delta.text}
            </div>
          </div>
        ))}
      </div>

      {/* Target Progress Bars */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 border-t border-slate-100 dark:border-slate-800/80">
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-300">Weekly Hours Target</span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {summary.currHrs.toFixed(1)} / {targets.weekly_hours_target.toFixed(1)} h ({hrsPct}%)
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-teal-600 dark:bg-teal-400 rounded-full transition-all duration-300"
              style={{ width: `${hrsPct}%` }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-300">Weekly Distance Target</span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {summary.currKm.toFixed(1)} / {targets.weekly_distance_km_target.toFixed(0)} km ({kmPct}%)
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-sky-600 dark:bg-sky-400 rounded-full transition-all duration-300"
              style={{ width: `${kmPct}%` }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-300">Nightly Sleep Goal</span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {summary.currSleep !== null ? `${summary.currSleep.toFixed(1)}` : '—'} /{' '}
              {targets.sleep_goal_hrs.toFixed(1)} h ({sleepPct}%)
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                sleepPct >= 95
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : sleepPct >= 85
                  ? 'bg-amber-500 dark:bg-amber-400'
                  : 'bg-rose-600 dark:bg-rose-400'
              }`}
              style={{ width: `${sleepPct}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
