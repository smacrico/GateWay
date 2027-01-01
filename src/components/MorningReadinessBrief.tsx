import type { PmcPoint } from './PerformanceManagementChart';
import type { HrvPoint } from './HrvBaselineChart';
import type { SleepPoint } from './SleepArchitectureChart';
import type { WeightPoint } from './WeightTrendChart';
import type { StrainRecoveryPoint } from './StrainRecoveryChart';
import { formatStrainRecoveryState } from './StrainRecoveryChart';

interface ReadinessRowBrief {
  calendar_date: string;
  avg_stress_level: number | null;
  source_origin: string | null;
}

interface MorningReadinessBriefProps {
  readiness: ReadinessRowBrief[];
  hrv: HrvPoint[];
  sleep: SleepPoint[];
  pmc: PmcPoint[];
  weight: WeightPoint[];
  strainRecovery?: StrainRecoveryPoint[];
  onQuickBackfill: (days: 28 | 90 | 180) => void;
  busy: boolean;
}

export function MorningReadinessBrief({
  readiness,
  hrv,
  sleep,
  pmc,
  weight,
  strainRecovery = [],
  onQuickBackfill,
  busy,
}: MorningReadinessBriefProps) {
  const latestReadiness = readiness[0] ?? null;
  const latestHrv = hrv.length > 0 ? hrv[hrv.length - 1] : null;
  const latestSleep = sleep.length > 0 ? sleep[sleep.length - 1] : null;
  const latestPmc = pmc.length > 0 ? pmc[pmc.length - 1] : null;
  const latestWeight = weight.length > 0 ? weight[weight.length - 1] : null;
  const latestSr =
    strainRecovery.length > 0
      ? [...strainRecovery].reverse().find((p) => p.strainScore !== null || p.recoveryScore !== null) ??
        strainRecovery[strainRecovery.length - 1]
      : null;

  if (!latestReadiness && !latestHrv && !latestSleep && !latestPmc) {
    return (
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5 max-w-2xl">
          <div className="text-xs font-medium text-teal-700 dark:text-teal-400">Morning Readiness Brief</div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Waiting for your first telemetry sync
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Your SQLite warehouse is empty. Populate a local simulated history via the loopback mock Garmin server to test calibrated 42-day PMC, 28-day HRV baselines, sleep debt, weight trend, and lap decoupling—or set <span className="font-mono text-xs">GARMIN_PERSONAL_API_KEY</span> for live sync.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => onQuickBackfill(90)}
            className="px-3.5 py-2 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors cursor-pointer disabled:opacity-50"
          >
            Load 90d Mock History
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onQuickBackfill(180)}
            className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            Load 180d Mock History
          </button>
        </div>
      </section>
    );
  }

  // Build plain-English readiness assessment strictly from observed signals
  let score = 0;
  let signals = 0;
  const caveats: string[] = [];

  if (latestHrv?.zScore !== null && latestHrv?.zScore !== undefined) {
    signals += 1;
    if (latestHrv.zScore >= 0.4) score += 1;
    else if (latestHrv.zScore <= -0.6) score -= 1;
  } else if (latestHrv) {
    caveats.push(`HRV baseline warming up (${hrv.length}/14 nights minimum for z-score).`);
  }

  if (latestSleep?.durationHrs !== null && latestSleep?.durationHrs !== undefined) {
    signals += 1;
    if (latestSleep.durationHrs >= 7.3) score += 1;
    else if (latestSleep.durationHrs < 6.5) score -= 1;
  } else {
    caveats.push('No overnight sleep record for the latest date (off-wrist or unsynced).');
  }

  if (latestPmc) {
    signals += 1;
    if (latestPmc.tsb >= 5) score += 1;
    else if (latestPmc.tsb <= -20) score -= 1;
    if (latestPmc.confidence !== 'high') {
      caveats.push(`Training load model is still in warm-up (day ${latestPmc.dayIndex} of 42).`);
    }
  }

  if (latestSr?.stateLabel === 'overreaching') {
    caveats.push(
      `Strain vs. recovery flagged overreaching (${latestSr.strainScore?.toFixed(0) ?? '—'} strain vs. ${latestSr.recoveryScore?.toFixed(0) ?? '—'} recovery).`
    );
  }

  if (latestReadiness?.source_origin === 'garmin_mock' || latestHrv?.sourceOrigin === 'garmin_mock') {
    caveats.push('Displaying simulated garmin_mock telemetry from the local Express mock server.');
  }

  const missingSleepCount = Math.max(0, readiness.slice(0, 7).length - sleep.slice(-7).length);
  if (missingSleepCount >= 2) {
    caveats.push(`${missingSleepCount} sparse sleep night(s) detected in the latest 7-day window.`);
  }

  let headline = 'Steady day — normal training capacity';
  let toneClass = 'text-slate-900 dark:text-slate-100';
  let guidance =
    'Recovery signals sit near baseline. Keep planned aerobic work steady and reassess after tonight’s sleep.';

  if (signals === 0) {
    headline = 'Building baseline — insufficient recovery signals yet';
    guidance =
      'Early readings are recorded, but more nights of HRV and sleep are needed before issuing readiness guidance.';
  } else if (score >= 2) {
    headline = 'Primed — strong green light for quality intensity';
    toneClass = 'text-emerald-700 dark:text-emerald-400';
    guidance =
      'Overnight recovery, HRV trend, and form balance align favorably. Good window for threshold, intervals, or a long progression effort.';
  } else if (score <= -2) {
    headline = 'Accumulated fatigue — prioritize easy aerobic recovery';
    toneClass = 'text-amber-700 dark:text-amber-400';
    guidance =
      'Multiple recovery signals are suppressed relative to baseline. Favor Zone 1–2 movement, hydration, and an earlier bedtime tonight.';
  }

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="font-medium text-teal-700 dark:text-teal-400">Morning Readiness Brief</span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className="font-mono text-slate-500 dark:text-slate-400">
              {latestReadiness?.calendar_date ?? latestHrv?.date ?? latestSleep?.date ?? '—'}
            </span>
          </div>
          <h2 className={`text-xl sm:text-2xl font-semibold tracking-tight ${toneClass}`}>
            {headline}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{guidance}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 shrink-0 lg:min-w-[500px]">
          <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Strain / Rec</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {latestSr
                ? `${latestSr.strainScore !== null ? Math.round(latestSr.strainScore) : '—'} / ${
                    latestSr.recoveryScore !== null ? Math.round(latestSr.recoveryScore) : '—'
                  }`
                : '—'}
            </div>
            <div
              className={`text-[10px] font-medium truncate ${
                latestSr ? formatStrainRecoveryState(latestSr.stateLabel).toneClass : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {latestSr ? formatStrainRecoveryState(latestSr.stateLabel).label : '—'}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">HRV</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {latestHrv?.nightlyMs !== null && latestHrv?.nightlyMs !== undefined ? `${latestHrv.nightlyMs} ms` : '—'}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {latestHrv?.zScore !== null && latestHrv?.zScore !== undefined
                ? `z ${latestHrv.zScore > 0 ? `+${latestHrv.zScore.toFixed(2)}` : latestHrv.zScore.toFixed(2)}`
                : 'warm_up'}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Sleep</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {latestSleep?.durationHrs !== null && latestSleep?.durationHrs !== undefined
                ? `${latestSleep.durationHrs.toFixed(1)}h`
                : '—'}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {latestSleep?.debt7dHrs !== null && latestSleep?.debt7dHrs !== undefined
                ? `${latestSleep.debt7dHrs.toFixed(1)}h debt`
                : '—'}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Form (TSB)</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {latestPmc ? (latestPmc.tsb > 0 ? `+${latestPmc.tsb.toFixed(1)}` : latestPmc.tsb.toFixed(1)) : '—'}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {latestPmc ? `CTL ${latestPmc.ctl.toFixed(1)}` : '—'}
            </div>
          </div>
          <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Weight</div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {latestWeight?.ewmaKg !== null && latestWeight?.ewmaKg !== undefined
                ? `${latestWeight.ewmaKg.toFixed(1)} kg`
                : latestWeight
                ? `${latestWeight.weightKg.toFixed(1)} kg`
                : '—'}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {latestReadiness?.avg_stress_level !== null && latestReadiness?.avg_stress_level !== undefined
                ? `Stress ${latestReadiness.avg_stress_level}`
                : 'Stress —'}
            </div>
          </div>
        </div>
      </div>

      {caveats.length > 0 && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap gap-x-5 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          {caveats.map((c) => (
            <span key={c} className="leading-snug">
              • {c}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
