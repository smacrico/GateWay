import type { DerivedMetricRow } from './contracts.ts';

export const ALGO_VERSION_HRV = 'hrv-z-v1.0';
export const ALGO_VERSION_SLEEP = 'sleep-debt-v1.0';
export const ALGO_VERSION_PMC = 'pmc-v1.0';
export const ALGO_VERSION_WEIGHT = 'weight-ewma-v1.0';
export const ALGO_VERSION_STRAIN_RECOVERY = 'strain-recovery-v1.0';
export const ALGO_VERSION_TRAINING_READINESS = 'training-readiness-v1.0';

/**
 * Garmin encodes unmeasurable (-1) and off-wrist (-2) slots as negative integers.
 * Strip sentinels to null so rolling averages never get distorted.
 */
export function stripGarminSentinel(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0) return null;
  return value;
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

export function stdDev(values: number[]): number | null {
  if (values.length < 2) return null;
  const avg = mean(values)!;
  const variance = values.reduce((acc, v) => acc + Math.pow(v - avg, 2), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Computes UTC-epoch sleep duration to prevent DST spring-forward / fall-back drift.
 */
export function computeSleepDurationSecFromUtc(startUtcMs: number | null, endUtcMs: number | null): number | null {
  if (startUtcMs === null || endUtcMs === null || !Number.isFinite(startUtcMs) || !Number.isFinite(endUtcMs)) {
    return null;
  }
  const delta = Math.round((endUtcMs - startUtcMs) / 1000);
  if (delta <= 0 || delta > 24 * 3600) return null;
  return delta;
}

export function averageStressSamples(rawSamples: unknown[]): { avg: number | null; validCount: number; droppedSentinels: number } {
  const valid: number[] = [];
  let droppedSentinels = 0;
  for (const s of rawSamples) {
    if (s === null || s === undefined) continue;
    const cleaned = stripGarminSentinel(s);
    if (cleaned === null) {
      droppedSentinels += 1;
    } else {
      valid.push(cleaned);
    }
  }
  return {
    avg: valid.length > 0 ? Math.round((mean(valid) ?? 0) * 10) / 10 : null,
    validCount: valid.length,
    droppedSentinels,
  };
}

export function computeHrvBaselineMetrics(
  rows: Array<{ calendar_date: string; last_night_avg_ms: number | null }>,
  nowIso: string
): DerivedMetricRow[] {
  const sorted = [...rows].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const out: DerivedMetricRow[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i];
    const window7 = sorted
      .slice(Math.max(0, i - 6), i + 1)
      .map((r) => r.last_night_avg_ms)
      .filter((v): v is number => v !== null && v > 0);
    const window28 = sorted
      .slice(Math.max(0, i - 27), i + 1)
      .map((r) => r.last_night_avg_ms)
      .filter((v): v is number => v !== null && v > 0);

    const avg7 = mean(window7);
    const avg28 = mean(window28);
    const sd28 = stdDev(window28);

    if (avg7 !== null) {
      out.push({
        metric_key: 'hrv_7d_avg',
        entity_date: row.calendar_date,
        algorithm_version: ALGO_VERSION_HRV,
        value_num: Number(avg7.toFixed(2)),
        confidence_label: window7.length >= 5 ? 'high' : 'low_coverage',
        inputs_json: JSON.stringify({ n7: window7.length }),
        computed_at_utc: nowIso,
      });
    }

    if (window28.length >= 14 && avg7 !== null && avg28 !== null && sd28 !== null && sd28 > 0.01) {
      const z = (avg7 - avg28) / sd28;
      out.push({
        metric_key: 'hrv_zscore',
        entity_date: row.calendar_date,
        algorithm_version: ALGO_VERSION_HRV,
        value_num: Number(z.toFixed(3)),
        confidence_label: window28.length >= 21 ? 'high' : 'warm_up',
        inputs_json: JSON.stringify({ n28: window28.length, mean28: Number(avg28.toFixed(2)), sd28: Number(sd28.toFixed(2)) }),
        computed_at_utc: nowIso,
      });
    } else if (row.last_night_avg_ms !== null) {
      out.push({
        metric_key: 'hrv_zscore',
        entity_date: row.calendar_date,
        algorithm_version: ALGO_VERSION_HRV,
        value_num: null,
        confidence_label: 'warm_up',
        inputs_json: JSON.stringify({ n28: window28.length, minRequired: 14 }),
        computed_at_utc: nowIso,
      });
    }
  }
  return out;
}

export function computeSleepDebtMetrics(
  rows: Array<{ calendar_date: string; duration_sec: number | null }>,
  nowIso: string,
  targetSleepHours = 7.5
): DerivedMetricRow[] {
  const targetSec = targetSleepHours * 3600;
  const sorted = [...rows].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const out: DerivedMetricRow[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const window7 = sorted
      .slice(Math.max(0, i - 6), i + 1)
      .map((r) => r.duration_sec)
      .filter((v): v is number => v !== null && v > 0);
    if (window7.length === 0) continue;

    // Only sum shortfalls across actually recorded nights (never treat null as 0 sleep).
    const debtMin = window7.reduce((sum, sec) => sum + Math.max(0, (targetSec - sec) / 60), 0);
    out.push({
      metric_key: 'sleep_debt_7d',
      entity_date: sorted[i].calendar_date,
      algorithm_version: ALGO_VERSION_SLEEP,
      value_num: Number(debtMin.toFixed(1)),
      confidence_label: window7.length >= 5 ? 'high' : 'low_coverage',
      inputs_json: JSON.stringify({ recordedNights: window7.length, targetHours: targetSleepHours }),
      computed_at_utc: nowIso,
    });
  }
  return out;
}

export function computePmcMetrics(
  dailyLoads: Array<{ calendar_date: string; tss: number }>,
  nowIso: string
): DerivedMetricRow[] {
  const sorted = [...dailyLoads].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const out: DerivedMetricRow[] = [];
  let ctl = 0;
  let atl = 0;

  for (let i = 0; i < sorted.length; i++) {
    const load = Number.isFinite(sorted[i].tss) ? Math.max(0, sorted[i].tss) : 0;
    ctl = ctl + (load - ctl) / 42;
    atl = atl + (load - atl) / 7;
    const tsb = ctl - atl;
    const confidence = i + 1 >= 42 ? 'high' : 'warm_up';

    out.push(
      {
        metric_key: 'pmc_ctl',
        entity_date: sorted[i].calendar_date,
        algorithm_version: ALGO_VERSION_PMC,
        value_num: Number(ctl.toFixed(2)),
        confidence_label: confidence,
        inputs_json: JSON.stringify({ dayIndex: i + 1, load }),
        computed_at_utc: nowIso,
      },
      {
        metric_key: 'pmc_atl',
        entity_date: sorted[i].calendar_date,
        algorithm_version: ALGO_VERSION_PMC,
        value_num: Number(atl.toFixed(2)),
        confidence_label: confidence,
        inputs_json: JSON.stringify({ dayIndex: i + 1, load }),
        computed_at_utc: nowIso,
      },
      {
        metric_key: 'pmc_tsb',
        entity_date: sorted[i].calendar_date,
        algorithm_version: ALGO_VERSION_PMC,
        value_num: Number(tsb.toFixed(2)),
        confidence_label: confidence,
        inputs_json: JSON.stringify({ dayIndex: i + 1 }),
        computed_at_utc: nowIso,
      }
    );
  }
  return out;
}

export function computeWeightEwmaMetrics(
  rows: Array<{ calendar_date: string; weight_grams: number }>,
  nowIso: string,
  alpha = 0.12
): DerivedMetricRow[] {
  const sorted = [...rows].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const out: DerivedMetricRow[] = [];
  let ewmaKg: number | null = null;

  for (let i = 0; i < sorted.length; i++) {
    const kg = sorted[i].weight_grams / 1000;
    if (!Number.isFinite(kg) || kg <= 0) continue;
    ewmaKg = ewmaKg === null ? kg : alpha * kg + (1 - alpha) * ewmaKg;
    out.push({
      metric_key: 'weight_ewma_kg',
      entity_date: sorted[i].calendar_date,
      algorithm_version: ALGO_VERSION_WEIGHT,
      value_num: Number(ewmaKg.toFixed(2)),
      confidence_label: i + 1 >= 7 ? 'high' : 'warm_up',
      inputs_json: JSON.stringify({ rawKg: Number(kg.toFixed(2)), alpha }),
      computed_at_utc: nowIso,
    });
  }
  return out;
}

/**
 * Computes aerobic decoupling (Pa:Hr drift %) comparing first-half vs second-half Efficiency Factor.
 */
export function computeAerobicDecouplingPct(
  firstHalfSpeedMps: number,
  firstHalfAvgHr: number,
  secondHalfSpeedMps: number,
  secondHalfAvgHr: number
): number | null {
  if (firstHalfAvgHr <= 0 || secondHalfAvgHr <= 0 || firstHalfSpeedMps <= 0) return null;
  const ef1 = firstHalfSpeedMps / firstHalfAvgHr;
  const ef2 = secondHalfSpeedMps / secondHalfAvgHr;
  if (ef1 <= 0) return null;
  return Number((((ef1 - ef2) / ef1) * 100).toFixed(2));
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export interface StrainRecoveryInput {
  dailyLoads: Array<{ calendar_date: string; tss: number }>;
  dailyStress: Array<{ calendar_date: string; avg_stress_level: number | null }>;
  hrvRows: Array<{
    calendar_date: string;
    last_night_avg_ms: number | null;
    baseline_bal_low_ms?: number | null;
    baseline_bal_hi_ms?: number | null;
  }>;
  hrvZScores: Map<string, { zScore: number | null; confidence: string }>;
  sleepRows: Array<{ calendar_date: string; duration_sec: number | null; sleep_score?: number | null }>;
  sleepDebtRows?: Array<{ entity_date: string; debtMin: number }>;
}

/**
 * Computes a daily Strain (0–100) vs. Recovery (0–100) score summarizing acute exertion
 * against resting HRV reserves (plus sleep & autonomic stress when recorded).
 * Weights re-normalize dynamically across observed non-null signals; missing days are never zeroed.
 */
export function computeStrainRecoveryMetrics(
  input: StrainRecoveryInput,
  nowIso: string
): DerivedMetricRow[] {
  const loadMap = new Map(input.dailyLoads.map((r) => [r.calendar_date, r.tss]));
  const stressMap = new Map(input.dailyStress.map((r) => [r.calendar_date, stripGarminSentinel(r.avg_stress_level)]));
  const hrvMap = new Map(input.hrvRows.map((r) => [r.calendar_date, r]));
  const sleepMap = new Map(input.sleepRows.map((r) => [r.calendar_date, r]));
  const sleepDebtMap = new Map((input.sleepDebtRows ?? []).map((r) => [r.entity_date, r.debtMin]));

  const dateSet = new Set<string>([
    ...loadMap.keys(),
    ...stressMap.keys(),
    ...hrvMap.keys(),
    ...sleepMap.keys(),
  ]);
  const dates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));
  const out: DerivedMetricRow[] = [];

  for (const date of dates) {
    const activityTss = Math.max(0, loadMap.get(date) ?? 0);
    const stressLevel = stressMap.get(date) ?? null;
    const hrv = hrvMap.get(date) ?? null;
    const hrvZInfo = input.hrvZScores.get(date) ?? null;
    const sleep = sleepMap.get(date) ?? null;
    const sleepDebtMin = sleepDebtMap.get(date) ?? null;

    // Acute Strain (0–100): smooth diminishing-returns curve from workout TSS + minor sympathetic stress bump
    const stressLoadBump = stressLevel !== null ? Math.max(0, stressLevel - 20) * 0.35 : 0;
    const effectiveLoad = activityTss + stressLoadBump;
    const strainScore =
      activityTss > 0 || stressLevel !== null
        ? Number(clamp(100 * (1 - Math.exp(-effectiveLoad / 110)), 0, 100).toFixed(1))
        : null;
    const workoutLoadSharePct =
      effectiveLoad > 0 ? Number(((activityTss / effectiveLoad) * 100).toFixed(1)) : 0;
    const passiveStressSharePct =
      effectiveLoad > 0 ? Number(((stressLoadBump / effectiveLoad) * 100).toFixed(1)) : 0;

    // Recovery Reserve (0–100): anchored on resting HRV reserves (55%), Sleep (30%), Stress (15%)
    const components: Array<{ key: 'hrv' | 'sleep' | 'stress'; weight: number; score: number }> = [];
    let hrvComponent: number | null = null;
    let hrvSource: 'zscore' | 'baseline_band' | null = null;

    if (hrvZInfo && hrvZInfo.zScore !== null) {
      hrvComponent = clamp(50 + hrvZInfo.zScore * 22, 5, 98);
      hrvSource = 'zscore';
      components.push({ key: 'hrv', weight: 0.55, score: hrvComponent });
    } else if (
      hrv &&
      hrv.last_night_avg_ms !== null &&
      hrv.baseline_bal_low_ms !== undefined &&
      hrv.baseline_bal_low_ms !== null &&
      hrv.baseline_bal_hi_ms !== undefined &&
      hrv.baseline_bal_hi_ms !== null &&
      hrv.baseline_bal_hi_ms > hrv.baseline_bal_low_ms
    ) {
      const mid = (hrv.baseline_bal_low_ms + hrv.baseline_bal_hi_ms) / 2;
      const halfWidth = (hrv.baseline_bal_hi_ms - hrv.baseline_bal_low_ms) / 2;
      const norm = (hrv.last_night_avg_ms - mid) / Math.max(1, halfWidth);
      hrvComponent = clamp(65 + norm * 22, 5, 98);
      hrvSource = 'baseline_band';
      components.push({ key: 'hrv', weight: 0.55, score: hrvComponent });
    }

    const sleepHrs =
      sleep && sleep.duration_sec !== null && sleep.duration_sec > 0 ? sleep.duration_sec / 3600 : null;
    const sleepDeficitMin = sleepHrs !== null ? Math.round(Math.max(0, (7.5 - sleepHrs) * 60)) : null;
    const sleepDebt7dHrs = sleepDebtMin !== null ? Number((sleepDebtMin / 60).toFixed(1)) : null;
    let sleepComponent: number | null = null;
    if (sleepHrs !== null) {
      const durationPct = clamp((sleepHrs / 7.5) * 85, 15, 100);
      sleepComponent =
        sleep?.sleep_score !== null && sleep?.sleep_score !== undefined
          ? durationPct * 0.55 + clamp(sleep.sleep_score, 10, 100) * 0.45
          : durationPct;
      components.push({ key: 'sleep', weight: 0.3, score: sleepComponent });
    }

    let stressComponent: number | null = null;
    if (stressLevel !== null) {
      stressComponent = clamp(100 - stressLevel * 0.9, 10, 100);
      components.push({ key: 'stress', weight: 0.15, score: stressComponent });
    }

    const totalWeight = components.reduce((acc, c) => acc + c.weight, 0);
    const weightPctFor = (k: 'hrv' | 'sleep' | 'stress'): number => {
      if (totalWeight <= 0) return 0;
      const found = components.find((c) => c.key === k);
      return found ? Number(((found.weight / totalWeight) * 100).toFixed(1)) : 0;
    };
    const recoveryScore =
      totalWeight > 0
        ? Number(
            clamp(
              components.reduce((acc, c) => acc + c.score * c.weight, 0) / totalWeight,
              0,
              100
            ).toFixed(1)
          )
        : null;

    const balance =
      recoveryScore !== null && strainScore !== null
        ? Number((recoveryScore - strainScore).toFixed(1))
        : null;

    const confidence: 'high' | 'warm_up' | 'low_coverage' =
      hrvSource === 'zscore' && hrvZInfo?.confidence === 'high' && components.length >= 2
        ? 'high'
        : hrvSource !== null
        ? 'warm_up'
        : 'low_coverage';

    let stateLabel = 'insufficient_data';
    if (recoveryScore !== null && strainScore !== null) {
      if (strainScore - recoveryScore >= 18) stateLabel = 'overreaching';
      else if (recoveryScore < 45 && strainScore <= 40) stateLabel = 'recovery_day';
      else if (recoveryScore >= 72 && strainScore < 30) stateLabel = 'primed_low_strain';
      else if (recoveryScore >= 55 && Math.abs(strainScore - recoveryScore) <= 22) stateLabel = 'optimal_build';
      else stateLabel = 'balanced';
    }

    const inputsPayload = JSON.stringify({
      activityTss: Number(activityTss.toFixed(1)),
      stressLoadBump: Number(stressLoadBump.toFixed(1)),
      effectiveLoad: Number(effectiveLoad.toFixed(1)),
      workoutLoadSharePct,
      passiveStressSharePct,
      stressLevel,
      hrvMs: hrv?.last_night_avg_ms ?? null,
      hrvZ: hrvZInfo?.zScore ?? null,
      hrvSource,
      hrvComponent: hrvComponent !== null ? Number(hrvComponent.toFixed(1)) : null,
      hrvWeightPct: weightPctFor('hrv'),
      sleepHrs: sleepHrs !== null ? Number(sleepHrs.toFixed(2)) : null,
      sleepScoreRaw: sleep?.sleep_score ?? null,
      sleepDeficitMin,
      sleepDebt7dHrs,
      sleepComponent: sleepComponent !== null ? Number(sleepComponent.toFixed(1)) : null,
      sleepWeightPct: weightPctFor('sleep'),
      stressComponent: stressComponent !== null ? Number(stressComponent.toFixed(1)) : null,
      stressWeightPct: weightPctFor('stress'),
      stateLabel,
    });

    if (strainScore !== null) {
      out.push({
        metric_key: 'strain_score',
        entity_date: date,
        algorithm_version: ALGO_VERSION_STRAIN_RECOVERY,
        value_num: strainScore,
        confidence_label: confidence,
        inputs_json: inputsPayload,
        computed_at_utc: nowIso,
      });
    }
    if (recoveryScore !== null) {
      out.push({
        metric_key: 'recovery_score',
        entity_date: date,
        algorithm_version: ALGO_VERSION_STRAIN_RECOVERY,
        value_num: recoveryScore,
        confidence_label: confidence,
        inputs_json: inputsPayload,
        computed_at_utc: nowIso,
      });
    }
    if (balance !== null) {
      out.push({
        metric_key: 'strain_recovery_balance',
        entity_date: date,
        algorithm_version: ALGO_VERSION_STRAIN_RECOVERY,
        value_num: balance,
        confidence_label: confidence,
        inputs_json: inputsPayload,
        computed_at_utc: nowIso,
      });
    }
  }

  return out;
}

export interface TrainingReadinessInput {
  sleepRows: Array<{ calendar_date: string; duration_sec: number | null; sleep_score?: number | null }>;
  sleepDebtRows: Array<{ entity_date: string; debtMin: number }>;
  hrvRows: Array<{
    calendar_date: string;
    last_night_avg_ms: number | null;
    baseline_bal_low_ms?: number | null;
    baseline_bal_hi_ms?: number | null;
  }>;
  hrvZScores: Map<string, { zScore: number | null; confidence: string }>;
  pmcByDate: Map<string, { ctl: number; atl: number; tsb: number; dayIndex: number; confidence: string }>;
  dailyStress: Array<{ calendar_date: string; avg_stress_level: number | null }>;
}

/**
 * Computes a single daily Training Readiness indicator (1–100) combining four non-overlapping pillars:
 * - Recovery (HRV reserve & 3-day trend): 30%
 * - Sleep (last night duration/score minus 7d sleep debt penalty): 28%
 * - Acute Load (PMC TSB & acute-to-chronic ratio balance): 22%
 * - Stress History (3-day weighted sentinel-stripped daytime stress): 20%
 * Weights re-normalize dynamically across observed non-null pillars; missing days are never zeroed.
 */
export function computeTrainingReadinessMetrics(
  input: TrainingReadinessInput,
  nowIso: string
): DerivedMetricRow[] {
  const sleepMap = new Map(input.sleepRows.map((r) => [r.calendar_date, r]));
  const sleepDebtMap = new Map(input.sleepDebtRows.map((r) => [r.entity_date, r.debtMin]));
  const hrvMap = new Map(input.hrvRows.map((r) => [r.calendar_date, r]));
  const stressMap = new Map(
    input.dailyStress.map((r) => [r.calendar_date, stripGarminSentinel(r.avg_stress_level)])
  );

  const dateSet = new Set<string>([
    ...sleepMap.keys(),
    ...hrvMap.keys(),
    ...input.pmcByDate.keys(),
    ...stressMap.keys(),
  ]);
  const dates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));
  const out: DerivedMetricRow[] = [];

  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const sleep = sleepMap.get(date) ?? null;
    const sleepDebtMin = sleepDebtMap.get(date) ?? null;
    const hrv = hrvMap.get(date) ?? null;
    const hrvZInfo = input.hrvZScores.get(date) ?? null;
    const pmc = input.pmcByDate.get(date) ?? null;
    const stressToday = stressMap.get(date) ?? null;

    // 1. Recovery Factor (0–100): resting HRV reserve + gentle 3-day HRV trend nudge
    let recoveryFactor: number | null = null;
    let hrvSource: 'zscore' | 'baseline_band' | null = null;
    if (hrvZInfo && hrvZInfo.zScore !== null) {
      recoveryFactor = clamp(50 + hrvZInfo.zScore * 22, 5, 98);
      hrvSource = 'zscore';
    } else if (
      hrv &&
      hrv.last_night_avg_ms !== null &&
      hrv.baseline_bal_low_ms !== undefined &&
      hrv.baseline_bal_low_ms !== null &&
      hrv.baseline_bal_hi_ms !== undefined &&
      hrv.baseline_bal_hi_ms !== null &&
      hrv.baseline_bal_hi_ms > hrv.baseline_bal_low_ms
    ) {
      const mid = (hrv.baseline_bal_low_ms + hrv.baseline_bal_hi_ms) / 2;
      const halfWidth = (hrv.baseline_bal_hi_ms - hrv.baseline_bal_low_ms) / 2;
      const norm = (hrv.last_night_avg_ms - mid) / Math.max(1, halfWidth);
      recoveryFactor = clamp(65 + norm * 22, 5, 98);
      hrvSource = 'baseline_band';
    }
    if (recoveryFactor !== null && hrv && hrv.last_night_avg_ms !== null) {
      const prevHrvVals: number[] = [];
      for (let k = Math.max(0, i - 3); k < i; k++) {
        const val = hrvMap.get(dates[k])?.last_night_avg_ms;
        if (val !== null && val !== undefined && val > 0) prevHrvVals.push(val);
      }
      const prevAvg = mean(prevHrvVals);
      if (prevAvg !== null && prevAvg > 0) {
        const trendPct = ((hrv.last_night_avg_ms - prevAvg) / prevAvg) * 100;
        recoveryFactor = clamp(recoveryFactor + clamp(trendPct * 0.4, -6, 6), 5, 99);
      }
    }

    // 2. Sleep Factor (0–100): overnight duration/score minus 7d sleep debt penalty
    const sleepHrs =
      sleep && sleep.duration_sec !== null && sleep.duration_sec > 0 ? sleep.duration_sec / 3600 : null;
    const sleepDebtHrs = sleepDebtMin !== null ? sleepDebtMin / 60 : null;
    let sleepFactor: number | null = null;
    if (sleepHrs !== null) {
      const durationPct = clamp((sleepHrs / 7.5) * 86, 15, 100);
      const baseSleep =
        sleep?.sleep_score !== null && sleep?.sleep_score !== undefined
          ? durationPct * 0.55 + clamp(sleep.sleep_score, 10, 100) * 0.45
          : durationPct;
      const debtPenalty = sleepDebtHrs !== null ? clamp(sleepDebtHrs * 4.0, 0, 22) : 0;
      sleepFactor = clamp(baseSleep - debtPenalty, 10, 100);
    }

    // 3. Acute Load Factor (0–100): PMC Form (TSB) blended with acute-to-chronic ratio when CTL is meaningful
    let loadFactor: number | null = null;
    let acwr: number | null = null;
    if (pmc) {
      const tsbScore = clamp(66 + pmc.tsb * 1.45, 10, 98);
      if (pmc.ctl >= 15) {
        acwr = pmc.atl / pmc.ctl;
        // Ideal ACWR ~0.8–1.15; penalize sudden spikes >1.3
        const acwrScore =
          acwr <= 1.15
            ? clamp(94 - Math.max(0, 0.7 - acwr) * 28, 55, 96)
            : clamp(92 - (acwr - 1.15) * 95, 12, 92);
        loadFactor = clamp(tsbScore * 0.6 + acwrScore * 0.4, 10, 98);
      } else {
        loadFactor = tsbScore;
      }
    }

    // 4. Stress History Factor (0–100): 3-day weighted average (today 0.55, d-1 0.30, d-2 0.15)
    const stressSamples: Array<{ weight: number; value: number }> = [];
    const stressWeights = [0.55, 0.3, 0.15];
    for (let offset = 0; offset < 3; offset++) {
      const idx = i - offset;
      if (idx < 0) continue;
      const val = stressMap.get(dates[idx]);
      if (val !== null && val !== undefined) {
        stressSamples.push({ weight: stressWeights[offset], value: val });
      }
    }
    const totalStressW = stressSamples.reduce((acc, s) => acc + s.weight, 0);
    const stress3dAvg =
      totalStressW > 0
        ? stressSamples.reduce((acc, s) => acc + s.value * s.weight, 0) / totalStressW
        : null;
    const stressFactor =
      stress3dAvg !== null ? clamp(100 - stress3dAvg * 0.95, 10, 100) : null;

    // Combine available pillars with dynamic weight re-normalization
    const pillars: Array<{ key: string; weight: number; score: number }> = [];
    if (recoveryFactor !== null) pillars.push({ key: 'recovery', weight: 0.3, score: recoveryFactor });
    if (sleepFactor !== null) pillars.push({ key: 'sleep', weight: 0.28, score: sleepFactor });
    if (loadFactor !== null) pillars.push({ key: 'load', weight: 0.22, score: loadFactor });
    if (stressFactor !== null) pillars.push({ key: 'stress', weight: 0.2, score: stressFactor });

    const totalWeight = pillars.reduce((acc, p) => acc + p.weight, 0);
    const score =
      totalWeight > 0
        ? Math.round(clamp(pillars.reduce((acc, p) => acc + p.score * p.weight, 0) / totalWeight, 1, 100))
        : null;

    if (score === null) continue;

    let tier = 'moderate';
    if (score >= 80) tier = 'prime';
    else if (score >= 65) tier = 'high';
    else if (score >= 45) tier = 'moderate';
    else if (score >= 25) tier = 'low';
    else tier = 'poor';

    const confidence: 'high' | 'warm_up' | 'low_coverage' =
      pillars.length >= 3 && hrvSource === 'zscore' && hrvZInfo?.confidence === 'high' && (pmc?.dayIndex ?? 0) >= 28
        ? 'high'
        : pillars.length >= 2
        ? 'warm_up'
        : 'low_coverage';

    // Identify lowest pillar as primary limiter for plain-English guidance
    let limiter: string | null = null;
    if (pillars.length > 0) {
      const lowest = [...pillars].sort((a, b) => a.score - b.score)[0];
      if (lowest.score < 70) limiter = lowest.key;
    }

    const inputsPayload = JSON.stringify({
      tier,
      limiter,
      factorsPresent: pillars.length,
      sleepFactor: sleepFactor !== null ? Number(sleepFactor.toFixed(1)) : null,
      recoveryFactor: recoveryFactor !== null ? Number(recoveryFactor.toFixed(1)) : null,
      loadFactor: loadFactor !== null ? Number(loadFactor.toFixed(1)) : null,
      stressFactor: stressFactor !== null ? Number(stressFactor.toFixed(1)) : null,
      sleepHrs: sleepHrs !== null ? Number(sleepHrs.toFixed(2)) : null,
      sleepScoreRaw: sleep?.sleep_score ?? null,
      sleepDebt7dHrs: sleepDebtHrs !== null ? Number(sleepDebtHrs.toFixed(1)) : null,
      hrvMs: hrv?.last_night_avg_ms ?? null,
      hrvZ: hrvZInfo?.zScore ?? null,
      hrvSource,
      pmcCtl: pmc ? Number(pmc.ctl.toFixed(1)) : null,
      pmcAtl: pmc ? Number(pmc.atl.toFixed(1)) : null,
      pmcTsb: pmc ? Number(pmc.tsb.toFixed(1)) : null,
      acwr: acwr !== null ? Number(acwr.toFixed(2)) : null,
      stressToday,
      stress3dAvg: stress3dAvg !== null ? Number(stress3dAvg.toFixed(1)) : null,
    });

    out.push({
      metric_key: 'training_readiness_score',
      entity_date: date,
      algorithm_version: ALGO_VERSION_TRAINING_READINESS,
      value_num: score,
      confidence_label: confidence,
      inputs_json: inputsPayload,
      computed_at_utc: nowIso,
    });
  }

  return out;
}
