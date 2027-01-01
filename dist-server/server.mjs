// server.ts
import "dotenv/config";
import crypto4 from "node:crypto";
import express2 from "express";
import fs3 from "node:fs";
import path3 from "node:path";

// server/analyticsCore.ts
var ALGO_VERSION_HRV = "hrv-z-v1.0";
var ALGO_VERSION_SLEEP = "sleep-debt-v1.0";
var ALGO_VERSION_PMC = "pmc-v1.0";
var ALGO_VERSION_WEIGHT = "weight-ewma-v1.0";
var ALGO_VERSION_STRAIN_RECOVERY = "strain-recovery-v1.0";
var ALGO_VERSION_TRAINING_READINESS = "training-readiness-v1.0";
function stripGarminSentinel(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0) return null;
  return value;
}
function mean(values) {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}
function stdDev(values) {
  if (values.length < 2) return null;
  const avg = mean(values);
  const variance = values.reduce((acc, v) => acc + Math.pow(v - avg, 2), 0) / values.length;
  return Math.sqrt(variance);
}
function computeSleepDurationSecFromUtc(startUtcMs, endUtcMs) {
  if (startUtcMs === null || endUtcMs === null || !Number.isFinite(startUtcMs) || !Number.isFinite(endUtcMs)) {
    return null;
  }
  const delta = Math.round((endUtcMs - startUtcMs) / 1e3);
  if (delta <= 0 || delta > 24 * 3600) return null;
  return delta;
}
function averageStressSamples(rawSamples) {
  const valid = [];
  let droppedSentinels = 0;
  for (const s of rawSamples) {
    if (s === null || s === void 0) continue;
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
    droppedSentinels
  };
}
function computeHrvBaselineMetrics(rows, nowIso) {
  const sorted = [...rows].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i];
    const window7 = sorted.slice(Math.max(0, i - 6), i + 1).map((r) => r.last_night_avg_ms).filter((v) => v !== null && v > 0);
    const window28 = sorted.slice(Math.max(0, i - 27), i + 1).map((r) => r.last_night_avg_ms).filter((v) => v !== null && v > 0);
    const avg7 = mean(window7);
    const avg28 = mean(window28);
    const sd28 = stdDev(window28);
    if (avg7 !== null) {
      out.push({
        metric_key: "hrv_7d_avg",
        entity_date: row.calendar_date,
        algorithm_version: ALGO_VERSION_HRV,
        value_num: Number(avg7.toFixed(2)),
        confidence_label: window7.length >= 5 ? "high" : "low_coverage",
        inputs_json: JSON.stringify({ n7: window7.length }),
        computed_at_utc: nowIso
      });
    }
    if (window28.length >= 14 && avg7 !== null && avg28 !== null && sd28 !== null && sd28 > 0.01) {
      const z = (avg7 - avg28) / sd28;
      out.push({
        metric_key: "hrv_zscore",
        entity_date: row.calendar_date,
        algorithm_version: ALGO_VERSION_HRV,
        value_num: Number(z.toFixed(3)),
        confidence_label: window28.length >= 21 ? "high" : "warm_up",
        inputs_json: JSON.stringify({ n28: window28.length, mean28: Number(avg28.toFixed(2)), sd28: Number(sd28.toFixed(2)) }),
        computed_at_utc: nowIso
      });
    } else if (row.last_night_avg_ms !== null) {
      out.push({
        metric_key: "hrv_zscore",
        entity_date: row.calendar_date,
        algorithm_version: ALGO_VERSION_HRV,
        value_num: null,
        confidence_label: "warm_up",
        inputs_json: JSON.stringify({ n28: window28.length, minRequired: 14 }),
        computed_at_utc: nowIso
      });
    }
  }
  return out;
}
function computeSleepDebtMetrics(rows, nowIso, targetSleepHours = 7.5) {
  const targetSec = targetSleepHours * 3600;
  const sorted = [...rows].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const out = [];
  for (let i = 0; i < sorted.length; i++) {
    const window7 = sorted.slice(Math.max(0, i - 6), i + 1).map((r) => r.duration_sec).filter((v) => v !== null && v > 0);
    if (window7.length === 0) continue;
    const debtMin = window7.reduce((sum, sec) => sum + Math.max(0, (targetSec - sec) / 60), 0);
    out.push({
      metric_key: "sleep_debt_7d",
      entity_date: sorted[i].calendar_date,
      algorithm_version: ALGO_VERSION_SLEEP,
      value_num: Number(debtMin.toFixed(1)),
      confidence_label: window7.length >= 5 ? "high" : "low_coverage",
      inputs_json: JSON.stringify({ recordedNights: window7.length, targetHours: targetSleepHours }),
      computed_at_utc: nowIso
    });
  }
  return out;
}
function computePmcMetrics(dailyLoads, nowIso) {
  const sorted = [...dailyLoads].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const out = [];
  let ctl = 0;
  let atl = 0;
  for (let i = 0; i < sorted.length; i++) {
    const load = Number.isFinite(sorted[i].tss) ? Math.max(0, sorted[i].tss) : 0;
    ctl = ctl + (load - ctl) / 42;
    atl = atl + (load - atl) / 7;
    const tsb = ctl - atl;
    const confidence = i + 1 >= 42 ? "high" : "warm_up";
    out.push(
      {
        metric_key: "pmc_ctl",
        entity_date: sorted[i].calendar_date,
        algorithm_version: ALGO_VERSION_PMC,
        value_num: Number(ctl.toFixed(2)),
        confidence_label: confidence,
        inputs_json: JSON.stringify({ dayIndex: i + 1, load }),
        computed_at_utc: nowIso
      },
      {
        metric_key: "pmc_atl",
        entity_date: sorted[i].calendar_date,
        algorithm_version: ALGO_VERSION_PMC,
        value_num: Number(atl.toFixed(2)),
        confidence_label: confidence,
        inputs_json: JSON.stringify({ dayIndex: i + 1, load }),
        computed_at_utc: nowIso
      },
      {
        metric_key: "pmc_tsb",
        entity_date: sorted[i].calendar_date,
        algorithm_version: ALGO_VERSION_PMC,
        value_num: Number(tsb.toFixed(2)),
        confidence_label: confidence,
        inputs_json: JSON.stringify({ dayIndex: i + 1 }),
        computed_at_utc: nowIso
      }
    );
  }
  return out;
}
function computeWeightEwmaMetrics(rows, nowIso, alpha = 0.12) {
  const sorted = [...rows].sort((a, b) => a.calendar_date.localeCompare(b.calendar_date));
  const out = [];
  let ewmaKg = null;
  for (let i = 0; i < sorted.length; i++) {
    const kg = sorted[i].weight_grams / 1e3;
    if (!Number.isFinite(kg) || kg <= 0) continue;
    ewmaKg = ewmaKg === null ? kg : alpha * kg + (1 - alpha) * ewmaKg;
    out.push({
      metric_key: "weight_ewma_kg",
      entity_date: sorted[i].calendar_date,
      algorithm_version: ALGO_VERSION_WEIGHT,
      value_num: Number(ewmaKg.toFixed(2)),
      confidence_label: i + 1 >= 7 ? "high" : "warm_up",
      inputs_json: JSON.stringify({ rawKg: Number(kg.toFixed(2)), alpha }),
      computed_at_utc: nowIso
    });
  }
  return out;
}
function computeAerobicDecouplingPct(firstHalfSpeedMps, firstHalfAvgHr, secondHalfSpeedMps, secondHalfAvgHr) {
  if (firstHalfAvgHr <= 0 || secondHalfAvgHr <= 0 || firstHalfSpeedMps <= 0) return null;
  const ef1 = firstHalfSpeedMps / firstHalfAvgHr;
  const ef2 = secondHalfSpeedMps / secondHalfAvgHr;
  if (ef1 <= 0) return null;
  return Number(((ef1 - ef2) / ef1 * 100).toFixed(2));
}
function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}
function computeStrainRecoveryMetrics(input, nowIso) {
  const loadMap = new Map(input.dailyLoads.map((r) => [r.calendar_date, r.tss]));
  const stressMap = new Map(input.dailyStress.map((r) => [r.calendar_date, stripGarminSentinel(r.avg_stress_level)]));
  const hrvMap = new Map(input.hrvRows.map((r) => [r.calendar_date, r]));
  const sleepMap = new Map(input.sleepRows.map((r) => [r.calendar_date, r]));
  const sleepDebtMap = new Map((input.sleepDebtRows ?? []).map((r) => [r.entity_date, r.debtMin]));
  const dateSet = /* @__PURE__ */ new Set([
    ...loadMap.keys(),
    ...stressMap.keys(),
    ...hrvMap.keys(),
    ...sleepMap.keys()
  ]);
  const dates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));
  const out = [];
  for (const date of dates) {
    const activityTss = Math.max(0, loadMap.get(date) ?? 0);
    const stressLevel = stressMap.get(date) ?? null;
    const hrv = hrvMap.get(date) ?? null;
    const hrvZInfo = input.hrvZScores.get(date) ?? null;
    const sleep = sleepMap.get(date) ?? null;
    const sleepDebtMin = sleepDebtMap.get(date) ?? null;
    const stressLoadBump = stressLevel !== null ? Math.max(0, stressLevel - 20) * 0.35 : 0;
    const effectiveLoad = activityTss + stressLoadBump;
    const strainScore = activityTss > 0 || stressLevel !== null ? Number(clamp(100 * (1 - Math.exp(-effectiveLoad / 110)), 0, 100).toFixed(1)) : null;
    const workoutLoadSharePct = effectiveLoad > 0 ? Number((activityTss / effectiveLoad * 100).toFixed(1)) : 0;
    const passiveStressSharePct = effectiveLoad > 0 ? Number((stressLoadBump / effectiveLoad * 100).toFixed(1)) : 0;
    const components = [];
    let hrvComponent = null;
    let hrvSource = null;
    if (hrvZInfo && hrvZInfo.zScore !== null) {
      hrvComponent = clamp(50 + hrvZInfo.zScore * 22, 5, 98);
      hrvSource = "zscore";
      components.push({ key: "hrv", weight: 0.55, score: hrvComponent });
    } else if (hrv && hrv.last_night_avg_ms !== null && hrv.baseline_bal_low_ms !== void 0 && hrv.baseline_bal_low_ms !== null && hrv.baseline_bal_hi_ms !== void 0 && hrv.baseline_bal_hi_ms !== null && hrv.baseline_bal_hi_ms > hrv.baseline_bal_low_ms) {
      const mid = (hrv.baseline_bal_low_ms + hrv.baseline_bal_hi_ms) / 2;
      const halfWidth = (hrv.baseline_bal_hi_ms - hrv.baseline_bal_low_ms) / 2;
      const norm = (hrv.last_night_avg_ms - mid) / Math.max(1, halfWidth);
      hrvComponent = clamp(65 + norm * 22, 5, 98);
      hrvSource = "baseline_band";
      components.push({ key: "hrv", weight: 0.55, score: hrvComponent });
    }
    const sleepHrs = sleep && sleep.duration_sec !== null && sleep.duration_sec > 0 ? sleep.duration_sec / 3600 : null;
    const sleepDeficitMin = sleepHrs !== null ? Math.round(Math.max(0, (7.5 - sleepHrs) * 60)) : null;
    const sleepDebt7dHrs = sleepDebtMin !== null ? Number((sleepDebtMin / 60).toFixed(1)) : null;
    let sleepComponent = null;
    if (sleepHrs !== null) {
      const durationPct = clamp(sleepHrs / 7.5 * 85, 15, 100);
      sleepComponent = sleep?.sleep_score !== null && sleep?.sleep_score !== void 0 ? durationPct * 0.55 + clamp(sleep.sleep_score, 10, 100) * 0.45 : durationPct;
      components.push({ key: "sleep", weight: 0.3, score: sleepComponent });
    }
    let stressComponent = null;
    if (stressLevel !== null) {
      stressComponent = clamp(100 - stressLevel * 0.9, 10, 100);
      components.push({ key: "stress", weight: 0.15, score: stressComponent });
    }
    const totalWeight = components.reduce((acc, c) => acc + c.weight, 0);
    const weightPctFor = (k) => {
      if (totalWeight <= 0) return 0;
      const found = components.find((c) => c.key === k);
      return found ? Number((found.weight / totalWeight * 100).toFixed(1)) : 0;
    };
    const recoveryScore = totalWeight > 0 ? Number(
      clamp(
        components.reduce((acc, c) => acc + c.score * c.weight, 0) / totalWeight,
        0,
        100
      ).toFixed(1)
    ) : null;
    const balance = recoveryScore !== null && strainScore !== null ? Number((recoveryScore - strainScore).toFixed(1)) : null;
    const confidence = hrvSource === "zscore" && hrvZInfo?.confidence === "high" && components.length >= 2 ? "high" : hrvSource !== null ? "warm_up" : "low_coverage";
    let stateLabel = "insufficient_data";
    if (recoveryScore !== null && strainScore !== null) {
      if (strainScore - recoveryScore >= 18) stateLabel = "overreaching";
      else if (recoveryScore < 45 && strainScore <= 40) stateLabel = "recovery_day";
      else if (recoveryScore >= 72 && strainScore < 30) stateLabel = "primed_low_strain";
      else if (recoveryScore >= 55 && Math.abs(strainScore - recoveryScore) <= 22) stateLabel = "optimal_build";
      else stateLabel = "balanced";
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
      hrvWeightPct: weightPctFor("hrv"),
      sleepHrs: sleepHrs !== null ? Number(sleepHrs.toFixed(2)) : null,
      sleepScoreRaw: sleep?.sleep_score ?? null,
      sleepDeficitMin,
      sleepDebt7dHrs,
      sleepComponent: sleepComponent !== null ? Number(sleepComponent.toFixed(1)) : null,
      sleepWeightPct: weightPctFor("sleep"),
      stressComponent: stressComponent !== null ? Number(stressComponent.toFixed(1)) : null,
      stressWeightPct: weightPctFor("stress"),
      stateLabel
    });
    if (strainScore !== null) {
      out.push({
        metric_key: "strain_score",
        entity_date: date,
        algorithm_version: ALGO_VERSION_STRAIN_RECOVERY,
        value_num: strainScore,
        confidence_label: confidence,
        inputs_json: inputsPayload,
        computed_at_utc: nowIso
      });
    }
    if (recoveryScore !== null) {
      out.push({
        metric_key: "recovery_score",
        entity_date: date,
        algorithm_version: ALGO_VERSION_STRAIN_RECOVERY,
        value_num: recoveryScore,
        confidence_label: confidence,
        inputs_json: inputsPayload,
        computed_at_utc: nowIso
      });
    }
    if (balance !== null) {
      out.push({
        metric_key: "strain_recovery_balance",
        entity_date: date,
        algorithm_version: ALGO_VERSION_STRAIN_RECOVERY,
        value_num: balance,
        confidence_label: confidence,
        inputs_json: inputsPayload,
        computed_at_utc: nowIso
      });
    }
  }
  return out;
}
function computeTrainingReadinessMetrics(input, nowIso) {
  const sleepMap = new Map(input.sleepRows.map((r) => [r.calendar_date, r]));
  const sleepDebtMap = new Map(input.sleepDebtRows.map((r) => [r.entity_date, r.debtMin]));
  const hrvMap = new Map(input.hrvRows.map((r) => [r.calendar_date, r]));
  const stressMap = new Map(
    input.dailyStress.map((r) => [r.calendar_date, stripGarminSentinel(r.avg_stress_level)])
  );
  const dateSet = /* @__PURE__ */ new Set([
    ...sleepMap.keys(),
    ...hrvMap.keys(),
    ...input.pmcByDate.keys(),
    ...stressMap.keys()
  ]);
  const dates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));
  const out = [];
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const sleep = sleepMap.get(date) ?? null;
    const sleepDebtMin = sleepDebtMap.get(date) ?? null;
    const hrv = hrvMap.get(date) ?? null;
    const hrvZInfo = input.hrvZScores.get(date) ?? null;
    const pmc = input.pmcByDate.get(date) ?? null;
    const stressToday = stressMap.get(date) ?? null;
    let recoveryFactor = null;
    let hrvSource = null;
    if (hrvZInfo && hrvZInfo.zScore !== null) {
      recoveryFactor = clamp(50 + hrvZInfo.zScore * 22, 5, 98);
      hrvSource = "zscore";
    } else if (hrv && hrv.last_night_avg_ms !== null && hrv.baseline_bal_low_ms !== void 0 && hrv.baseline_bal_low_ms !== null && hrv.baseline_bal_hi_ms !== void 0 && hrv.baseline_bal_hi_ms !== null && hrv.baseline_bal_hi_ms > hrv.baseline_bal_low_ms) {
      const mid = (hrv.baseline_bal_low_ms + hrv.baseline_bal_hi_ms) / 2;
      const halfWidth = (hrv.baseline_bal_hi_ms - hrv.baseline_bal_low_ms) / 2;
      const norm = (hrv.last_night_avg_ms - mid) / Math.max(1, halfWidth);
      recoveryFactor = clamp(65 + norm * 22, 5, 98);
      hrvSource = "baseline_band";
    }
    if (recoveryFactor !== null && hrv && hrv.last_night_avg_ms !== null) {
      const prevHrvVals = [];
      for (let k = Math.max(0, i - 3); k < i; k++) {
        const val = hrvMap.get(dates[k])?.last_night_avg_ms;
        if (val !== null && val !== void 0 && val > 0) prevHrvVals.push(val);
      }
      const prevAvg = mean(prevHrvVals);
      if (prevAvg !== null && prevAvg > 0) {
        const trendPct = (hrv.last_night_avg_ms - prevAvg) / prevAvg * 100;
        recoveryFactor = clamp(recoveryFactor + clamp(trendPct * 0.4, -6, 6), 5, 99);
      }
    }
    const sleepHrs = sleep && sleep.duration_sec !== null && sleep.duration_sec > 0 ? sleep.duration_sec / 3600 : null;
    const sleepDebtHrs = sleepDebtMin !== null ? sleepDebtMin / 60 : null;
    let sleepFactor = null;
    if (sleepHrs !== null) {
      const durationPct = clamp(sleepHrs / 7.5 * 86, 15, 100);
      const baseSleep = sleep?.sleep_score !== null && sleep?.sleep_score !== void 0 ? durationPct * 0.55 + clamp(sleep.sleep_score, 10, 100) * 0.45 : durationPct;
      const debtPenalty = sleepDebtHrs !== null ? clamp(sleepDebtHrs * 4, 0, 22) : 0;
      sleepFactor = clamp(baseSleep - debtPenalty, 10, 100);
    }
    let loadFactor = null;
    let acwr = null;
    if (pmc) {
      const tsbScore = clamp(66 + pmc.tsb * 1.45, 10, 98);
      if (pmc.ctl >= 15) {
        acwr = pmc.atl / pmc.ctl;
        const acwrScore = acwr <= 1.15 ? clamp(94 - Math.max(0, 0.7 - acwr) * 28, 55, 96) : clamp(92 - (acwr - 1.15) * 95, 12, 92);
        loadFactor = clamp(tsbScore * 0.6 + acwrScore * 0.4, 10, 98);
      } else {
        loadFactor = tsbScore;
      }
    }
    const stressSamples = [];
    const stressWeights = [0.55, 0.3, 0.15];
    for (let offset = 0; offset < 3; offset++) {
      const idx = i - offset;
      if (idx < 0) continue;
      const val = stressMap.get(dates[idx]);
      if (val !== null && val !== void 0) {
        stressSamples.push({ weight: stressWeights[offset], value: val });
      }
    }
    const totalStressW = stressSamples.reduce((acc, s) => acc + s.weight, 0);
    const stress3dAvg = totalStressW > 0 ? stressSamples.reduce((acc, s) => acc + s.value * s.weight, 0) / totalStressW : null;
    const stressFactor = stress3dAvg !== null ? clamp(100 - stress3dAvg * 0.95, 10, 100) : null;
    const pillars = [];
    if (recoveryFactor !== null) pillars.push({ key: "recovery", weight: 0.3, score: recoveryFactor });
    if (sleepFactor !== null) pillars.push({ key: "sleep", weight: 0.28, score: sleepFactor });
    if (loadFactor !== null) pillars.push({ key: "load", weight: 0.22, score: loadFactor });
    if (stressFactor !== null) pillars.push({ key: "stress", weight: 0.2, score: stressFactor });
    const totalWeight = pillars.reduce((acc, p) => acc + p.weight, 0);
    const score = totalWeight > 0 ? Math.round(clamp(pillars.reduce((acc, p) => acc + p.score * p.weight, 0) / totalWeight, 1, 100)) : null;
    if (score === null) continue;
    let tier = "moderate";
    if (score >= 80) tier = "prime";
    else if (score >= 65) tier = "high";
    else if (score >= 45) tier = "moderate";
    else if (score >= 25) tier = "low";
    else tier = "poor";
    const confidence = pillars.length >= 3 && hrvSource === "zscore" && hrvZInfo?.confidence === "high" && (pmc?.dayIndex ?? 0) >= 28 ? "high" : pillars.length >= 2 ? "warm_up" : "low_coverage";
    let limiter = null;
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
      stress3dAvg: stress3dAvg !== null ? Number(stress3dAvg.toFixed(1)) : null
    });
    out.push({
      metric_key: "training_readiness_score",
      entity_date: date,
      algorithm_version: ALGO_VERSION_TRAINING_READINESS,
      value_num: score,
      confidence_label: confidence,
      inputs_json: inputsPayload,
      computed_at_utc: nowIso
    });
  }
  return out;
}

// server/authVault.ts
import crypto from "node:crypto";

// server/contracts.ts
var REGION_HOSTS = {
  global: "personal.connectapi.garmin.com",
  cn: "personal.connectapi.garmin.cn"
};
var ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function isValidIsoDate(value) {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}
function addDaysIso(dateStr, deltaDays) {
  const dt = /* @__PURE__ */ new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}
function todayUtcIso() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
function chunkDateRange(startDate, endDate, maxChunkDays) {
  const chunks = [];
  if (maxChunkDays < 1 || startDate > endDate) return chunks;
  let cursor = startDate;
  while (cursor <= endDate) {
    const tentativeEnd = addDaysIso(cursor, maxChunkDays - 1);
    const end = tentativeEnd < endDate ? tentativeEnd : endDate;
    chunks.push({ start: cursor, end });
    cursor = addDaysIso(end, 1);
  }
  return chunks;
}

// server/authVault.ts
var AuthRevokedError = class extends Error {
  constructor(message) {
    super(message);
    this.code = "KEY_EXPIRED_OR_REVOKED";
    this.name = "AuthRevokedError";
  }
};
function decodeJwtExpUnix(token) {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof payload.exp === "number" && Number.isFinite(payload.exp) ? payload.exp : null;
  } catch {
    return null;
  }
}
function sha256Hex(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}
function redactSecrets(message, secrets) {
  let out = message;
  for (const s of secrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join("[REDACTED]");
    }
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, "Bearer [REDACTED]");
  out = out.replace(/ApiKey\s+[^\s"']+/gi, "ApiKey [REDACTED]");
  return out;
}
var AuthVault = class {
  constructor(options) {
    this.skewSec = 300;
    this.cachedToken = null;
    this.cachedExpSec = null;
    this.lastExchangeAtUtc = null;
    this.inFlight = null;
    const rawKey = (options.apiKey ?? "").trim();
    this.apiKey = rawKey.length > 0 ? rawKey : null;
    this.regionHost = REGION_HOSTS[options.region ?? "global"];
    this.loopbackBaseUrl = options.loopbackBaseUrl ? validateLoopbackUrl(options.loopbackBaseUrl) : null;
    const tier = options.expiryTierDays ?? 90;
    this.expiryTierDays = [30, 90, 180, 365].includes(tier) ? tier : 90;
    this.expiresAtUtc = options.expiresAtUtc && options.expiresAtUtc.trim() ? options.expiresAtUtc.trim() : null;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.status = this.computeBaseStatus();
    this.exchangeFn = options.exchangeFn ?? ((key, host) => defaultTokenExchange(key, host, this.loopbackBaseUrl));
  }
  computeBaseStatus() {
    if (!this.apiKey) return "unconfigured";
    if (this.expiresAtUtc) {
      const daysLeft = (Date.parse(this.expiresAtUtc) - this.nowMs()) / (24 * 3600 * 1e3);
      if (daysLeft <= 0) return "expired";
      if (daysLeft <= 14) return "expiring_soon";
    }
    return "active";
  }
  getRegionHost() {
    return this.regionHost;
  }
  getLoopbackBaseUrl() {
    return this.loopbackBaseUrl;
  }
  isConfigured() {
    return this.apiKey !== null;
  }
  getKnownSecrets() {
    return [this.apiKey, this.cachedToken].filter((v) => Boolean(v));
  }
  getStatus() {
    const daysUntilExpiry = this.expiresAtUtc ? Math.floor((Date.parse(this.expiresAtUtc) - this.nowMs()) / (24 * 3600 * 1e3)) : null;
    return {
      configured: this.apiKey !== null,
      regionHost: this.regionHost,
      keyFingerprintPrefix: this.apiKey ? sha256Hex(this.apiKey).slice(0, 8) : null,
      keyExpiryTierDays: this.apiKey ? this.expiryTierDays : null,
      keyExpiresAtUtc: this.expiresAtUtc,
      daysUntilExpiry,
      lastTokenExchangeAt: this.lastExchangeAtUtc,
      lastJwtExpUtc: this.cachedExpSec ? new Date(this.cachedExpSec * 1e3).toISOString() : null,
      status: this.status === "revoked" ? "revoked" : this.computeBaseStatus()
    };
  }
  clearCachedToken() {
    this.cachedToken = null;
    this.cachedExpSec = null;
  }
  async getBearerToken(forceRefresh = false) {
    if (!this.apiKey) {
      throw new AuthRevokedError("GARMIN_PERSONAL_API_KEY is not configured on the server.");
    }
    if (this.status === "revoked") {
      throw new AuthRevokedError("Garmin Personal API key was revoked or rejected.");
    }
    const nowSec = Math.floor(this.nowMs() / 1e3);
    if (!forceRefresh && this.cachedToken && this.cachedExpSec && this.cachedExpSec - this.skewSec > nowSec) {
      return this.cachedToken;
    }
    if (this.inFlight) {
      return this.inFlight;
    }
    this.inFlight = (async () => {
      try {
        const res = await this.exchangeFn(this.apiKey, this.regionHost);
        const decodedExp = res.expUnixSec ?? decodeJwtExpUnix(res.accessToken) ?? nowSec + 23 * 3600;
        this.cachedToken = res.accessToken;
        this.cachedExpSec = decodedExp;
        this.lastExchangeAtUtc = new Date(this.nowMs()).toISOString();
        this.status = this.computeBaseStatus();
        return res.accessToken;
      } catch (err) {
        this.clearCachedToken();
        if (err instanceof AuthRevokedError) {
          this.status = "revoked";
          throw err;
        }
        const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), this.getKnownSecrets());
        throw new Error(`Token exchange failed: ${safeMsg}`);
      } finally {
        this.inFlight = null;
      }
    })();
    return this.inFlight;
  }
};
var ALLOWED_TOKEN_HOSTS = new Set(Object.values(REGION_HOSTS));
function validateLoopbackUrl(raw) {
  const parsed = new URL(raw);
  if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" || !parsed.port) {
    throw new Error("Mock loopback base URL must be http://127.0.0.1:<port>.");
  }
  return `http://127.0.0.1:${parsed.port}`;
}
async function defaultTokenExchange(apiKey, regionHost, loopbackBaseUrl = null) {
  let baseUrl;
  if (loopbackBaseUrl) {
    baseUrl = validateLoopbackUrl(loopbackBaseUrl);
  } else {
    if (!ALLOWED_TOKEN_HOSTS.has(regionHost)) {
      throw new Error(`Disallowed Garmin host: ${regionHost}`);
    }
    baseUrl = `https://${regionHost}`;
  }
  const url = `${baseUrl}/personalapitoken-service/personal-api/personal-api-key/token`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `ApiKey ${apiKey}`,
      Accept: "application/json, text/plain"
    }
  });
  if (resp.status === 401 || resp.status === 403) {
    throw new AuthRevokedError(`Garmin /token rejected API key with HTTP ${resp.status}.`);
  }
  if (!resp.ok) {
    throw new Error(`Garmin /token returned HTTP ${resp.status}.`);
  }
  const text = (await resp.text()).trim();
  let token = text;
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      const candidate = parsed.access_token ?? parsed.token ?? parsed.accessToken;
      if (typeof candidate === "string" && candidate.length > 0) {
        token = candidate;
      }
    } catch {
    }
  }
  if (!token || token.length < 16) {
    throw new Error("Garmin /token returned an empty or unexpected token payload.");
  }
  return {
    accessToken: token,
    expUnixSec: decodeJwtExpUnix(token)
  };
}

// server/garminClient.ts
var ALLOWED_HOSTS = new Set(Object.values(REGION_HOSTS));
function parseRetryAfterMs(headerVal) {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.round(numeric * 1e3);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}
function computeFullJitterDelayMs(attempt, baseMs, capMs, randFn = Math.random) {
  const ceiling = Math.min(capMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  return Math.round(ceiling * randFn());
}
var GarminReadOnlyClient = class {
  constructor(options) {
    this.requestsMade = 0;
    this.rateLimitHits = 0;
    this.lastBackoffDelaysMs = [];
    this.vault = options.vault;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.pacingDelayMs = options.pacingDelayMs ?? 150;
    this.backoff = {
      baseMs: options.backoff?.baseMs ?? 2e3,
      capMs: options.backoff?.capMs ?? 12e4,
      maxAttempts: options.backoff?.maxAttempts ?? 5,
      sleepFn: options.backoff?.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      randFn: options.backoff?.randFn ?? Math.random
    };
  }
  buildUrl(pathname) {
    if (!pathname.startsWith("/")) {
      throw new Error("Garmin API path must start with /");
    }
    const loopback = this.vault.getLoopbackBaseUrl();
    if (loopback) {
      const url2 = new URL(`${loopback}${pathname}`);
      if (url2.hostname !== "127.0.0.1" || url2.protocol !== "http:") {
        throw new Error("Mock URL escaped 127.0.0.1 loopback origin.");
      }
      return url2.toString();
    }
    const host = this.vault.getRegionHost();
    if (!ALLOWED_HOSTS.has(host)) {
      throw new Error(`Disallowed Garmin API host: ${host}`);
    }
    const url = new URL(`https://${host}${pathname}`);
    if (url.hostname !== host || url.protocol !== "https:") {
      throw new Error("Resolved URL escaped allowlisted Garmin HTTPS origin.");
    }
    return url.toString();
  }
  async requestWithGuards(pathname, accept) {
    const url = this.buildUrl(pathname);
    let retried401 = false;
    let attempt = 0;
    while (true) {
      if (this.pacingDelayMs > 0 && this.requestsMade > 0 && attempt === 0) {
        await this.backoff.sleepFn(this.pacingDelayMs);
      }
      const token = await this.vault.getBearerToken(false);
      this.requestsMade += 1;
      const resp = await this.fetchImpl(url, {
        method: "GET",
        // Read-only enforcement
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: accept
        }
      });
      if (resp.status === 401 && !retried401) {
        retried401 = true;
        this.vault.clearCachedToken();
        await this.vault.getBearerToken(true);
        continue;
      }
      if (resp.status === 401) {
        throw new AuthRevokedError("HTTP 401 persisted after single-flight token refresh.");
      }
      if (resp.status === 429 || resp.status >= 500 && resp.status < 600) {
        if (resp.status === 429) this.rateLimitHits += 1;
        attempt += 1;
        if (attempt > this.backoff.maxAttempts) {
          const safeErr = redactSecrets(
            `Exhausted ${this.backoff.maxAttempts} retries after HTTP ${resp.status} on ${pathname}`,
            this.vault.getKnownSecrets()
          );
          throw new Error(safeErr);
        }
        const retryAfter = resp.status === 429 ? parseRetryAfterMs(resp.headers.get("retry-after")) : null;
        const delayMs = retryAfter !== null ? Math.min(this.backoff.capMs, retryAfter) : computeFullJitterDelayMs(attempt, this.backoff.baseMs, this.backoff.capMs, this.backoff.randFn);
        this.lastBackoffDelaysMs.push(delayMs);
        await this.backoff.sleepFn(delayMs);
        continue;
      }
      if (resp.status === 404) {
        return resp;
      }
      if (!resp.ok) {
        const safeErr = redactSecrets(`Garmin GET ${pathname} failed with HTTP ${resp.status}`, this.vault.getKnownSecrets());
        throw new Error(safeErr);
      }
      return resp;
    }
  }
  async getJson(endpointKey, pathname) {
    const resp = await this.requestWithGuards(pathname, "application/json");
    const fetchedAtUtc = (/* @__PURE__ */ new Date()).toISOString();
    if (resp.status === 404) {
      return {
        status: 404,
        data: null,
        rawText: "",
        contentSha256: sha256Hex("404_TOMBSTONE"),
        byteLength: 0,
        fetchedAtUtc,
        endpointKey
      };
    }
    const rawText = await resp.text();
    const contentSha256 = sha256Hex(rawText);
    const data = rawText ? JSON.parse(rawText) : null;
    return {
      status: 200,
      data,
      rawText,
      contentSha256,
      byteLength: Buffer.byteLength(rawText, "utf8"),
      fetchedAtUtc,
      endpointKey
    };
  }
  async downloadActivityFitZip(activityId) {
    if (!Number.isInteger(activityId) || activityId <= 0) {
      throw new Error("Invalid activityId for FIT archive download.");
    }
    const resp = await this.requestWithGuards(
      `/download-service/files/activity/${activityId}`,
      "application/zip, application/octet-stream"
    );
    const fetchedAtUtc = (/* @__PURE__ */ new Date()).toISOString();
    if (resp.status === 404) {
      return { status: 404, bytes: null, zipSha256: null, byteLength: 0, contentType: null, fetchedAtUtc };
    }
    const ab = await resp.arrayBuffer();
    const bytes = new Uint8Array(ab);
    return {
      status: 200,
      bytes,
      zipSha256: sha256Hex(bytes),
      byteLength: bytes.byteLength,
      contentType: resp.headers.get("content-type"),
      fetchedAtUtc
    };
  }
  getUserProfileSettings() {
    return this.getJson("user_profile", "/userprofile-service/userprofile/user-settings");
  }
  getActivities(start = 0, limit = 50) {
    const safeStart = Math.max(0, Math.floor(start));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    return this.getJson(
      "activities_list",
      `/activitylist-service/activities/search/activities?start=${safeStart}&limit=${safeLimit}`
    );
  }
  getDailyStressRange(startDate, endDate) {
    return this.getJson(
      "stress_range",
      `/usersummary-service/stats/stress/daily/${encodeURIComponent(startDate)}/${encodeURIComponent(endDate)}`
    );
  }
  getSleepDay(date) {
    return this.getJson("sleep_daily", `/sleep-service/sleep/dailySleepData?date=${encodeURIComponent(date)}`);
  }
  getHrvRange(startDate, endDate) {
    return this.getJson("hrv_range", `/hrv-service/hrv/daily/${encodeURIComponent(startDate)}/${encodeURIComponent(endDate)}`);
  }
  getWeightRange(startDate, endDate) {
    return this.getJson("weight_range", `/weight-service/weight/range/${encodeURIComponent(startDate)}/${encodeURIComponent(endDate)}`);
  }
  getActivitySplits(activityId) {
    if (!Number.isInteger(activityId) || activityId <= 0) {
      throw new Error("Invalid activityId for activity splits request.");
    }
    return this.getJson("activity_splits", `/activity-service/activity/${activityId}/splits`);
  }
};

// server/sqliteStore.ts
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
var SqliteStore = class {
  constructor(options) {
    this.isMemory = options.dbPath === ":memory:";
    this.dbPath = this.isMemory ? ":memory:" : path.resolve(options.dbPath);
    if (!this.isMemory) {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    const migPath = options.migrationSqlPath ?? path.resolve(process.cwd(), "schemas", "migrations", "0001_init.sql");
    const sql = fs.readFileSync(migPath, "utf8");
    const effectiveSql = this.isMemory ? sql.replace("PRAGMA journal_mode = WAL;", "-- in-memory skip WAL") : sql;
    this.db.exec(effectiveSql);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS journal_entries (
        calendar_date TEXT PRIMARY KEY,
        tags_json TEXT NOT NULL DEFAULT '[]',
        note TEXT NOT NULL DEFAULT '',
        mood_score INTEGER,
        soreness_score INTEGER,
        updated_at_utc TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS athlete_targets (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        sleep_goal_hrs REAL NOT NULL DEFAULT 7.5,
        weekly_hours_target REAL NOT NULL DEFAULT 7.0,
        weekly_distance_km_target REAL NOT NULL DEFAULT 45.0,
        weight_goal_kg REAL NOT NULL DEFAULT 70.5,
        resting_hr_baseline_bpm REAL,
        max_hr_bpm INTEGER NOT NULL DEFAULT 188,
        updated_at_utc TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS quarantine_imports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        filename TEXT NOT NULL,
        file_kind TEXT NOT NULL CHECK (file_kind IN ('csv', 'fit', 'zip')),
        content_sha256 TEXT NOT NULL UNIQUE,
        byte_length INTEGER NOT NULL,
        storage_relpath TEXT NOT NULL,
        magic_valid INTEGER NOT NULL DEFAULT 0,
        summary_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'approved_archive', 'rejected')),
        notes TEXT NOT NULL DEFAULT '',
        created_at_utc TEXT NOT NULL,
        updated_at_utc TEXT NOT NULL
      );
    `);
  }
  getJournalMode() {
    const row = this.db.prepare("PRAGMA journal_mode;").get();
    return row?.journal_mode ?? "unknown";
  }
  getTableCounts() {
    const tables = [
      "auth_metadata",
      "sync_runs",
      "sync_watermarks",
      "raw_payloads",
      "fit_artifacts",
      "daily_summaries",
      "sleep_sessions",
      "hrv_daily",
      "body_battery_intervals",
      "activities",
      "activity_laps",
      "weight_logs",
      "nutrition_logs",
      "derived_metrics",
      "journal_entries",
      "athlete_targets",
      "quarantine_imports"
    ];
    const counts = {};
    for (const table of tables) {
      const row = this.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get();
      counts[table] = Number(row?.c ?? 0);
    }
    return counts;
  }
  upsertAuthMetadata(auth) {
    if (!auth.configured || !auth.keyFingerprintPrefix) return;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const mappedStatus = auth.status === "unconfigured" ? "active" : auth.status;
    this.db.prepare(
      `INSERT INTO auth_metadata (
          id, region_host, key_fingerprint_prefix, key_expiry_tier_days,
          key_issued_at_utc, key_expires_at_utc, last_token_exchange_at,
          last_jwt_exp_utc, status, updated_at_utc
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          region_host = excluded.region_host,
          key_fingerprint_prefix = excluded.key_fingerprint_prefix,
          key_expiry_tier_days = excluded.key_expiry_tier_days,
          key_expires_at_utc = excluded.key_expires_at_utc,
          last_token_exchange_at = COALESCE(excluded.last_token_exchange_at, auth_metadata.last_token_exchange_at),
          last_jwt_exp_utc = COALESCE(excluded.last_jwt_exp_utc, auth_metadata.last_jwt_exp_utc),
          status = excluded.status,
          updated_at_utc = excluded.updated_at_utc`
    ).run(
      auth.regionHost,
      auth.keyFingerprintPrefix,
      auth.keyExpiryTierDays ?? 90,
      now,
      auth.keyExpiresAtUtc ?? now,
      auth.lastTokenExchangeAt,
      auth.lastJwtExpUtc,
      mappedStatus,
      now
    );
  }
  startSyncRun(runId, mode) {
    this.db.prepare(
      `INSERT INTO sync_runs (run_id, mode, started_at_utc, status, requests_made, rate_limit_hits, rows_upserted)
         VALUES (?, ?, ?, 'running', 0, 0, 0)`
    ).run(runId, mode, (/* @__PURE__ */ new Date()).toISOString());
  }
  finishSyncRun(params) {
    this.db.prepare(
      `UPDATE sync_runs
         SET finished_at_utc = ?, status = ?, requests_made = ?, rate_limit_hits = ?, rows_upserted = ?, error_summary = ?
         WHERE run_id = ?`
    ).run(
      (/* @__PURE__ */ new Date()).toISOString(),
      params.status,
      params.requestsMade,
      params.rateLimitHits,
      params.rowsUpserted,
      params.errorSummary,
      params.runId
    );
  }
  getSyncRuns(limit = 20) {
    return this.db.prepare(
      `SELECT run_id, mode, started_at_utc, finished_at_utc, status, requests_made, rate_limit_hits, rows_upserted, error_summary
         FROM sync_runs ORDER BY started_at_utc DESC LIMIT ?`
    ).all(Math.max(1, Math.min(100, limit)));
  }
  getWatermarks() {
    return this.db.prepare(
      `SELECT domain, scope, earliest_date, latest_date, last_cursor_utc, overlap_days, updated_at_utc
         FROM sync_watermarks ORDER BY domain, scope`
    ).all();
  }
  upsertWatermark(domain, latestDate, earliestDate, overlapDays = 3) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.db.prepare(
      `INSERT INTO sync_watermarks (domain, scope, earliest_date, latest_date, last_cursor_utc, overlap_days, updated_at_utc)
         VALUES (?, 'all', ?, ?, ?, ?, ?)
         ON CONFLICT(domain, scope) DO UPDATE SET
           earliest_date = CASE
             WHEN sync_watermarks.earliest_date IS NULL THEN excluded.earliest_date
             WHEN excluded.earliest_date IS NOT NULL AND excluded.earliest_date < sync_watermarks.earliest_date THEN excluded.earliest_date
             ELSE sync_watermarks.earliest_date
           END,
           latest_date = CASE
             WHEN sync_watermarks.latest_date IS NULL THEN excluded.latest_date
             WHEN excluded.latest_date > sync_watermarks.latest_date THEN excluded.latest_date
             ELSE sync_watermarks.latest_date
           END,
           last_cursor_utc = excluded.last_cursor_utc,
           updated_at_utc = excluded.updated_at_utc`
    ).run(domain, earliestDate ?? latestDate, latestDate, now, overlapDays, now);
  }
  getLatestWatermarkDate(domain) {
    const row = this.db.prepare(`SELECT latest_date FROM sync_watermarks WHERE domain = ? AND scope = 'all'`).get(domain);
    return row?.latest_date ?? null;
  }
  hasRawPayload(endpointKey, subjectKey, contentSha256) {
    const row = this.db.prepare(
      `SELECT payload_id FROM raw_payloads WHERE endpoint_key = ? AND subject_key = ? AND content_sha256 = ?`
    ).get(endpointKey, subjectKey, contentSha256);
    return row?.payload_id ?? null;
  }
  insertRawPayload(params) {
    const existing = this.hasRawPayload(params.endpointKey, params.subjectKey, params.contentSha256);
    if (existing !== null) {
      return { payloadId: existing, inserted: false };
    }
    const res = this.db.prepare(
      `INSERT INTO raw_payloads (
          endpoint_key, subject_key, http_status, content_sha256,
          byte_length, storage_relpath, fetched_at_utc, run_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      params.endpointKey,
      params.subjectKey,
      params.httpStatus,
      params.contentSha256,
      params.byteLength,
      params.storageRelpath,
      params.fetchedAtUtc,
      params.runId
    );
    return { payloadId: Number(res.lastInsertRowid), inserted: true };
  }
  upsertDailySummary(row) {
    this.db.prepare(
      `INSERT INTO daily_summaries (
          calendar_date, tz_offset_minutes, total_steps, total_distance_m,
          active_kcal, bmr_kcal, resting_hr_bpm, min_hr_bpm, max_hr_bpm,
          avg_stress_level, bb_charged, bb_drained, moderate_int_min,
          vigorous_int_min, wear_coverage_pct, source_origin, payload_id, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(calendar_date) DO UPDATE SET
          tz_offset_minutes = COALESCE(excluded.tz_offset_minutes, daily_summaries.tz_offset_minutes),
          total_steps = COALESCE(excluded.total_steps, daily_summaries.total_steps),
          total_distance_m = COALESCE(excluded.total_distance_m, daily_summaries.total_distance_m),
          active_kcal = COALESCE(excluded.active_kcal, daily_summaries.active_kcal),
          bmr_kcal = COALESCE(excluded.bmr_kcal, daily_summaries.bmr_kcal),
          resting_hr_bpm = COALESCE(excluded.resting_hr_bpm, daily_summaries.resting_hr_bpm),
          min_hr_bpm = COALESCE(excluded.min_hr_bpm, daily_summaries.min_hr_bpm),
          max_hr_bpm = COALESCE(excluded.max_hr_bpm, daily_summaries.max_hr_bpm),
          avg_stress_level = COALESCE(excluded.avg_stress_level, daily_summaries.avg_stress_level),
          bb_charged = COALESCE(excluded.bb_charged, daily_summaries.bb_charged),
          bb_drained = COALESCE(excluded.bb_drained, daily_summaries.bb_drained),
          moderate_int_min = COALESCE(excluded.moderate_int_min, daily_summaries.moderate_int_min),
          vigorous_int_min = COALESCE(excluded.vigorous_int_min, daily_summaries.vigorous_int_min),
          wear_coverage_pct = COALESCE(excluded.wear_coverage_pct, daily_summaries.wear_coverage_pct),
          payload_id = COALESCE(excluded.payload_id, daily_summaries.payload_id),
          updated_at_utc = excluded.updated_at_utc`
    ).run(
      row.calendar_date,
      row.tz_offset_minutes,
      row.total_steps,
      row.total_distance_m,
      row.active_kcal,
      row.bmr_kcal,
      row.resting_hr_bpm,
      row.min_hr_bpm,
      row.max_hr_bpm,
      row.avg_stress_level,
      row.bb_charged,
      row.bb_drained,
      row.moderate_int_min,
      row.vigorous_int_min,
      row.wear_coverage_pct,
      row.source_origin,
      row.payload_id,
      row.updated_at_utc
    );
  }
  upsertSleepSession(row) {
    this.db.prepare(
      `INSERT INTO sleep_sessions (
          calendar_date, sleep_start_utc_ms, sleep_end_utc_ms, tz_offset_minutes,
          duration_sec, deep_sec, light_sec, rem_sec, awake_sec, sleep_score,
          avg_sleep_stress, avg_spo2, avg_respiration, source_origin, payload_id, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(calendar_date) DO UPDATE SET
          sleep_start_utc_ms = excluded.sleep_start_utc_ms,
          sleep_end_utc_ms = excluded.sleep_end_utc_ms,
          tz_offset_minutes = excluded.tz_offset_minutes,
          duration_sec = excluded.duration_sec,
          deep_sec = excluded.deep_sec,
          light_sec = excluded.light_sec,
          rem_sec = excluded.rem_sec,
          awake_sec = excluded.awake_sec,
          sleep_score = excluded.sleep_score,
          avg_sleep_stress = excluded.avg_sleep_stress,
          avg_spo2 = excluded.avg_spo2,
          avg_respiration = excluded.avg_respiration,
          payload_id = excluded.payload_id,
          updated_at_utc = excluded.updated_at_utc`
    ).run(
      row.calendar_date,
      row.sleep_start_utc_ms,
      row.sleep_end_utc_ms,
      row.tz_offset_minutes,
      row.duration_sec,
      row.deep_sec,
      row.light_sec,
      row.rem_sec,
      row.awake_sec,
      row.sleep_score,
      row.avg_sleep_stress,
      row.avg_spo2,
      row.avg_respiration,
      row.source_origin,
      row.payload_id,
      row.updated_at_utc
    );
  }
  upsertHrvDaily(row) {
    this.db.prepare(
      `INSERT INTO hrv_daily (
          calendar_date, last_night_avg_ms, last_night_5m_hi_ms, weekly_avg_ms,
          baseline_low_ms, baseline_bal_low_ms, baseline_bal_hi_ms, garmin_status,
          source_origin, payload_id, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(calendar_date) DO UPDATE SET
          last_night_avg_ms = excluded.last_night_avg_ms,
          last_night_5m_hi_ms = excluded.last_night_5m_hi_ms,
          weekly_avg_ms = excluded.weekly_avg_ms,
          baseline_low_ms = excluded.baseline_low_ms,
          baseline_bal_low_ms = excluded.baseline_bal_low_ms,
          baseline_bal_hi_ms = excluded.baseline_bal_hi_ms,
          garmin_status = excluded.garmin_status,
          payload_id = excluded.payload_id,
          updated_at_utc = excluded.updated_at_utc`
    ).run(
      row.calendar_date,
      row.last_night_avg_ms,
      row.last_night_5m_hi_ms,
      row.weekly_avg_ms,
      row.baseline_low_ms,
      row.baseline_bal_low_ms,
      row.baseline_bal_hi_ms,
      row.garmin_status,
      row.source_origin,
      row.payload_id,
      row.updated_at_utc
    );
  }
  upsertActivity(row) {
    this.db.prepare(
      `INSERT INTO activities (
          activity_id, start_time_utc, start_time_local, tz_offset_minutes,
          sport_type, name, distance_m, duration_sec, moving_duration_sec,
          avg_hr_bpm, max_hr_bpm, avg_speed_mps, elevation_gain_m, calories_kcal,
          aerobic_te, anaerobic_te, avg_cadence_spm, avg_power_w, device_serial,
          workout_id, has_fit_archive, source_origin, payload_id, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(activity_id) DO UPDATE SET
          name = COALESCE(excluded.name, activities.name),
          distance_m = COALESCE(excluded.distance_m, activities.distance_m),
          duration_sec = COALESCE(excluded.duration_sec, activities.duration_sec),
          avg_hr_bpm = COALESCE(excluded.avg_hr_bpm, activities.avg_hr_bpm),
          max_hr_bpm = COALESCE(excluded.max_hr_bpm, activities.max_hr_bpm),
          avg_speed_mps = COALESCE(excluded.avg_speed_mps, activities.avg_speed_mps),
          elevation_gain_m = COALESCE(excluded.elevation_gain_m, activities.elevation_gain_m),
          calories_kcal = COALESCE(excluded.calories_kcal, activities.calories_kcal),
          aerobic_te = COALESCE(excluded.aerobic_te, activities.aerobic_te),
          anaerobic_te = COALESCE(excluded.anaerobic_te, activities.anaerobic_te),
          has_fit_archive = MAX(activities.has_fit_archive, excluded.has_fit_archive),
          payload_id = COALESCE(excluded.payload_id, activities.payload_id),
          updated_at_utc = excluded.updated_at_utc`
    ).run(
      row.activity_id,
      row.start_time_utc,
      row.start_time_local,
      row.tz_offset_minutes,
      row.sport_type,
      row.name,
      row.distance_m,
      row.duration_sec,
      row.moving_duration_sec,
      row.avg_hr_bpm,
      row.max_hr_bpm,
      row.avg_speed_mps,
      row.elevation_gain_m,
      row.calories_kcal,
      row.aerobic_te,
      row.anaerobic_te,
      row.avg_cadence_spm,
      row.avg_power_w,
      row.device_serial,
      row.workout_id,
      row.has_fit_archive,
      row.source_origin,
      row.payload_id,
      row.updated_at_utc
    );
  }
  upsertWeightLog(row) {
    this.db.prepare(
      `INSERT INTO weight_logs (
          ts_utc_ms, calendar_date, weight_grams, bmi, body_fat_pct,
          body_water_pct, muscle_mass_grams, bone_mass_grams, source_type,
          source_origin, payload_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(ts_utc_ms) DO UPDATE SET
          weight_grams = excluded.weight_grams,
          bmi = COALESCE(excluded.bmi, weight_logs.bmi),
          body_fat_pct = COALESCE(excluded.body_fat_pct, weight_logs.body_fat_pct),
          payload_id = COALESCE(excluded.payload_id, weight_logs.payload_id)`
    ).run(
      row.ts_utc_ms,
      row.calendar_date,
      row.weight_grams,
      row.bmi,
      row.body_fat_pct,
      row.body_water_pct,
      row.muscle_mass_grams,
      row.bone_mass_grams,
      row.source_type,
      row.source_origin,
      row.payload_id
    );
  }
  recordFitArtifact(params) {
    this.db.prepare(
      `INSERT OR IGNORE INTO fit_artifacts (
          activity_id, zip_sha256, storage_relpath, byte_length, parse_status, downloaded_at
        ) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(params.activityId, params.zipSha256, params.storageRelpath, params.byteLength, params.parseStatus, params.downloadedAt);
  }
  replaceDerivedMetrics(rows) {
    this.db.exec("BEGIN TRANSACTION;");
    try {
      this.db.exec("DELETE FROM derived_metrics;");
      const stmt = this.db.prepare(
        `INSERT INTO derived_metrics (
          metric_key, entity_date, algorithm_version, value_num,
          confidence_label, inputs_json, computed_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of rows) {
        stmt.run(
          r.metric_key,
          r.entity_date,
          r.algorithm_version,
          r.value_num,
          r.confidence_label,
          r.inputs_json,
          r.computed_at_utc
        );
      }
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  getReadinessOverview(days = 28) {
    return this.db.prepare(
      `SELECT v.*, d.source_origin
         FROM v_daily_readiness_overview v
         LEFT JOIN daily_summaries d ON d.calendar_date = v.calendar_date
         ORDER BY v.calendar_date DESC LIMIT ?`
    ).all(Math.max(1, Math.min(365, days)));
  }
  getRecentActivities(limit = 20) {
    return this.db.prepare(
      `SELECT activity_id, start_time_local, sport_type, name, distance_m, duration_sec, avg_hr_bpm, max_hr_bpm, elevation_gain_m, calories_kcal, aerobic_te, anaerobic_te, has_fit_archive, source_origin
         FROM activities ORDER BY start_time_utc DESC LIMIT ?`
    ).all(Math.max(1, Math.min(300, limit)));
  }
  getPmcSeries(days = 90) {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db.prepare(
      `SELECT entity_date, metric_key, value_num, confidence_label, inputs_json
         FROM derived_metrics
         WHERE metric_key IN ('pmc_ctl', 'pmc_atl', 'pmc_tsb')
           AND algorithm_version = 'pmc-v1.0'
         ORDER BY entity_date ASC`
    ).all();
    const byDate = /* @__PURE__ */ new Map();
    for (const r of rows) {
      let entry = byDate.get(r.entity_date);
      if (!entry) {
        entry = {
          date: r.entity_date,
          ctl: 0,
          atl: 0,
          tsb: 0,
          load: 0,
          confidence: r.confidence_label ?? "warm_up",
          dayIndex: 0
        };
        byDate.set(r.entity_date, entry);
      }
      if (r.metric_key === "pmc_ctl") {
        entry.ctl = r.value_num ?? 0;
        entry.confidence = r.confidence_label ?? entry.confidence;
        if (r.inputs_json) {
          try {
            const parsed = JSON.parse(r.inputs_json);
            if (typeof parsed.load === "number" && Number.isFinite(parsed.load)) {
              entry.load = Math.round(parsed.load * 10) / 10;
            }
            if (typeof parsed.dayIndex === "number" && Number.isFinite(parsed.dayIndex)) {
              entry.dayIndex = parsed.dayIndex;
            }
          } catch {
          }
        }
      } else if (r.metric_key === "pmc_atl") {
        entry.atl = r.value_num ?? 0;
      } else if (r.metric_key === "pmc_tsb") {
        entry.tsb = r.value_num ?? 0;
      }
    }
    const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    return sorted.slice(-clampedDays);
  }
  upsertActivityLap(lap) {
    this.db.prepare(
      `INSERT INTO activity_laps (
          activity_id, lap_index, source_layer, start_time_utc,
          distance_m, duration_sec, avg_speed_mps, avg_hr_bpm, max_hr_bpm,
          avg_cadence_spm, avg_power_w, elevation_gain_m, lap_trigger, intensity_type
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(activity_id, lap_index, source_layer) DO UPDATE SET
          start_time_utc = excluded.start_time_utc,
          distance_m = excluded.distance_m,
          duration_sec = excluded.duration_sec,
          avg_speed_mps = excluded.avg_speed_mps,
          avg_hr_bpm = excluded.avg_hr_bpm,
          max_hr_bpm = excluded.max_hr_bpm,
          avg_cadence_spm = excluded.avg_cadence_spm,
          avg_power_w = excluded.avg_power_w,
          elevation_gain_m = excluded.elevation_gain_m,
          lap_trigger = excluded.lap_trigger,
          intensity_type = excluded.intensity_type`
    ).run(
      lap.activity_id,
      lap.lap_index,
      lap.source_layer,
      lap.start_time_utc,
      lap.distance_m,
      lap.duration_sec,
      lap.avg_speed_mps,
      lap.avg_hr_bpm,
      lap.max_hr_bpm,
      lap.avg_cadence_spm,
      lap.avg_power_w,
      lap.elevation_gain_m,
      lap.lap_trigger,
      lap.intensity_type
    );
  }
  getHrvSeries(days = 180) {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db.prepare(
      `SELECT
           h.calendar_date AS date,
           h.last_night_avg_ms AS nightlyMs,
           h.last_night_5m_hi_ms AS high5mMs,
           (SELECT value_num FROM derived_metrics m
              WHERE m.entity_date = h.calendar_date AND m.metric_key = 'hrv_7d_avg'
              ORDER BY m.algorithm_version DESC LIMIT 1) AS avg7dMs,
           h.baseline_low_ms AS baselineLowMs,
           h.baseline_bal_low_ms AS baselineBalLowMs,
           h.baseline_bal_hi_ms AS baselineBalHiMs,
           (SELECT value_num FROM derived_metrics m
              WHERE m.entity_date = h.calendar_date AND m.metric_key = 'hrv_zscore'
              ORDER BY m.algorithm_version DESC LIMIT 1) AS zScore,
           (SELECT inputs_json FROM derived_metrics m
              WHERE m.entity_date = h.calendar_date AND m.metric_key = 'hrv_zscore'
              ORDER BY m.algorithm_version DESC LIMIT 1) AS zInputsJson,
           h.garmin_status AS garminStatus,
           COALESCE(
             (SELECT confidence_label FROM derived_metrics m
                WHERE m.entity_date = h.calendar_date AND m.metric_key = 'hrv_zscore'
                ORDER BY m.algorithm_version DESC LIMIT 1),
             'warm_up'
           ) AS confidence,
           h.source_origin AS sourceOrigin
         FROM hrv_daily h
         ORDER BY h.calendar_date ASC`
    ).all();
    return rows.slice(-clampedDays).map((r) => {
      let mean28Ms = null;
      let sd28Ms = null;
      let n28 = null;
      if (r.zInputsJson) {
        try {
          const parsed = JSON.parse(r.zInputsJson);
          if (typeof parsed.mean28 === "number" && Number.isFinite(parsed.mean28)) {
            mean28Ms = parsed.mean28;
          }
          if (typeof parsed.sd28 === "number" && Number.isFinite(parsed.sd28)) {
            sd28Ms = parsed.sd28;
          }
          if (typeof parsed.n28 === "number" && Number.isFinite(parsed.n28)) {
            n28 = parsed.n28;
          }
        } catch {
        }
      }
      return {
        date: r.date,
        nightlyMs: r.nightlyMs,
        high5mMs: r.high5mMs,
        avg7dMs: r.avg7dMs,
        baselineLowMs: r.baselineLowMs,
        baselineBalLowMs: r.baselineBalLowMs,
        baselineBalHiMs: r.baselineBalHiMs,
        mean28Ms,
        sd28Ms,
        n28,
        zScore: r.zScore,
        garminStatus: r.garminStatus,
        confidence: r.confidence,
        sourceOrigin: r.sourceOrigin
      };
    });
  }
  getSleepSeries(days = 180) {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db.prepare(
      `SELECT
           s.calendar_date AS date,
           s.duration_sec AS durationSec,
           s.deep_sec AS deepSec,
           s.light_sec AS lightSec,
           s.rem_sec AS remSec,
           s.awake_sec AS awakeSec,
           s.sleep_score AS sleepScore,
           s.avg_spo2 AS avgSpo2,
           (SELECT value_num FROM derived_metrics m
              WHERE m.entity_date = s.calendar_date AND m.metric_key = 'sleep_debt_7d'
              ORDER BY m.algorithm_version DESC LIMIT 1) AS debt7dMin,
           COALESCE(
             (SELECT confidence_label FROM derived_metrics m
                WHERE m.entity_date = s.calendar_date AND m.metric_key = 'sleep_debt_7d'
                ORDER BY m.algorithm_version DESC LIMIT 1),
             'low_coverage'
           ) AS confidence,
           s.source_origin AS sourceOrigin
         FROM sleep_sessions s
         ORDER BY s.calendar_date ASC`
    ).all();
    const mapped = rows.map((r) => ({
      date: r.date,
      durationHrs: r.durationSec !== null ? Number((r.durationSec / 3600).toFixed(2)) : null,
      deepHrs: Number(((r.deepSec ?? 0) / 3600).toFixed(2)),
      lightHrs: Number(((r.lightSec ?? 0) / 3600).toFixed(2)),
      remHrs: Number(((r.remSec ?? 0) / 3600).toFixed(2)),
      awakeHrs: Number(((r.awakeSec ?? 0) / 3600).toFixed(2)),
      sleepScore: r.sleepScore,
      avgSpo2: r.avgSpo2,
      debt7dHrs: r.debt7dMin !== null ? Number((r.debt7dMin / 60).toFixed(2)) : null,
      confidence: r.confidence,
      sourceOrigin: r.sourceOrigin
    }));
    return mapped.slice(-clampedDays);
  }
  getWeightSeries(days = 180) {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db.prepare(
      `SELECT
           w.calendar_date AS date,
           w.weight_grams AS weightGrams,
           (SELECT value_num FROM derived_metrics m
              WHERE m.entity_date = w.calendar_date AND m.metric_key = 'weight_ewma_kg'
              ORDER BY m.algorithm_version DESC LIMIT 1) AS ewmaKg,
           w.bmi AS bmi,
           w.body_fat_pct AS bodyFatPct,
           COALESCE(
             (SELECT confidence_label FROM derived_metrics m
                WHERE m.entity_date = w.calendar_date AND m.metric_key = 'weight_ewma_kg'
                ORDER BY m.algorithm_version DESC LIMIT 1),
             'warm_up'
           ) AS confidence,
           w.source_origin AS sourceOrigin
         FROM weight_logs w
         ORDER BY w.ts_utc_ms ASC`
    ).all();
    return rows.map((r) => ({
      date: r.date,
      weightKg: Number((r.weightGrams / 1e3).toFixed(2)),
      ewmaKg: r.ewmaKg,
      bmi: r.bmi,
      bodyFatPct: r.bodyFatPct,
      confidence: r.confidence,
      sourceOrigin: r.sourceOrigin
    })).slice(-clampedDays);
  }
  getActivityDetail(activityId) {
    const activity = this.db.prepare(`SELECT * FROM activities WHERE activity_id = ?`).get(activityId) ?? null;
    if (!activity) return { activity: null, laps: [] };
    const laps = this.db.prepare(
      `SELECT lap_index, source_layer, distance_m, duration_sec, avg_speed_mps,
                avg_hr_bpm, max_hr_bpm, avg_cadence_spm, avg_power_w, elevation_gain_m, intensity_type
         FROM activity_laps
         WHERE activity_id = ?
         ORDER BY lap_index ASC`
    ).all(activityId);
    return { activity, laps };
  }
  getStrainRecoverySeries(days = 180) {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db.prepare(
      `SELECT entity_date, metric_key, value_num, confidence_label, inputs_json
         FROM derived_metrics
         WHERE metric_key IN ('strain_score', 'recovery_score', 'strain_recovery_balance')
           AND algorithm_version = 'strain-recovery-v1.0'
         ORDER BY entity_date ASC`
    ).all();
    const num = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
    const byDate = /* @__PURE__ */ new Map();
    for (const r of rows) {
      let entry = byDate.get(r.entity_date);
      if (!entry) {
        entry = {
          date: r.entity_date,
          strainScore: null,
          recoveryScore: null,
          balance: null,
          confidence: r.confidence_label ?? "warm_up",
          stateLabel: "insufficient_data",
          activityTss: 0,
          stressLoadBump: 0,
          effectiveLoad: 0,
          workoutLoadSharePct: 0,
          passiveStressSharePct: 0,
          stressLevel: null,
          hrvMs: null,
          hrvZ: null,
          hrvSource: null,
          hrvComponent: null,
          hrvWeightPct: 0,
          sleepHrs: null,
          sleepScoreRaw: null,
          sleepDeficitMin: null,
          sleepDebt7dHrs: null,
          sleepComponent: null,
          sleepWeightPct: 0,
          stressComponent: null,
          stressWeightPct: 0
        };
        if (r.inputs_json) {
          try {
            const p = JSON.parse(r.inputs_json);
            const tss = num(p.activityTss) ?? 0;
            const stress = num(p.stressLevel);
            const fallbackBump = stress !== null ? Number((Math.max(0, stress - 20) * 0.35).toFixed(1)) : 0;
            const bump = num(p.stressLoadBump) ?? fallbackBump;
            const eff = num(p.effectiveLoad) ?? Number((tss + bump).toFixed(1));
            entry.activityTss = tss;
            entry.stressLoadBump = bump;
            entry.effectiveLoad = eff;
            entry.workoutLoadSharePct = num(p.workoutLoadSharePct) ?? (eff > 0 ? Number((tss / eff * 100).toFixed(1)) : 0);
            entry.passiveStressSharePct = num(p.passiveStressSharePct) ?? (eff > 0 ? Number((bump / eff * 100).toFixed(1)) : 0);
            entry.stressLevel = stress;
            entry.hrvMs = num(p.hrvMs);
            entry.hrvZ = num(p.hrvZ);
            entry.hrvSource = typeof p.hrvSource === "string" ? p.hrvSource : null;
            entry.hrvComponent = num(p.hrvComponent);
            entry.sleepHrs = num(p.sleepHrs);
            entry.sleepScoreRaw = num(p.sleepScoreRaw);
            entry.sleepDeficitMin = num(p.sleepDeficitMin) ?? (entry.sleepHrs !== null ? Math.round(Math.max(0, (7.5 - entry.sleepHrs) * 60)) : null);
            entry.sleepDebt7dHrs = num(p.sleepDebt7dHrs);
            entry.sleepComponent = num(p.sleepComponent);
            entry.stressComponent = num(p.stressComponent);
            entry.stateLabel = typeof p.stateLabel === "string" ? p.stateLabel : "insufficient_data";
            const rawW = (entry.hrvComponent !== null ? 0.55 : 0) + (entry.sleepComponent !== null ? 0.3 : 0) + (entry.stressComponent !== null ? 0.15 : 0);
            entry.hrvWeightPct = num(p.hrvWeightPct) ?? (rawW > 0 && entry.hrvComponent !== null ? Number((0.55 / rawW * 100).toFixed(1)) : 0);
            entry.sleepWeightPct = num(p.sleepWeightPct) ?? (rawW > 0 && entry.sleepComponent !== null ? Number((0.3 / rawW * 100).toFixed(1)) : 0);
            entry.stressWeightPct = num(p.stressWeightPct) ?? (rawW > 0 && entry.stressComponent !== null ? Number((0.15 / rawW * 100).toFixed(1)) : 0);
          } catch {
          }
        }
        byDate.set(r.entity_date, entry);
      }
      if (r.metric_key === "strain_score") entry.strainScore = r.value_num;
      else if (r.metric_key === "recovery_score") entry.recoveryScore = r.value_num;
      else if (r.metric_key === "strain_recovery_balance") entry.balance = r.value_num;
      entry.confidence = r.confidence_label ?? entry.confidence;
    }
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-clampedDays);
  }
  getTrainingReadinessSeries(days = 180) {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db.prepare(
      `SELECT entity_date, value_num, confidence_label, inputs_json
         FROM derived_metrics
         WHERE metric_key = 'training_readiness_score'
           AND algorithm_version = 'training-readiness-v1.0'
         ORDER BY entity_date ASC`
    ).all();
    const out = rows.filter((r) => r.value_num !== null && Number.isFinite(r.value_num)).map((r) => {
      let parsed = {};
      if (r.inputs_json) {
        try {
          parsed = JSON.parse(r.inputs_json);
        } catch {
          parsed = {};
        }
      }
      const numOrNull = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
      return {
        date: r.entity_date,
        score: r.value_num,
        tier: typeof parsed.tier === "string" ? parsed.tier : "moderate",
        limiter: typeof parsed.limiter === "string" ? parsed.limiter : null,
        confidence: r.confidence_label ?? "warm_up",
        factorsPresent: typeof parsed.factorsPresent === "number" ? parsed.factorsPresent : 0,
        sleepFactor: numOrNull(parsed.sleepFactor),
        recoveryFactor: numOrNull(parsed.recoveryFactor),
        loadFactor: numOrNull(parsed.loadFactor),
        stressFactor: numOrNull(parsed.stressFactor),
        sleepHrs: numOrNull(parsed.sleepHrs),
        sleepScoreRaw: numOrNull(parsed.sleepScoreRaw),
        sleepDebt7dHrs: numOrNull(parsed.sleepDebt7dHrs),
        hrvMs: numOrNull(parsed.hrvMs),
        hrvZ: numOrNull(parsed.hrvZ),
        hrvSource: typeof parsed.hrvSource === "string" ? parsed.hrvSource : null,
        pmcCtl: numOrNull(parsed.pmcCtl),
        pmcAtl: numOrNull(parsed.pmcAtl),
        pmcTsb: numOrNull(parsed.pmcTsb),
        acwr: numOrNull(parsed.acwr),
        stressToday: numOrNull(parsed.stressToday),
        stress3dAvg: numOrNull(parsed.stress3dAvg)
      };
    });
    return out.slice(-clampedDays);
  }
  getRestingHrSeries(days = 180) {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db.prepare(
      `SELECT calendar_date AS date, resting_hr_bpm AS restingHrBpm, source_origin AS sourceOrigin
         FROM daily_summaries
         WHERE resting_hr_bpm IS NOT NULL AND resting_hr_bpm > 0
         ORDER BY calendar_date ASC`
    ).all();
    const out = rows.map((row, idx) => {
      const priorWindow = rows.slice(Math.max(0, idx - 28), idx).map((r) => r.restingHrBpm);
      const baseline = priorWindow.length >= 7 ? Number((priorWindow.reduce((sum, v) => sum + v, 0) / priorWindow.length).toFixed(1)) : null;
      const delta = baseline !== null ? Number((row.restingHrBpm - baseline).toFixed(1)) : null;
      return {
        date: row.date,
        restingHrBpm: row.restingHrBpm,
        baseline28dBpm: baseline,
        deltaBpm: delta,
        sourceOrigin: row.sourceOrigin
      };
    });
    return out.slice(-clampedDays);
  }
  getJournalEntries(days = 180) {
    const clamped = Math.max(1, Math.min(730, Math.floor(days)));
    const rows = this.db.prepare(
      `SELECT calendar_date, tags_json, note, mood_score, soreness_score, updated_at_utc
         FROM journal_entries
         ORDER BY calendar_date DESC
         LIMIT ?`
    ).all(clamped);
    return rows.map((r) => {
      let tags = [];
      try {
        const parsed = JSON.parse(r.tags_json);
        if (Array.isArray(parsed)) {
          tags = parsed.filter((t) => typeof t === "string");
        }
      } catch {
        tags = [];
      }
      return {
        calendar_date: r.calendar_date,
        tags,
        note: r.note,
        mood_score: r.mood_score,
        soreness_score: r.soreness_score,
        updated_at_utc: r.updated_at_utc
      };
    }).reverse();
  }
  upsertJournalEntry(input) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const cleanTags = Array.from(new Set(input.tags.map((t) => t.trim()).filter(Boolean))).slice(0, 12);
    const cleanNote = input.note.slice(0, 2e3);
    this.db.prepare(
      `INSERT INTO journal_entries (calendar_date, tags_json, note, mood_score, soreness_score, updated_at_utc)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(calendar_date) DO UPDATE SET
           tags_json = excluded.tags_json,
           note = excluded.note,
           mood_score = excluded.mood_score,
           soreness_score = excluded.soreness_score,
           updated_at_utc = excluded.updated_at_utc`
    ).run(
      input.calendar_date,
      JSON.stringify(cleanTags),
      cleanNote,
      input.mood_score,
      input.soreness_score,
      now
    );
    return {
      calendar_date: input.calendar_date,
      tags: cleanTags,
      note: cleanNote,
      mood_score: input.mood_score,
      soreness_score: input.soreness_score,
      updated_at_utc: now
    };
  }
  deleteJournalEntry(date) {
    const res = this.db.prepare(`DELETE FROM journal_entries WHERE calendar_date = ?`).run(date);
    return { deleted: Number(res.changes ?? 0) > 0 };
  }
  getAthleteTargets() {
    const row = this.db.prepare(
      `SELECT sleep_goal_hrs, weekly_hours_target, weekly_distance_km_target, weight_goal_kg, resting_hr_baseline_bpm, max_hr_bpm, updated_at_utc
         FROM athlete_targets
         WHERE id = 1`
    ).get();
    if (row) return row;
    return {
      sleep_goal_hrs: 7.5,
      weekly_hours_target: 7,
      weekly_distance_km_target: 45,
      weight_goal_kg: 70.5,
      resting_hr_baseline_bpm: null,
      max_hr_bpm: 188,
      updated_at_utc: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  upsertAthleteTargets(input) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    this.db.prepare(
      `INSERT INTO athlete_targets (
          id, sleep_goal_hrs, weekly_hours_target, weekly_distance_km_target,
          weight_goal_kg, resting_hr_baseline_bpm, max_hr_bpm, updated_at_utc
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          sleep_goal_hrs = excluded.sleep_goal_hrs,
          weekly_hours_target = excluded.weekly_hours_target,
          weekly_distance_km_target = excluded.weekly_distance_km_target,
          weight_goal_kg = excluded.weight_goal_kg,
          resting_hr_baseline_bpm = excluded.resting_hr_baseline_bpm,
          max_hr_bpm = excluded.max_hr_bpm,
          updated_at_utc = excluded.updated_at_utc`
    ).run(
      input.sleep_goal_hrs,
      input.weekly_hours_target,
      input.weekly_distance_km_target,
      input.weight_goal_kg,
      input.resting_hr_baseline_bpm,
      input.max_hr_bpm,
      now
    );
    return { ...input, updated_at_utc: now };
  }
  listQuarantineImports() {
    const rows = this.db.prepare(
      `SELECT id, filename, file_kind, content_sha256, byte_length, storage_relpath,
                magic_valid, summary_json, status, notes, created_at_utc, updated_at_utc
         FROM quarantine_imports
         ORDER BY created_at_utc DESC, id DESC
         LIMIT 200`
    ).all();
    return rows.map((r) => {
      let summary = {};
      try {
        const parsed = JSON.parse(r.summary_json);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          summary = parsed;
        }
      } catch {
        summary = {};
      }
      return {
        id: r.id,
        filename: r.filename,
        file_kind: r.file_kind,
        content_sha256: r.content_sha256,
        byte_length: r.byte_length,
        storage_relpath: r.storage_relpath,
        magic_valid: r.magic_valid === 1,
        summary,
        status: r.status,
        notes: r.notes,
        created_at_utc: r.created_at_utc,
        updated_at_utc: r.updated_at_utc
      };
    });
  }
  getQuarantineImportById(id) {
    const row = this.db.prepare(
      `SELECT id, filename, file_kind, content_sha256, byte_length, storage_relpath,
                magic_valid, summary_json, status, notes, created_at_utc, updated_at_utc
         FROM quarantine_imports
         WHERE id = ?`
    ).get(id);
    if (!row) return null;
    let summary = {};
    try {
      const parsed = JSON.parse(row.summary_json);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        summary = parsed;
      }
    } catch {
      summary = {};
    }
    return {
      id: row.id,
      filename: row.filename,
      file_kind: row.file_kind,
      content_sha256: row.content_sha256,
      byte_length: row.byte_length,
      storage_relpath: row.storage_relpath,
      magic_valid: row.magic_valid === 1,
      summary,
      status: row.status,
      notes: row.notes,
      created_at_utc: row.created_at_utc,
      updated_at_utc: row.updated_at_utc
    };
  }
  getQuarantineImportBySha256(sha256) {
    const row = this.db.prepare(`SELECT id, filename, status FROM quarantine_imports WHERE content_sha256 = ?`).get(sha256);
    return row ?? null;
  }
  insertQuarantineImport(input) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const res = this.db.prepare(
      `INSERT INTO quarantine_imports (
          filename, file_kind, content_sha256, byte_length, storage_relpath,
          magic_valid, summary_json, status, notes, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'staged', ?, ?, ?)`
    ).run(
      input.filename.slice(0, 120),
      input.file_kind,
      input.content_sha256,
      input.byte_length,
      input.storage_relpath,
      input.magic_valid ? 1 : 0,
      JSON.stringify(input.summary ?? {}),
      (input.notes ?? "").slice(0, 500),
      now,
      now
    );
    const id = Number(res.lastInsertRowid);
    return this.getQuarantineImportById(id);
  }
  updateQuarantineImportStatus(id, status, notes) {
    const existing = this.getQuarantineImportById(id);
    if (!existing) return null;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const nextNotes = notes !== void 0 ? notes.trim().slice(0, 500) : existing.notes;
    this.db.prepare(
      `UPDATE quarantine_imports
         SET status = ?, notes = ?, updated_at_utc = ?
         WHERE id = ?`
    ).run(status, nextNotes, now, id);
    return this.getQuarantineImportById(id);
  }
  deleteQuarantineImport(id) {
    const existing = this.getQuarantineImportById(id);
    if (!existing) return { deleted: false, storage_relpath: null };
    const res = this.db.prepare(`DELETE FROM quarantine_imports WHERE id = ?`).run(id);
    return {
      deleted: Number(res.changes ?? 0) > 0,
      storage_relpath: existing.storage_relpath
    };
  }
  getExportDataset(dataset) {
    switch (dataset) {
      case "readiness":
        return this.getReadinessOverview(365);
      case "training_readiness":
        return this.getTrainingReadinessSeries(365);
      case "hrv":
        return this.getHrvSeries(365);
      case "sleep":
        return this.getSleepSeries(365);
      case "weight":
        return this.getWeightSeries(365);
      case "pmc":
        return this.getPmcSeries(365);
      case "strain_recovery":
        return this.getStrainRecoverySeries(365);
      case "journal":
        return this.getJournalEntries(365);
      case "activities":
        return this.db.prepare(`SELECT * FROM activities ORDER BY start_time_utc DESC LIMIT 500`).all();
      default:
        throw new Error(`Unsupported export dataset: ${dataset}`);
    }
  }
  clearMockData() {
    let deleted = 0;
    this.db.exec("BEGIN TRANSACTION;");
    try {
      const tables = ["daily_summaries", "sleep_sessions", "hrv_daily", "activities", "weight_logs", "nutrition_logs"];
      for (const tbl of tables) {
        const res = this.db.prepare(`DELETE FROM ${tbl} WHERE source_origin = 'garmin_mock'`).run();
        deleted += Number(res.changes ?? 0);
      }
      this.db.prepare(
        `DELETE FROM raw_payloads
           WHERE (storage_relpath LIKE 'mock://%' OR storage_relpath LIKE 'raw/json/%' OR storage_relpath LIKE 'tombstone://%')
             AND payload_id NOT IN (
               SELECT payload_id FROM daily_summaries WHERE payload_id IS NOT NULL
               UNION SELECT payload_id FROM sleep_sessions WHERE payload_id IS NOT NULL
               UNION SELECT payload_id FROM hrv_daily WHERE payload_id IS NOT NULL
               UNION SELECT payload_id FROM activities WHERE payload_id IS NOT NULL
               UNION SELECT payload_id FROM weight_logs WHERE payload_id IS NOT NULL
               UNION SELECT payload_id FROM nutrition_logs WHERE payload_id IS NOT NULL
             )`
      ).run();
      this.db.exec("COMMIT;");
      return { deletedRows: deleted };
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }
  createAtomicBackup(backupsDir) {
    if (this.isMemory) {
      throw new Error("Cannot create disk backup for in-memory database.");
    }
    const resolvedDir = path.resolve(backupsDir);
    fs.mkdirSync(resolvedDir, { recursive: true });
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
    const filename = `gateway_${stamp}.sqlite`;
    const targetPath = path.resolve(resolvedDir, filename);
    if (!targetPath.startsWith(resolvedDir + path.sep)) {
      throw new Error("Backup target escaped backups directory.");
    }
    this.db.prepare("VACUUM INTO ?").run(targetPath);
    const stat = fs.statSync(targetPath);
    return { filename, bytes: stat.size, createdAtUtc: (/* @__PURE__ */ new Date()).toISOString() };
  }
  close() {
    this.db.close();
  }
};

// server/syncEngine.ts
import crypto2 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
import zlib from "node:zlib";
function ensureSafeChildPath(baseDir, relPath) {
  const resolvedBase = path2.resolve(baseDir);
  const resolvedTarget = path2.resolve(resolvedBase, relPath);
  if (!resolvedTarget.startsWith(resolvedBase + path2.sep)) {
    throw new Error("Resolved archive path escaped data directory.");
  }
  fs2.mkdirSync(path2.dirname(resolvedTarget), { recursive: true });
  return resolvedTarget;
}
function writeAtomic(targetPath, bytes) {
  const tmpPath = `${targetPath}.${crypto2.randomUUID()}.tmp`;
  fs2.writeFileSync(tmpPath, bytes);
  fs2.renameSync(tmpPath, targetPath);
}
function asNumber(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function asString(v) {
  return typeof v === "string" && v.trim().length > 0 ? v : null;
}
var SyncEngine = class {
  constructor(store2, dataDir) {
    this.store = store2;
    this.dataDir = path2.resolve(dataDir);
  }
  archiveJson(endpointKey, subjectKey, rawText, sha256, writeToDisk) {
    const safeEndpoint = endpointKey.replace(/[^a-z0-9_]/gi, "_");
    const safeSubject = subjectKey.replace(/[^a-z0-9_\-.]/gi, "_");
    const year = subjectKey.slice(0, 4).match(/^\d{4}$/) ? subjectKey.slice(0, 4) : (/* @__PURE__ */ new Date()).getUTCFullYear().toString();
    const relPath = path2.join("raw", "json", safeEndpoint, year, `${safeSubject}_${sha256.slice(0, 8)}.json.gz`);
    if (writeToDisk && rawText.length > 0) {
      const target = ensureSafeChildPath(this.dataDir, relPath);
      if (!fs2.existsSync(target)) {
        const compressed = zlib.gzipSync(Buffer.from(rawText, "utf8"));
        writeAtomic(target, compressed);
      }
    }
    return relPath.replace(/\\/g, "/");
  }
  recomputeAllDerived() {
    const runId = crypto2.randomUUID();
    this.store.startSyncRun(runId, "recompute");
    try {
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const hrvRows = this.store.db.prepare(
        `SELECT calendar_date, last_night_avg_ms, baseline_bal_low_ms, baseline_bal_hi_ms
           FROM hrv_daily ORDER BY calendar_date ASC`
      ).all();
      const sleepRows = this.store.db.prepare(`SELECT calendar_date, duration_sec, sleep_score FROM sleep_sessions ORDER BY calendar_date ASC`).all();
      const stressRows = this.store.db.prepare(`SELECT calendar_date, avg_stress_level FROM daily_summaries ORDER BY calendar_date ASC`).all();
      const weightRows = this.store.db.prepare(`SELECT calendar_date, weight_grams FROM weight_logs ORDER BY calendar_date ASC`).all();
      const rawActLoads = this.store.db.prepare(
        `SELECT substr(start_time_local, 1, 10) AS calendar_date,
                  SUM(COALESCE(duration_sec, 0) / 3600.0 * COALESCE(aerobic_te, 2.5) * 18.0) AS tss
           FROM activities
           GROUP BY substr(start_time_local, 1, 10)
           ORDER BY calendar_date ASC`
      ).all();
      const actLoads = [];
      if (rawActLoads.length > 0) {
        const loadByDate = new Map(rawActLoads.map((r) => [r.calendar_date, r.tss]));
        let cursor = rawActLoads[0].calendar_date;
        const latestAct = rawActLoads[rawActLoads.length - 1].calendar_date;
        const endDate = latestAct > todayUtcIso() ? latestAct : todayUtcIso();
        let guard = 0;
        while (cursor <= endDate && guard < 1095) {
          actLoads.push({ calendar_date: cursor, tss: loadByDate.get(cursor) ?? 0 });
          cursor = addDaysIso(cursor, 1);
          guard += 1;
        }
      }
      const targets = this.store.getAthleteTargets();
      const hrvDerived = computeHrvBaselineMetrics(hrvRows, nowIso);
      const sleepDerived = computeSleepDebtMetrics(sleepRows, nowIso, targets.sleep_goal_hrs);
      const pmcDerived = computePmcMetrics(actLoads, nowIso);
      const weightDerived = computeWeightEwmaMetrics(weightRows, nowIso);
      const hrvZScores = /* @__PURE__ */ new Map();
      for (const row of hrvDerived) {
        if (row.metric_key === "hrv_zscore") {
          hrvZScores.set(row.entity_date, {
            zScore: row.value_num,
            confidence: row.confidence_label ?? "warm_up"
          });
        }
      }
      const sleepDebtRows = [];
      for (const row of sleepDerived) {
        if (row.metric_key === "sleep_debt_7d" && row.value_num !== null) {
          sleepDebtRows.push({ entity_date: row.entity_date, debtMin: row.value_num });
        }
      }
      const pmcByDate = /* @__PURE__ */ new Map();
      for (const row of pmcDerived) {
        let entry = pmcByDate.get(row.entity_date);
        if (!entry) {
          entry = { ctl: 0, atl: 0, tsb: 0, dayIndex: 0, confidence: row.confidence_label ?? "warm_up" };
          pmcByDate.set(row.entity_date, entry);
        }
        if (row.metric_key === "pmc_ctl") {
          entry.ctl = row.value_num ?? 0;
          entry.confidence = row.confidence_label ?? entry.confidence;
          if (row.inputs_json) {
            try {
              const p = JSON.parse(row.inputs_json);
              if (typeof p.dayIndex === "number") entry.dayIndex = p.dayIndex;
            } catch {
            }
          }
        } else if (row.metric_key === "pmc_atl") {
          entry.atl = row.value_num ?? 0;
        } else if (row.metric_key === "pmc_tsb") {
          entry.tsb = row.value_num ?? 0;
        }
      }
      const derived = [
        ...hrvDerived,
        ...sleepDerived,
        ...pmcDerived,
        ...weightDerived,
        ...computeStrainRecoveryMetrics(
          {
            dailyLoads: actLoads,
            dailyStress: stressRows,
            hrvRows,
            hrvZScores,
            sleepRows,
            sleepDebtRows
          },
          nowIso
        ),
        ...computeTrainingReadinessMetrics(
          {
            sleepRows,
            sleepDebtRows,
            hrvRows,
            hrvZScores,
            pmcByDate,
            dailyStress: stressRows
          },
          nowIso
        )
      ];
      this.store.replaceDerivedMetrics(derived);
      this.store.finishSyncRun({
        runId,
        status: "succeeded",
        requestsMade: 0,
        rateLimitHits: 0,
        rowsUpserted: derived.length,
        errorSummary: null
      });
      return { metricsWritten: derived.length, runId };
    } catch (err) {
      this.store.finishSyncRun({
        runId,
        status: "failed",
        requestsMade: 0,
        rateLimitHits: 0,
        rowsUpserted: 0,
        errorSummary: err instanceof Error ? err.message : String(err)
      });
      throw err;
    }
  }
  async runSync(client, options) {
    const runId = crypto2.randomUUID();
    this.store.startSyncRun(runId, options.mode);
    const sourceOrigin = options.sourceOrigin ?? "garmin_api";
    const endDate = todayUtcIso();
    const latestStress = this.store.getLatestWatermarkDate("stress");
    const lookbackDays = options.days ?? (options.mode === "backfill" ? 28 : 7);
    const startDate = options.mode === "incremental" && latestStress ? addDaysIso(latestStress, -3) : addDaysIso(endDate, -(Math.max(1, Math.min(365, lookbackDays)) - 1));
    const archiveToDisk = options.archiveToDisk ?? !this.store.isMemory;
    const errors = [];
    let rowsUpserted = 0;
    let newArchiveFiles = 0;
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    try {
      await client.vault.getBearerToken(false);
      if (sourceOrigin === "garmin_api") {
        this.store.upsertAuthMetadata(client.vault.getStatus());
      }
      for (const chunk of chunkDateRange(startDate, endDate, 7)) {
        try {
          const subjectKey = `${chunk.start}_${chunk.end}`;
          const env = await client.getDailyStressRange(chunk.start, chunk.end);
          const relPath = env.status === 200 ? this.archiveJson("stress_range", subjectKey, env.rawText, env.contentSha256, archiveToDisk) : `tombstone://stress_range/${subjectKey}`;
          const stored = this.store.insertRawPayload({
            endpointKey: "stress_range",
            subjectKey,
            httpStatus: env.status,
            contentSha256: env.contentSha256,
            byteLength: env.byteLength,
            storageRelpath: relPath,
            fetchedAtUtc: env.fetchedAtUtc,
            runId
          });
          if (stored.inserted) newArchiveFiles += 1;
          if (env.status === 200 && Array.isArray(env.data)) {
            for (const item of env.data) {
              const rec = item;
              const calDate = asString(rec.calendarDate);
              if (!calDate) continue;
              const values = rec.values ?? rec;
              this.store.upsertDailySummary({
                calendar_date: calDate,
                tz_offset_minutes: null,
                total_steps: null,
                total_distance_m: null,
                active_kcal: null,
                bmr_kcal: null,
                resting_hr_bpm: stripGarminSentinel(values.restingHeartRate ?? rec.restingHeartRate),
                min_hr_bpm: null,
                max_hr_bpm: null,
                avg_stress_level: stripGarminSentinel(values.overallStressLevel ?? rec.avgStressLevel),
                bb_charged: null,
                bb_drained: null,
                moderate_int_min: null,
                vigorous_int_min: null,
                wear_coverage_pct: null,
                source_origin: sourceOrigin,
                payload_id: stored.payloadId,
                updated_at_utc: nowIso
              });
              rowsUpserted += 1;
            }
            this.store.upsertWatermark("stress", chunk.end, chunk.start, 3);
          }
        } catch (err) {
          errors.push(`stress[${chunk.start}..${chunk.end}]: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      for (const chunk of chunkDateRange(startDate, endDate, 14)) {
        try {
          const subjectKey = `${chunk.start}_${chunk.end}`;
          const env = await client.getHrvRange(chunk.start, chunk.end);
          const relPath = env.status === 200 ? this.archiveJson("hrv_range", subjectKey, env.rawText, env.contentSha256, archiveToDisk) : `tombstone://hrv_range/${subjectKey}`;
          const stored = this.store.insertRawPayload({
            endpointKey: "hrv_range",
            subjectKey,
            httpStatus: env.status,
            contentSha256: env.contentSha256,
            byteLength: env.byteLength,
            storageRelpath: relPath,
            fetchedAtUtc: env.fetchedAtUtc,
            runId
          });
          if (stored.inserted) newArchiveFiles += 1;
          const payloadObj = env.data;
          const list = Array.isArray(env.data) ? env.data : Array.isArray(payloadObj?.hrvSummaries) ? payloadObj.hrvSummaries : [];
          for (const item of list) {
            const rec = item;
            const calDate = asString(rec.calendarDate);
            if (!calDate) continue;
            const baseline = rec.baseline ?? {};
            this.store.upsertHrvDaily({
              calendar_date: calDate,
              last_night_avg_ms: asNumber(rec.lastNightAvg),
              last_night_5m_hi_ms: asNumber(rec.lastNight5MinHigh),
              weekly_avg_ms: asNumber(rec.weeklyAvg),
              baseline_low_ms: asNumber(baseline.lowUpper),
              baseline_bal_low_ms: asNumber(baseline.balancedLow),
              baseline_bal_hi_ms: asNumber(baseline.balancedUpper),
              garmin_status: asString(rec.status),
              source_origin: sourceOrigin,
              payload_id: stored.payloadId,
              updated_at_utc: nowIso
            });
            rowsUpserted += 1;
          }
          if (env.status === 200) {
            this.store.upsertWatermark("hrv", chunk.end, chunk.start, 3);
          }
        } catch (err) {
          errors.push(`hrv[${chunk.start}..${chunk.end}]: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      const recentSleepStart = options.mode === "backfill" ? startDate : addDaysIso(endDate, -6);
      let sleepCursor = recentSleepStart;
      while (sleepCursor <= endDate) {
        try {
          const env = await client.getSleepDay(sleepCursor);
          const relPath = env.status === 200 ? this.archiveJson("sleep_daily", sleepCursor, env.rawText, env.contentSha256, archiveToDisk) : `tombstone://sleep_daily/${sleepCursor}`;
          const stored = this.store.insertRawPayload({
            endpointKey: "sleep_daily",
            subjectKey: sleepCursor,
            httpStatus: env.status,
            contentSha256: env.contentSha256,
            byteLength: env.byteLength,
            storageRelpath: relPath,
            fetchedAtUtc: env.fetchedAtUtc,
            runId
          });
          if (stored.inserted) newArchiveFiles += 1;
          if (env.status === 200 && env.data) {
            const raw = env.data;
            const dto = raw.dailySleepDTO ?? raw;
            const startMs = asNumber(dto.sleepStartTimestampGMT);
            const endMs = asNumber(dto.sleepEndTimestampGMT);
            const scores = dto.sleepScores ?? {};
            const overall = scores.overall ?? {};
            this.store.upsertSleepSession({
              calendar_date: sleepCursor,
              sleep_start_utc_ms: startMs,
              sleep_end_utc_ms: endMs,
              tz_offset_minutes: null,
              duration_sec: computeSleepDurationSecFromUtc(startMs, endMs) ?? asNumber(dto.sleepTimeSeconds),
              deep_sec: asNumber(dto.deepSleepSeconds),
              light_sec: asNumber(dto.lightSleepSeconds),
              rem_sec: asNumber(dto.remSleepSeconds),
              awake_sec: asNumber(dto.awakeSleepSeconds),
              sleep_score: asNumber(overall.value ?? dto.sleepScore),
              avg_sleep_stress: asNumber(dto.avgSleepStress),
              avg_spo2: asNumber(dto.averageSpO2Value),
              avg_respiration: asNumber(dto.averageRespirationValue),
              source_origin: sourceOrigin,
              payload_id: stored.payloadId,
              updated_at_utc: nowIso
            });
            rowsUpserted += 1;
          }
          this.store.upsertWatermark("sleep", sleepCursor, sleepCursor, 3);
        } catch (err) {
          errors.push(`sleep[${sleepCursor}]: ${err instanceof Error ? err.message : String(err)}`);
        }
        sleepCursor = addDaysIso(sleepCursor, 1);
      }
      try {
        const collectedActivityIds = [];
        const maxPages = lookbackDays > 60 ? 2 : 1;
        for (let page = 0; page < maxPages; page += 1) {
          const offset = page * 100;
          const env = await client.getActivities(offset, 100);
          const subjectKey = `p${page}_${endDate}`;
          const relPath = env.status === 200 ? this.archiveJson("activities_list", subjectKey, env.rawText, env.contentSha256, archiveToDisk) : `tombstone://activities_list/${subjectKey}`;
          const stored = this.store.insertRawPayload({
            endpointKey: "activities_list",
            subjectKey,
            httpStatus: env.status,
            contentSha256: env.contentSha256,
            byteLength: env.byteLength,
            storageRelpath: relPath,
            fetchedAtUtc: env.fetchedAtUtc,
            runId
          });
          if (stored.inserted) newArchiveFiles += 1;
          if (env.status === 200 && Array.isArray(env.data)) {
            for (const item of env.data) {
              const rec = item;
              const activityId = asNumber(rec.activityId);
              if (!activityId) continue;
              const safeId = Math.trunc(activityId);
              const actType = rec.activityType ?? {};
              const dist = asNumber(rec.distance);
              this.store.upsertActivity({
                activity_id: safeId,
                start_time_utc: asString(rec.startTimeGMT) ?? nowIso,
                start_time_local: asString(rec.startTimeLocal) ?? nowIso,
                tz_offset_minutes: null,
                sport_type: asString(actType.typeKey) ?? "unknown",
                name: asString(rec.activityName),
                distance_m: dist,
                duration_sec: asNumber(rec.duration),
                moving_duration_sec: asNumber(rec.movingDuration),
                avg_hr_bpm: asNumber(rec.averageHR),
                max_hr_bpm: asNumber(rec.maxHR),
                avg_speed_mps: asNumber(rec.averageSpeed),
                elevation_gain_m: asNumber(rec.elevationGain),
                calories_kcal: asNumber(rec.calories),
                aerobic_te: asNumber(rec.aerobicTrainingEffect),
                anaerobic_te: asNumber(rec.anaerobicTrainingEffect),
                avg_cadence_spm: asNumber(rec.averageRunningCadenceInStepsPerMinute),
                avg_power_w: asNumber(rec.avgPower),
                device_serial: null,
                workout_id: asNumber(rec.workoutId),
                has_fit_archive: 0,
                source_origin: sourceOrigin,
                payload_id: stored.payloadId,
                updated_at_utc: nowIso
              });
              if (dist && dist > 0 && safeId !== 999001 && collectedActivityIds.length < 20) {
                collectedActivityIds.push(safeId);
              }
              rowsUpserted += 1;
            }
            if (env.data.length < 100) break;
          } else {
            break;
          }
        }
        this.store.upsertWatermark("activities", endDate, startDate, 3);
        for (const actId of collectedActivityIds) {
          try {
            const splitEnv = await client.getActivitySplits(actId);
            if (splitEnv.status === 200 && splitEnv.data) {
              const obj = splitEnv.data;
              const laps = Array.isArray(obj.lapDTOs) ? obj.lapDTOs : [];
              laps.forEach((rawLap, idx) => {
                const l = rawLap;
                this.store.upsertActivityLap({
                  activity_id: actId,
                  lap_index: idx + 1,
                  source_layer: "api_splits",
                  start_time_utc: asString(l.startTimeGMT),
                  distance_m: asNumber(l.distance),
                  duration_sec: asNumber(l.duration),
                  avg_speed_mps: asNumber(l.averageSpeed),
                  avg_hr_bpm: asNumber(l.averageHR),
                  max_hr_bpm: asNumber(l.maxHR),
                  avg_cadence_spm: asNumber(l.averageRunCadence),
                  avg_power_w: asNumber(l.averagePower),
                  elevation_gain_m: asNumber(l.elevationGain),
                  lap_trigger: null,
                  intensity_type: asString(l.intensityType)
                });
                rowsUpserted += 1;
              });
            }
          } catch (splitErr) {
            errors.push(`splits[${actId}]: ${splitErr instanceof Error ? splitErr.message : String(splitErr)}`);
          }
        }
      } catch (err) {
        errors.push(`activities: ${err instanceof Error ? err.message : String(err)}`);
      }
      try {
        const subjectKey = `${startDate}_${endDate}`;
        const env = await client.getWeightRange(startDate, endDate);
        const relPath = env.status === 200 ? this.archiveJson("weight_range", subjectKey, env.rawText, env.contentSha256, archiveToDisk) : `tombstone://weight_range/${subjectKey}`;
        const stored = this.store.insertRawPayload({
          endpointKey: "weight_range",
          subjectKey,
          httpStatus: env.status,
          contentSha256: env.contentSha256,
          byteLength: env.byteLength,
          storageRelpath: relPath,
          fetchedAtUtc: env.fetchedAtUtc,
          runId
        });
        if (stored.inserted) newArchiveFiles += 1;
        const payloadObj = env.data;
        const summaries = Array.isArray(payloadObj?.dailyWeightSummaries) ? payloadObj.dailyWeightSummaries : [];
        for (const item of summaries) {
          const rec = item;
          const latest = rec.latestWeight ?? rec;
          const tsMs = asNumber(latest.timestampGMT);
          const weightG = asNumber(latest.weight);
          const calDate = asString(rec.summaryDate) ?? (tsMs ? new Date(tsMs).toISOString().slice(0, 10) : null);
          if (!tsMs || !weightG || !calDate) continue;
          this.store.upsertWeightLog({
            ts_utc_ms: Math.trunc(tsMs),
            calendar_date: calDate,
            weight_grams: Math.trunc(weightG),
            bmi: asNumber(latest.bmi),
            body_fat_pct: asNumber(latest.bodyFat),
            body_water_pct: asNumber(latest.bodyWater),
            muscle_mass_grams: asNumber(latest.muscleMass),
            bone_mass_grams: asNumber(latest.boneMass),
            source_type: asString(latest.sourceType),
            source_origin: sourceOrigin,
            payload_id: stored.payloadId
          });
          rowsUpserted += 1;
        }
        if (env.status === 200) {
          this.store.upsertWatermark("weight", endDate, startDate, 3);
        }
      } catch (err) {
        errors.push(`weight: ${err instanceof Error ? err.message : String(err)}`);
      }
      this.recomputeAllDerived();
      const status = errors.length === 0 ? "succeeded" : rowsUpserted > 0 ? "partial_failure" : "failed";
      const errorSummary = errors.length > 0 ? redactSecrets(errors.slice(0, 5).join(" | "), client.vault.getKnownSecrets()) : null;
      this.store.finishSyncRun({
        runId,
        status,
        requestsMade: client.requestsMade,
        rateLimitHits: client.rateLimitHits,
        rowsUpserted,
        errorSummary
      });
      return {
        runId,
        status,
        rowsUpserted,
        requestsMade: client.requestsMade,
        rateLimitHits: client.rateLimitHits,
        errorSummary,
        newArchiveFiles
      };
    } catch (err) {
      const safeErr = redactSecrets(err instanceof Error ? err.message : String(err), client.vault.getKnownSecrets());
      this.store.finishSyncRun({
        runId,
        status: "failed",
        requestsMade: client.requestsMade,
        rateLimitHits: client.rateLimitHits,
        rowsUpserted,
        errorSummary: safeErr
      });
      throw new Error(safeErr);
    }
  }
};

// server/mockGarminServer.ts
import crypto3 from "node:crypto";
import express from "express";
function deterministicHash(seed) {
  const digest = crypto3.createHash("sha256").update(seed).digest();
  return digest.readUInt32BE(0) / 4294967295;
}
function makeSyntheticJwt(ttlSec) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const exp = Math.floor(Date.now() / 1e3) + ttlSec;
  const payload = Buffer.from(
    JSON.stringify({ sub: "mock-garmin-personal-user", iss: "gateway-mock-server", exp })
  ).toString("base64url");
  const sig = crypto3.randomBytes(18).toString("base64url");
  return `${header}.${payload}.${sig}`;
}
function eachDateInclusive(start, end) {
  const dates = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 400) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
    guard += 1;
  }
  return dates;
}
function buildSyntheticFitZipBytes() {
  return Buffer.from([
    80,
    75,
    5,
    6,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0
  ]);
}
function buildMockActivities(anchorDate) {
  const recentTemplates = [
    { id: 18400101, daysAgo: 1, sport: "running", name: "Easy Aerobic Run", dist: 8420, dur: 2740, hr: 141, maxHr: 156, speed: 3.07, elev: 42, kcal: 548, aerobicTe: 3.1, anaerobicTe: 0.4, cad: 174, power: 268 },
    { id: 18400102, daysAgo: 3, sport: "running", name: "Threshold Cruise Intervals", dist: 12150, dur: 3320, hr: 162, maxHr: 179, speed: 3.66, elev: 68, kcal: 842, aerobicTe: 4.1, anaerobicTe: 2.2, cad: 182, power: 318 },
    { id: 18400103, daysAgo: 5, sport: "running", name: "Long Progression Run", dist: 18200, dur: 5760, hr: 151, maxHr: 168, speed: 3.16, elev: 135, kcal: 1290, aerobicTe: 4.4, anaerobicTe: 0.9, cad: 176, power: 284 },
    { id: 18400104, daysAgo: 7, sport: "cycling", name: "Recovery Spin", dist: 24300, dur: 3060, hr: 124, maxHr: 139, speed: 7.94, elev: 112, kcal: 495, aerobicTe: 2.3, anaerobicTe: 0, cad: 88, power: 165 },
    { id: 18400105, daysAgo: 9, sport: "running", name: "Track 400m Repeats", dist: 9600, dur: 2680, hr: 166, maxHr: 186, speed: 3.58, elev: 10, kcal: 690, aerobicTe: 3.6, anaerobicTe: 3.3, cad: 188, power: 342 },
    { id: 18400106, daysAgo: 12, sport: "running", name: "Steady Trail Run", dist: 14800, dur: 5120, hr: 148, maxHr: 171, speed: 2.89, elev: 384, kcal: 1110, aerobicTe: 3.9, anaerobicTe: 0.8, cad: 168, power: 274 },
    { id: 18400107, daysAgo: 15, sport: "running", name: "Tempo Out & Back", dist: 11200, dur: 3090, hr: 160, maxHr: 175, speed: 3.62, elev: 54, kcal: 760, aerobicTe: 3.8, anaerobicTe: 1.4, cad: 180, power: 312 },
    { id: 18400108, daysAgo: 19, sport: "running", name: "Easy Shakeout Jog", dist: 6100, dur: 2110, hr: 134, maxHr: 146, speed: 2.89, elev: 28, kcal: 392, aerobicTe: 2.4, anaerobicTe: 0.1, cad: 172, power: 252 },
    { id: 18400109, daysAgo: 23, sport: "running", name: "Weekend Long Run", dist: 21100, dur: 6540, hr: 154, maxHr: 173, speed: 3.23, elev: 162, kcal: 1485, aerobicTe: 4.6, anaerobicTe: 1.1, cad: 177, power: 292 },
    { id: 999001, daysAgo: 25, sport: "strength_training", name: "Manual Core & Mobility (no FIT)", dist: 0, dur: 1800, hr: 108, maxHr: 128, speed: 0, elev: 0, kcal: 185, aerobicTe: 1.2, anaerobicTe: 0.2, cad: 0, power: 0 }
  ];
  const workoutCatalog = [
    { sport: "running", name: "Easy Aerobic Run", baseDist: 8500, baseSpeed: 3.05, hr: 140, maxHr: 155, elev: 48, te: 3, ana: 0.3, cad: 174, power: 266 },
    { sport: "running", name: "Threshold Tempo", baseDist: 11500, baseSpeed: 3.62, hr: 161, maxHr: 178, elev: 62, te: 3.9, ana: 1.8, cad: 181, power: 314 },
    { sport: "running", name: "Weekend Long Run", baseDist: 19200, baseSpeed: 3.18, hr: 152, maxHr: 170, elev: 148, te: 4.4, ana: 0.9, cad: 176, power: 286 },
    { sport: "cycling", name: "Zone 2 Endurance Ride", baseDist: 32e3, baseSpeed: 8.1, hr: 128, maxHr: 145, elev: 185, te: 2.8, ana: 0.2, cad: 88, power: 182 },
    { sport: "running", name: "VO2 Max Repeats", baseDist: 9200, baseSpeed: 3.48, hr: 165, maxHr: 185, elev: 20, te: 3.6, ana: 3.1, cad: 186, power: 334 }
  ];
  const historical = [];
  let seq = 18400200;
  for (let daysAgo = 27; daysAgo <= 180; daysAgo += 1) {
    const dow = (anchorDate.charCodeAt(9) + daysAgo) % 7;
    const cycleMod = Math.floor(daysAgo / 7) % 4 === 0 ? 0.78 : 1 + Math.sin(daysAgo / 18) * 0.1;
    const roll = deterministicHash(`act-day:${daysAgo}`);
    if (dow === 1 || dow === 4) continue;
    if (roll < 0.12) continue;
    const tmplIdx = dow === 6 ? 2 : dow === 2 ? 1 : dow === 5 ? 3 : roll > 0.72 ? 4 : 0;
    const t = workoutCatalog[tmplIdx];
    const dist = Math.round(t.baseDist * cycleMod * (0.9 + roll * 0.22));
    const speed = Number((t.baseSpeed * (0.95 + roll * 0.1)).toFixed(2));
    const dur = Math.max(1200, Math.round(dist / speed));
    const elev = Math.round(t.elev * (0.8 + roll * 0.4));
    const kcal = Math.round(dur / 60 * (t.sport === "cycling" ? 9.5 : 12.6));
    historical.push({
      id: seq++,
      daysAgo,
      sport: t.sport,
      name: t.name,
      dist,
      dur,
      hr: Math.round(t.hr + (roll - 0.5) * 6),
      maxHr: Math.round(t.maxHr + (roll - 0.5) * 6),
      speed,
      elev,
      kcal,
      aerobicTe: Number(Math.min(5, t.te * cycleMod).toFixed(1)),
      anaerobicTe: t.ana,
      cad: t.cad,
      power: Math.round(t.power * (0.96 + roll * 0.08))
    });
  }
  return [...recentTemplates, ...historical].map((t) => {
    const localDate = addDaysIso(anchorDate, -t.daysAgo);
    return {
      activityId: t.id,
      activityName: t.name,
      startTimeLocal: `${localDate} 07:15:00`,
      startTimeGMT: `${localDate}T15:15:00.000Z`,
      activityType: { typeKey: t.sport },
      distance: t.dist,
      duration: t.dur,
      movingDuration: Math.max(0, t.dur - 45),
      averageHR: t.hr,
      maxHR: t.maxHr,
      averageSpeed: t.speed,
      elevationGain: t.elev,
      calories: t.kcal,
      aerobicTrainingEffect: t.aerobicTe,
      anaerobicTrainingEffect: t.anaerobicTe,
      averageRunningCadenceInStepsPerMinute: t.cad || null,
      avgPower: t.power || null
    };
  });
}
var ALLOWED_SCENARIOS = /* @__PURE__ */ new Set([
  "normal",
  "rate_limit_429",
  "auth_401",
  "revoked_key",
  "upstream_503"
]);
var MockGarminServerController = class {
  constructor(port = 3099) {
    this.server = null;
    this.scenario = "normal";
    this.remainingFaults = 0;
    this.tokenExchanges = 0;
    this.totalRequests = 0;
    this.nextLogId = 1;
    this.requestLog = [];
    this.activeTokens = /* @__PURE__ */ new Set();
    this.port = port;
  }
  record(method, reqPath, status, note) {
    this.totalRequests += 1;
    this.requestLog.unshift({
      id: this.nextLogId++,
      tsUtc: (/* @__PURE__ */ new Date()).toISOString(),
      method,
      path: reqPath,
      status,
      note
    });
    if (this.requestLog.length > 30) {
      this.requestLog.length = 30;
    }
  }
  getUrl() {
    return `http://127.0.0.1:${this.port}`;
  }
  isRunning() {
    return this.server !== null;
  }
  getState() {
    return {
      running: this.isRunning(),
      url: this.getUrl(),
      port: this.port,
      scenario: this.scenario,
      remainingFaults: this.remainingFaults,
      tokenExchanges: this.tokenExchanges,
      totalRequests: this.totalRequests,
      requestLog: [...this.requestLog]
    };
  }
  setScenario(scenario, faultCount) {
    if (!ALLOWED_SCENARIOS.has(scenario)) {
      throw new Error(`Unsupported mock scenario: ${scenario}`);
    }
    this.scenario = scenario;
    if (scenario === "normal") {
      this.remainingFaults = 0;
    } else if (scenario === "revoked_key") {
      this.remainingFaults = 999;
      this.activeTokens.clear();
    } else {
      this.remainingFaults = Math.max(1, Math.min(20, Math.floor(faultCount ?? 2)));
    }
    return this.getState();
  }
  clearLogs() {
    this.requestLog = [];
    this.totalRequests = 0;
    this.tokenExchanges = 0;
  }
  buildExpressApp() {
    const app = express();
    app.disable("x-powered-by");
    app.use(express.json({ limit: "32kb" }));
    app.get("/__mock/state", (_req, res) => {
      res.json(this.getState());
    });
    app.post("/__mock/control", (req, res) => {
      if (req.body?.clearLogs === true) {
        this.clearLogs();
      }
      if (typeof req.body?.scenario === "string") {
        const nextScenario = req.body.scenario;
        if (!ALLOWED_SCENARIOS.has(nextScenario)) {
          res.status(400).json({ error: "Invalid fault scenario." });
          return;
        }
        this.setScenario(nextScenario, Number(req.body?.faultCount));
      }
      res.json(this.getState());
    });
    app.post("/personalapitoken-service/personal-api/personal-api-key/token", (req, res) => {
      const authHeader = req.header("authorization") ?? "";
      if (!authHeader.startsWith("ApiKey ") || authHeader.slice(7).trim().length === 0) {
        this.record("POST", req.path, 401, "Missing ApiKey header");
        res.status(401).json({ error: "Missing Authorization: ApiKey <key>" });
        return;
      }
      if (this.scenario === "revoked_key") {
        this.record("POST", req.path, 401, "Injected revoked_key fault");
        res.status(401).json({ error: "Mock API key is revoked or expired." });
        return;
      }
      const token = makeSyntheticJwt(24 * 3600);
      this.activeTokens.add(token);
      this.tokenExchanges += 1;
      this.record("POST", req.path, 200, "Issued synthetic 24h JWT");
      res.json({ access_token: token, expires_in: 86400, token_type: "Bearer" });
    });
    const requireBearerAndInject = (req, res, next) => {
      const auth = req.header("authorization") ?? "";
      if (!auth.startsWith("Bearer ")) {
        this.record(req.method, req.path, 401, "Missing Bearer JWT");
        res.status(401).json({ error: "Missing Authorization: Bearer <jwt>" });
        return;
      }
      const token = auth.slice(7).trim();
      if (!this.activeTokens.has(token)) {
        this.record(req.method, req.path, 401, "Unknown or cleared JWT");
        res.status(401).json({ error: "Token invalid or expired." });
        return;
      }
      if (this.scenario === "rate_limit_429" && this.remainingFaults > 0) {
        this.remainingFaults -= 1;
        this.record(req.method, req.path, 429, `Injected 429 Retry-After: 1 (${this.remainingFaults} left)`);
        res.setHeader("Retry-After", "1");
        res.status(429).json({ error: "Too Many Requests (mock fault injection)." });
        return;
      }
      if (this.scenario === "auth_401" && this.remainingFaults > 0) {
        this.remainingFaults -= 1;
        this.activeTokens.delete(token);
        this.record(req.method, req.path, 401, `Injected expired JWT 401 (${this.remainingFaults} left)`);
        res.status(401).json({ error: "JWT expired (mock fault injection)." });
        return;
      }
      if (this.scenario === "upstream_503" && this.remainingFaults > 0) {
        this.remainingFaults -= 1;
        this.record(req.method, req.path, 503, `Injected upstream 503 (${this.remainingFaults} left)`);
        res.status(503).json({ error: "Service temporarily unavailable (mock fault injection)." });
        return;
      }
      next();
    };
    app.get("/userprofile-service/userprofile/user-settings", requireBearerAndInject, (req, res) => {
      this.record("GET", req.path, 200, "Profile settings");
      res.json({
        userData: {
          weight: 71400,
          height: 178,
          measurementSystem: "metric",
          timeFormat: "time_twenty_four_hr"
        },
        userSleep: { sleepTime: 82800, wakeTime: 25200 }
      });
    });
    app.get("/activitylist-service/activities/search/activities", requireBearerAndInject, (req, res) => {
      const start = Math.max(0, Math.floor(Number(req.query.start ?? 0) || 0));
      const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit ?? 50) || 50)));
      const all = buildMockActivities(todayUtcIso());
      const slice = all.slice(start, start + limit);
      this.record("GET", req.path, 200, `Returned ${slice.length} mock activities`);
      res.json(slice);
    });
    app.get("/activity-service/activity/:activityId/splits", requireBearerAndInject, (req, res) => {
      const id = Number(req.params.activityId);
      if (!Number.isInteger(id) || id <= 0) {
        this.record("GET", req.path, 400, "Invalid activityId");
        res.status(400).json({ error: "Invalid activityId" });
        return;
      }
      const all = buildMockActivities(todayUtcIso());
      const act = all.find((a) => a.activityId === id);
      if (!act || id === 999001 || !act.distance || act.distance <= 0) {
        this.record("GET", req.path, 404, `No splits for activity ${id}`);
        res.status(404).json({ error: "No split data available." });
        return;
      }
      const lapDist = act.activityType.typeKey === "cycling" ? 5e3 : 1e3;
      const lapCount = Math.max(3, Math.min(16, Math.round(act.distance / lapDist)));
      const driftTotal = 0.025 + deterministicHash(`drift:${id}`) * 0.065;
      const lapDTOs = Array.from({ length: lapCount }, (_, idx) => {
        const progress = lapCount > 1 ? idx / (lapCount - 1) : 0;
        const r = deterministicHash(`lap:${id}:${idx}`);
        const speed = Number((act.averageSpeed * (0.96 + r * 0.08 - progress * 0.015)).toFixed(3));
        const dist = idx === lapCount - 1 ? Math.max(250, act.distance - lapDist * (lapCount - 1)) : lapDist;
        const duration = Number((dist / speed).toFixed(1));
        const avgHr = Math.round(act.averageHR * (0.94 + progress * (0.06 + driftTotal) + (r - 0.5) * 0.02));
        return {
          startTimeGMT: new Date(Date.parse(act.startTimeGMT) + idx * duration * 1e3).toISOString(),
          distance: dist,
          duration,
          averageSpeed: speed,
          averageHR: avgHr,
          maxHR: Math.min(act.maxHR + 3, avgHr + 5),
          averageRunCadence: act.averageRunningCadenceInStepsPerMinute ? Math.round(act.averageRunningCadenceInStepsPerMinute + (r - 0.5) * 6) : null,
          averagePower: act.avgPower ? Math.round(act.avgPower * (0.95 + r * 0.1)) : null,
          elevationGain: Math.round(act.elevationGain / lapCount * (0.5 + r)),
          intensityType: idx === 0 ? "WARMUP" : idx === lapCount - 1 ? "COOLDOWN" : "ACTIVE"
        };
      });
      this.record("GET", req.path, 200, `${lapDTOs.length} lap splits`);
      res.json({ activityId: id, lapDTOs });
    });
    app.get("/usersummary-service/stats/stress/daily/:startDate/:endDate", requireBearerAndInject, (req, res) => {
      const { startDate, endDate } = req.params;
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
        this.record("GET", req.path, 400, "Invalid date params");
        res.status(400).json({ error: "Invalid YYYY-MM-DD range." });
        return;
      }
      const dates = eachDateInclusive(startDate, endDate);
      if (dates.length > 28) {
        this.record("GET", req.path, 400, `Window ${dates.length}d exceeds 28d cap`);
        res.status(400).json({ error: "Stress range window cannot exceed 28 days." });
        return;
      }
      const payload = dates.map((calendarDate) => {
        const r = deterministicHash(`stress:${calendarDate}`);
        const rHr = deterministicHash(`rhr:${calendarDate}`);
        const overall = r < 0.08 ? -2 : r < 0.14 ? -1 : Math.round(20 + r * 32);
        const isSpike = rHr > 0.94;
        const restingHeartRate = isSpike ? Math.round(58 + (rHr - 0.94) * 55) : Math.round(49 + rHr * 5.2);
        return {
          calendarDate,
          restingHeartRate,
          values: {
            overallStressLevel: overall,
            restingHeartRate,
            restStressDuration: Math.round(22e3 + r * 8e3),
            lowStressDuration: Math.round(14e3 + r * 5e3),
            mediumStressDuration: Math.round(5e3 + r * 4e3),
            highStressDuration: Math.round(1200 + r * 2400)
          }
        };
      });
      this.record("GET", req.path, 200, `${payload.length} stress/rhr days`);
      res.json(payload);
    });
    app.get("/hrv-service/hrv/daily/:startDate/:endDate", requireBearerAndInject, (req, res) => {
      const { startDate, endDate } = req.params;
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
        this.record("GET", req.path, 400, "Invalid HRV date params");
        res.status(400).json({ error: "Invalid YYYY-MM-DD range." });
        return;
      }
      const dates = eachDateInclusive(startDate, endDate);
      if (dates.length > 31) {
        this.record("GET", req.path, 400, `Window ${dates.length}d exceeds 31d cap`);
        res.status(400).json({ error: "HRV range window cannot exceed 31 days." });
        return;
      }
      const hrvSummaries = dates.filter((d) => deterministicHash(`hrv-skip:${d}`) > 0.08).map((calendarDate) => {
        const r = deterministicHash(`hrv:${calendarDate}`);
        const nightly = Math.round(52 + r * 22);
        const status = nightly >= 58 ? "BALANCED" : nightly >= 54 ? "UNBALANCED" : "LOW";
        return {
          calendarDate,
          lastNightAvg: nightly,
          lastNight5MinHigh: nightly + Math.round(10 + r * 14),
          weeklyAvg: Math.round(61 + (r - 0.5) * 6),
          status,
          baseline: { lowUpper: 53, balancedLow: 57, balancedUpper: 71 }
        };
      });
      this.record("GET", req.path, 200, `${hrvSummaries.length} HRV nights`);
      res.json({ hrvSummaries });
    });
    app.get("/hrv-service/hrv/:date", requireBearerAndInject, (req, res) => {
      const date = req.params.date;
      if (!isValidIsoDate(date)) {
        this.record("GET", req.path, 400, "Invalid date");
        res.status(400).json({ error: "Invalid date format." });
        return;
      }
      const r = deterministicHash(`hrv:${date}`);
      const nightly = Math.round(52 + r * 22);
      this.record("GET", req.path, 200, `HRV ${nightly} ms`);
      res.json({
        hrvSummary: {
          calendarDate: date,
          lastNightAvg: nightly,
          lastNight5MinHigh: nightly + 14,
          weeklyAvg: 62,
          baseline: { lowUpper: 53, balancedLow: 57, balancedUpper: 71 },
          status: nightly >= 58 ? "BALANCED" : "UNBALANCED"
        }
      });
    });
    app.get("/sleep-service/sleep/dailySleepData", requireBearerAndInject, (req, res) => {
      const date = String(req.query.date ?? "");
      if (!isValidIsoDate(date)) {
        this.record("GET", req.path, 400, "Invalid sleep date");
        res.status(400).json({ error: "Provide ?date=YYYY-MM-DD" });
        return;
      }
      const skipRoll = deterministicHash(`sleep-skip:${date}`);
      if (skipRoll < 0.14) {
        this.record("GET", req.path, 404, `Off-wrist sparse day (${date})`);
        res.status(404).json({ error: "No sleep data recorded for date." });
        return;
      }
      const r = deterministicHash(`sleep:${date}`);
      const durationSec = Math.round((6.4 + r * 2) * 3600);
      const startMs = Date.parse(`${addDaysIso(date, -1)}T23:00:00Z`) + Math.round(r * 3600 * 1e3);
      const endMs = startMs + durationSec * 1e3;
      const deepSec = Math.round(durationSec * 0.19);
      const remSec = Math.round(durationSec * 0.23);
      const awakeSec = Math.round(600 + r * 1400);
      const lightSec = Math.max(0, durationSec - deepSec - remSec);
      const score = Math.round(66 + r * 27);
      this.record("GET", req.path, 200, `${(durationSec / 3600).toFixed(1)}h (score ${score})`);
      res.json({
        dailySleepDTO: {
          calendarDate: date,
          sleepStartTimestampGMT: startMs,
          sleepEndTimestampGMT: endMs,
          sleepTimeSeconds: durationSec,
          deepSleepSeconds: deepSec,
          lightSleepSeconds: lightSec,
          remSleepSeconds: remSec,
          awakeSleepSeconds: awakeSec,
          avgSleepStress: Number((10 + r * 14).toFixed(1)),
          averageSpO2Value: Number((95.2 + r * 2.8).toFixed(1)),
          averageRespirationValue: Number((13 + r * 2.2).toFixed(1)),
          sleepScores: { overall: { value: score } }
        }
      });
    });
    app.get("/weight-service/weight/range/:startDate/:endDate", requireBearerAndInject, (req, res) => {
      const { startDate, endDate } = req.params;
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
        this.record("GET", req.path, 400, "Invalid weight date range");
        res.status(400).json({ error: "Invalid YYYY-MM-DD range." });
        return;
      }
      const todayMs = Date.parse(`${todayUtcIso()}T00:00:00Z`);
      const dates = eachDateInclusive(startDate, endDate).filter((_, idx) => idx % 3 === 0);
      const dailyWeightSummaries = dates.map((d) => {
        const daysAgo = Math.max(0, Math.round((todayMs - Date.parse(`${d}T00:00:00Z`)) / 864e5));
        const r = deterministicHash(`weight:${d}`);
        const trendGrams = 70800 + Math.min(180, daysAgo) / 180 * 1500;
        const grams = Math.round(trendGrams + (r - 0.5) * 850);
        return {
          summaryDate: d,
          latestWeight: {
            timestampGMT: Date.parse(`${d}T06:45:00Z`),
            weight: grams,
            bmi: Number((grams / 1e3 / (1.78 * 1.78)).toFixed(1)),
            bodyFat: Number((13.8 + Math.min(180, daysAgo) / 180 * 1.4 + (r - 0.5) * 0.6).toFixed(1)),
            sourceType: "INDEX_SCALE"
          }
        };
      });
      this.record("GET", req.path, 200, `${dailyWeightSummaries.length} weigh-ins`);
      res.json({ dailyWeightSummaries });
    });
    app.get("/download-service/files/activity/:activityId", requireBearerAndInject, (req, res) => {
      const id = Number(req.params.activityId);
      if (!Number.isInteger(id) || id <= 0) {
        this.record("GET", req.path, 400, "Invalid activityId");
        res.status(400).json({ error: "Invalid activityId" });
        return;
      }
      if (id === 999001) {
        this.record("GET", req.path, 404, "Manual activity has no .FIT file");
        res.status(404).json({ error: "No source file for manual activity." });
        return;
      }
      const zip = buildSyntheticFitZipBytes();
      this.record("GET", req.path, 200, `Synthetic ZIP (${zip.byteLength}B)`);
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${id}.zip"`);
      res.send(zip);
    });
    return app;
  }
  async start() {
    if (this.server) return this.getState();
    const app = this.buildExpressApp();
    await new Promise((resolve, reject) => {
      const srv = app.listen(this.port, "127.0.0.1", () => {
        this.server = srv;
        resolve();
      });
      srv.on("error", reject);
    });
    return this.getState();
  }
  async stop() {
    if (!this.server) return this.getState();
    const srv = this.server;
    this.server = null;
    await new Promise((resolve) => srv.close(() => resolve()));
    return this.getState();
  }
};

// server/verifySuite.ts
function makeFakeResponse(status, body, headers = {}) {
  const lowerHeaders = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (n) => lowerHeaders[n.toLowerCase()] ?? null },
    text: async () => body,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer
  };
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
async function runCase(id, category, scenario, fn) {
  const t0 = performance.now();
  try {
    const evidence = await fn();
    return { id, category, scenario, passed: true, durationMs: Math.round((performance.now() - t0) * 100) / 100, evidence };
  } catch (err) {
    return {
      id,
      category,
      scenario,
      passed: false,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      evidence: err instanceof Error ? err.message : String(err)
    };
  }
}
async function runVerificationSuite() {
  const results = [];
  results.push(
    await runCase("TC-01", "Auth & Expiry", "Expired JWT single-flight mutex (4 parallel callers)", async () => {
      let exchangeCalls = 0;
      const nowSec = Math.floor(Date.now() / 1e3);
      const vault2 = new AuthVault({
        apiKey: "synthetic_test_key_001",
        exchangeFn: async () => {
          exchangeCalls += 1;
          await new Promise((r) => setTimeout(r, 15));
          return { accessToken: `jwt_token_${exchangeCalls}`, expUnixSec: nowSec + 3600 };
        }
      });
      const tokens = await Promise.all([
        vault2.getBearerToken(),
        vault2.getBearerToken(),
        vault2.getBearerToken(),
        vault2.getBearerToken()
      ]);
      assert(exchangeCalls === 1, `Expected 1 exchange call, saw ${exchangeCalls}`);
      assert(new Set(tokens).size === 1, "Expected all callers to share identical JWT");
      return `4 parallel callers issued exactly ${exchangeCalls} token exchange under mutex.`;
    })
  );
  results.push(
    await runCase("TC-02", "Auth & Expiry", "Revoked Personal API key halts cleanly", async () => {
      const vault2 = new AuthVault({
        apiKey: "synthetic_revoked_key",
        exchangeFn: async () => {
          throw new AuthRevokedError("HTTP 401 rejected key");
        }
      });
      let threwRevoked = false;
      try {
        await vault2.getBearerToken();
      } catch (err) {
        threwRevoked = err instanceof AuthRevokedError;
      }
      assert(threwRevoked, "Expected AuthRevokedError");
      assert(vault2.getStatus().status === "revoked", "Expected vault status = revoked");
      return "Transitioned cleanly to revoked status without retry loop.";
    })
  );
  results.push(
    await runCase("TC-03", "Rate Limiting", "429 Storm with Retry-After & full jitter backoff", async () => {
      let callCount = 0;
      const mockFetch = async () => {
        callCount += 1;
        if (callCount === 1) return makeFakeResponse(429, "", { "Retry-After": "3" });
        if (callCount === 2) return makeFakeResponse(429, "");
        return makeFakeResponse(200, JSON.stringify([{ calendarDate: "2026-12-30" }]));
      };
      const vault2 = new AuthVault({
        apiKey: "synthetic_key_429",
        exchangeFn: async () => ({ accessToken: "fake_jwt_429", expUnixSec: Math.floor(Date.now() / 1e3) + 3600 })
      });
      const slept = [];
      const client = new GarminReadOnlyClient({
        vault: vault2,
        fetchImpl: mockFetch,
        pacingDelayMs: 0,
        backoff: {
          baseMs: 2e3,
          capMs: 6e4,
          maxAttempts: 4,
          randFn: () => 0.5,
          sleepFn: async (ms) => {
            slept.push(ms);
          }
        }
      });
      const res = await client.getDailyStressRange("2026-12-24", "2026-12-30");
      assert(res.status === 200, "Expected eventual 200");
      assert(slept[0] === 3e3, `Expected Retry-After 3000ms, got ${slept[0]}`);
      assert(slept[1] === 2e3, `Expected jittered 2000ms, got ${slept[1]}`);
      assert(client.rateLimitHits === 2, `Expected 2 rateLimitHits, got ${client.rateLimitHits}`);
      return `Honored Retry-After (${slept[0]}ms) then full-jitter (${slept[1]}ms); recovered on call #${callCount}.`;
    })
  );
  results.push(
    await runCase("TC-04", "Idempotency", "Duplicate backfill produces 0 new archive rows", async () => {
      const store2 = new SqliteStore({ dbPath: ":memory:" });
      try {
        const engine = new SyncEngine(store2, "/tmp/gateway-verify-unused");
        const vault2 = new AuthVault({
          apiKey: "synthetic_idem_key",
          exchangeFn: async () => ({ accessToken: "fake_jwt_idem", expUnixSec: Math.floor(Date.now() / 1e3) + 3600 })
        });
        const mockFetch = async (url) => {
          if (url.includes("/stress/")) {
            return makeFakeResponse(200, JSON.stringify([{ calendarDate: "2026-12-30", values: { overallStressLevel: 26 } }]));
          }
          if (url.includes("/hrv/")) {
            return makeFakeResponse(200, JSON.stringify({ hrvSummaries: [{ calendarDate: "2026-12-30", lastNightAvg: 64, status: "BALANCED" }] }));
          }
          if (url.includes("/sleep/")) {
            return makeFakeResponse(404, "");
          }
          return makeFakeResponse(200, JSON.stringify([]));
        };
        const client = new GarminReadOnlyClient({ vault: vault2, fetchImpl: mockFetch, pacingDelayMs: 0 });
        const run1 = await engine.runSync(client, { mode: "backfill", days: 2, archiveToDisk: false });
        const run2 = await engine.runSync(client, { mode: "backfill", days: 2, archiveToDisk: false });
        assert(run1.newArchiveFiles > 0, "Expected run 1 to store payloads");
        assert(run2.newArchiveFiles === 0, `Expected 0 new archive rows on duplicate run, got ${run2.newArchiveFiles}`);
        return `Run 1 indexed ${run1.newArchiveFiles} unique payloads; duplicate Run 2 indexed 0.`;
      } finally {
        store2.close();
      }
    })
  );
  results.push(
    await runCase("TC-05", "Sparse / Null DTOs", "Strips -1/-2 Garmin stress sentinels & guards HRV warm-up", async () => {
      const cleaned = averageStressSamples([-1, -2, 24, null, 36]);
      assert(cleaned.avg === 30, `Expected avg 30, got ${cleaned.avg}`);
      assert(cleaned.droppedSentinels === 2, `Expected 2 dropped sentinels, got ${cleaned.droppedSentinels}`);
      const hrvOut = computeHrvBaselineMetrics(
        [{ calendar_date: "2026-12-30", last_night_avg_ms: 62 }],
        (/* @__PURE__ */ new Date()).toISOString()
      );
      const zRow = hrvOut.find((r) => r.metric_key === "hrv_zscore");
      assert(zRow?.value_num === null && zRow?.confidence_label === "warm_up", "Expected warm_up null z-score");
      return `Dropped ${cleaned.droppedSentinels} sentinels (avg=${cleaned.avg}); single-day HRV tagged warm_up.`;
    })
  );
  results.push(
    await runCase("TC-06", "DST / Timezones", "Sleep duration computed from UTC epoch across DST jump", async () => {
      const startUtc = Date.parse("2026-03-08T09:30:00Z");
      const endUtc = Date.parse("2026-03-08T16:00:00Z");
      const dur = computeSleepDurationSecFromUtc(startUtc, endUtc);
      assert(dur === 23400, `Expected 23400s (6.5h), got ${dur}`);
      return "Computed exact 6.5h (23,400s) across spring-forward boundary instead of 7.5h local clock diff.";
    })
  );
  results.push(
    await runCase("TC-07", "FIT Integrity", "Handles 404 manual activity without throwing", async () => {
      const vault2 = new AuthVault({
        apiKey: "synthetic_fit_key",
        exchangeFn: async () => ({ accessToken: "fake_jwt_fit", expUnixSec: Math.floor(Date.now() / 1e3) + 3600 })
      });
      const client = new GarminReadOnlyClient({
        vault: vault2,
        fetchImpl: async () => makeFakeResponse(404, ""),
        pacingDelayMs: 0
      });
      const env = await client.downloadActivityFitZip(999999);
      assert(env.status === 404 && env.bytes === null, "Expected clean 404 null binary envelope");
      return "Manual/non-FIT activity returned clean status=404 tombstone envelope.";
    })
  );
  results.push(
    await runCase("TC-08", "Secret Hygiene", "Redacts ApiKey & Bearer JWT from error strings", async () => {
      const secretKey = "SECRET_API_KEY_VALUE_12345";
      const fakeJwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signaturePart";
      const redacted = redactSecrets(
        `Failed call Authorization: ApiKey ${secretKey} and Bearer ${fakeJwt}`,
        [secretKey, fakeJwt]
      );
      assert(!redacted.includes(secretKey), "Raw API key leaked");
      assert(!redacted.includes(fakeJwt), "Raw JWT leaked");
      return "Both ApiKey and Bearer JWT tokens masked to [REDACTED].";
    })
  );
  const passedCount = results.filter((r) => r.passed).length;
  return {
    passedCount,
    totalCount: results.length,
    executedAtUtc: (/* @__PURE__ */ new Date()).toISOString(),
    results
  };
}

// server.ts
var ALLOWED_EXPORT_DATASETS = /* @__PURE__ */ new Set([
  "readiness",
  "training_readiness",
  "hrv",
  "sleep",
  "weight",
  "pmc",
  "strain_recovery",
  "journal",
  "activities"
]);
function escapeCsvCell(value) {
  if (value === null || value === void 0) return "";
  let str = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(str) && !/^-?\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
function toCsv(rows) {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(","));
  }
  return `${lines.join("\r\n")}\r
`;
}
var PORT = Number(process.env.PORT || 3e3);
var MOCK_PORT = Number(process.env.MOCK_GARMIN_PORT || 3099);
var DATA_DIR = path3.resolve(process.env.DATA_DIR || "./data");
var DB_PATH = path3.join(DATA_DIR, "db", "gateway.sqlite");
var BACKUPS_DIR = path3.join(DATA_DIR, "backups");
var QUARANTINE_DIR = path3.resolve(DATA_DIR, "quarantine");
var MAX_QUARANTINE_BYTES = 5 * 1024 * 1024;
var ALLOWED_QUARANTINE_STATUSES = /* @__PURE__ */ new Set([
  "staged",
  "approved_archive",
  "rejected"
]);
var REGION = process.env.GARMIN_REGION === "cn" ? "cn" : "global";
var EXPIRY_TIER = Number(process.env.GARMIN_KEY_TTL_DAYS || 90);
var mockServer = new MockGarminServerController(MOCK_PORT);
var store = new SqliteStore({ dbPath: DB_PATH });
var vault = new AuthVault({
  apiKey: process.env.GARMIN_PERSONAL_API_KEY,
  region: REGION,
  expiryTierDays: EXPIRY_TIER,
  expiresAtUtc: process.env.GARMIN_KEY_EXPIRES_AT || null
});
store.upsertAuthMetadata(vault.getStatus());
var syncEngine = new SyncEngine(store, DATA_DIR);
var syncInProgress = false;
function listBackups() {
  if (!fs3.existsSync(BACKUPS_DIR)) return [];
  return fs3.readdirSync(BACKUPS_DIR).filter((f) => f.endsWith(".sqlite")).map((filename) => {
    const stat = fs3.statSync(path3.join(BACKUPS_DIR, filename));
    return { filename, bytes: stat.size, modifiedAtUtc: stat.mtime.toISOString() };
  }).sort((a, b) => b.modifiedAtUtc.localeCompare(a.modifiedAtUtc));
}
function sanitizeImportFilename(raw) {
  if (typeof raw !== "string") return null;
  const base = path3.basename(raw.trim());
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  if (lower.endsWith(".csv")) return { safeName: cleaned, kind: "csv" };
  if (lower.endsWith(".fit")) return { safeName: cleaned, kind: "fit" };
  if (lower.endsWith(".zip")) return { safeName: cleaned, kind: "zip" };
  return null;
}
function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}
function inspectQuarantinePayload(kind, buf) {
  if (kind === "fit") {
    const magicValid = buf.length >= 14 && buf.subarray(8, 12).toString("ascii") === ".FIT";
    const headerSize = magicValid ? buf[0] : null;
    const protocolVersion = magicValid ? buf[1] : null;
    const dataSize = magicValid ? buf.readUInt32LE(4) : null;
    return {
      magicValid,
      summary: {
        format: "Garmin FIT binary",
        headerSize,
        protocolVersion,
        declaredDataBytes: dataSize,
        signature: magicValid ? ".FIT" : "invalid_or_missing"
      }
    };
  }
  if (kind === "zip") {
    const magicValid = buf.length >= 4 && buf[0] === 80 && buf[1] === 75 && (buf[2] === 3 || buf[2] === 5 || buf[2] === 7) && (buf[3] === 4 || buf[3] === 6 || buf[3] === 8);
    return {
      magicValid,
      summary: {
        format: "ZIP archive",
        signature: magicValid ? "PK header verified" : "invalid_pk_signature"
      }
    };
  }
  const sampleSlice = buf.subarray(0, Math.min(buf.length, 8192));
  const hasNullByte = sampleSlice.includes(0);
  if (hasNullByte) {
    return {
      magicValid: false,
      summary: { format: "CSV text", error: "Binary null bytes detected in CSV payload." }
    };
  }
  const text = buf.toString("utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      magicValid: false,
      summary: { format: "CSV text", error: "File contains no readable lines." }
    };
  }
  const headers = parseCsvLine(lines[0]).slice(0, 32).map((h) => h.slice(0, 48));
  const rowCount = Math.max(0, lines.length - 1);
  const lowerHeaders = headers.map((h) => h.toLowerCase());
  const detectedDomains = [];
  if (lowerHeaders.some((h) => h.includes("date") || h.includes("time"))) detectedDomains.push("timestamp");
  if (lowerHeaders.some((h) => h.includes("hrv") || h.includes("rmssd"))) detectedDomains.push("hrv");
  if (lowerHeaders.some((h) => h.includes("hr") || h.includes("heart") || h.includes("bpm"))) detectedDomains.push("heart_rate");
  if (lowerHeaders.some((h) => h.includes("sleep"))) detectedDomains.push("sleep");
  if (lowerHeaders.some((h) => h.includes("weight") || h.includes("kg"))) detectedDomains.push("weight");
  if (lowerHeaders.some((h) => h.includes("dist") || h.includes("km") || h.includes("pace") || h.includes("dur"))) detectedDomains.push("activity");
  if (lowerHeaders.some((h) => h.includes("power") || h.includes("watt"))) detectedDomains.push("power");
  const previewRows = lines.slice(1, 4).map((l) => {
    const cells = parseCsvLine(l).slice(0, headers.length);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h || `col_${idx + 1}`] = (cells[idx] ?? "").slice(0, 48);
    });
    return obj;
  });
  return {
    magicValid: headers.length >= 1,
    summary: {
      format: "CSV text",
      columnCount: headers.length,
      rowCount,
      columns: headers.slice(0, 12),
      detectedDomains,
      previewRows
    }
  };
}
async function startServer() {
  const app = express2();
  app.disable("x-powered-by");
  app.use(express2.json({ limit: "64kb" }));
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, walMode: store.getJournalMode() });
  });
  app.get("/api/status", (_req, res) => {
    res.json({
      auth: vault.getStatus(),
      sqlite: {
        journalMode: store.getJournalMode(),
        tableCounts: store.getTableCounts()
      },
      syncInProgress,
      recentRuns: store.getSyncRuns(10),
      watermarks: store.getWatermarks(),
      backups: listBackups().slice(0, 10)
    });
  });
  app.get("/api/telemetry", (req, res) => {
    const rawDays = Number(req.query.days ?? 180);
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(365, Math.floor(rawDays))) : 180;
    const rawPmcDays = Number(req.query.pmcDays ?? days);
    const pmcDays = Number.isFinite(rawPmcDays) ? Math.max(7, Math.min(365, Math.floor(rawPmcDays))) : days;
    res.json({
      readiness: store.getReadinessOverview(Math.min(days, 365)),
      activities: store.getRecentActivities(200),
      pmc: store.getPmcSeries(pmcDays),
      hrv: store.getHrvSeries(days),
      sleep: store.getSleepSeries(days),
      weight: store.getWeightSeries(days),
      strainRecovery: store.getStrainRecoverySeries(days),
      trainingReadiness: store.getTrainingReadinessSeries(days),
      rhr: store.getRestingHrSeries(days),
      journal: store.getJournalEntries(365),
      targets: store.getAthleteTargets()
    });
  });
  app.get("/api/activities/:activityId/detail", (req, res) => {
    const activityId = Number(req.params.activityId);
    if (!Number.isInteger(activityId) || activityId <= 0) {
      res.status(400).json({ error: "Invalid activityId." });
      return;
    }
    const { activity, laps } = store.getActivityDetail(activityId);
    if (!activity) {
      res.status(404).json({ error: "Activity not found." });
      return;
    }
    let decouplingPct = null;
    const validLaps = laps.filter(
      (l) => l.avg_speed_mps !== null && l.avg_speed_mps > 0 && l.avg_hr_bpm !== null && l.avg_hr_bpm > 0
    );
    if (validLaps.length >= 2) {
      const mid = Math.floor(validLaps.length / 2);
      const half1 = validLaps.slice(0, mid);
      const half2 = validLaps.slice(validLaps.length - mid);
      const meanOf = (items, key) => items.reduce((acc, item) => acc + (item[key] ?? 0), 0) / items.length;
      decouplingPct = computeAerobicDecouplingPct(
        meanOf(half1, "avg_speed_mps"),
        meanOf(half1, "avg_hr_bpm"),
        meanOf(half2, "avg_speed_mps"),
        meanOf(half2, "avg_hr_bpm")
      );
    }
    res.json({ activity, laps, decouplingPct });
  });
  app.get("/api/export/:dataset", (req, res) => {
    const dataset = String(req.params.dataset ?? "").toLowerCase();
    if (!ALLOWED_EXPORT_DATASETS.has(dataset)) {
      res.status(400).json({ error: "Unsupported dataset. Choose readiness, training_readiness, hrv, sleep, weight, pmc, strain_recovery, journal, or activities." });
      return;
    }
    const format = req.query.format === "json" ? "json" : "csv";
    const rows = store.getExportDataset(dataset);
    const stamp = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    if (format === "json") {
      res.setHeader("Content-Type", "application/json;charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="gateway_${dataset}_${stamp}.json"`);
      res.send(JSON.stringify({ dataset, exportedAtUtc: (/* @__PURE__ */ new Date()).toISOString(), rowCount: rows.length, rows }, null, 2));
      return;
    }
    res.setHeader("Content-Type", "text/csv;charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="gateway_${dataset}_${stamp}.csv"`);
    res.send(toCsv(rows));
  });
  const ISO_DATE_RE2 = /^\d{4}-\d{2}-\d{2}$/;
  const ALLOWED_JOURNAL_TAGS = /* @__PURE__ */ new Set([
    "illness",
    "travel",
    "alcohol",
    "sore_legs",
    "late_meal",
    "caffeine",
    "high_stress",
    "race_day"
  ]);
  app.get("/api/journal", (req, res) => {
    const rawDays = Number(req.query.days ?? 365);
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(730, Math.floor(rawDays))) : 365;
    res.json({ entries: store.getJournalEntries(days) });
  });
  app.put("/api/journal/:date", (req, res) => {
    const date = String(req.params.date ?? "");
    if (!ISO_DATE_RE2.test(date)) {
      res.status(400).json({ error: "Date must be YYYY-MM-DD." });
      return;
    }
    const rawTags = Array.isArray(req.body?.tags) ? req.body.tags : [];
    const tags = rawTags.filter((t) => typeof t === "string" && ALLOWED_JOURNAL_TAGS.has(t));
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 2e3) : "";
    const parseScore = (val) => {
      if (val === null || val === void 0 || val === "") return null;
      const n = Number(val);
      return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
    };
    const entry = store.upsertJournalEntry({
      calendar_date: date,
      tags,
      note,
      mood_score: parseScore(req.body?.mood_score),
      soreness_score: parseScore(req.body?.soreness_score)
    });
    res.json({ entry });
  });
  app.delete("/api/journal/:date", (req, res) => {
    const date = String(req.params.date ?? "");
    if (!ISO_DATE_RE2.test(date)) {
      res.status(400).json({ error: "Date must be YYYY-MM-DD." });
      return;
    }
    res.json(store.deleteJournalEntry(date));
  });
  app.get("/api/targets", (_req, res) => {
    res.json({ targets: store.getAthleteTargets() });
  });
  app.put("/api/targets", (req, res) => {
    const clampNum = (val, fallback, min, max) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, n));
    };
    const current = store.getAthleteTargets();
    const rawRhr = req.body?.resting_hr_baseline_bpm;
    const restingHrBaseline = rawRhr === null || rawRhr === void 0 || rawRhr === "" ? null : clampNum(rawRhr, 52, 30, 110);
    const updated = store.upsertAthleteTargets({
      sleep_goal_hrs: Number(clampNum(req.body?.sleep_goal_hrs, current.sleep_goal_hrs, 5, 11).toFixed(2)),
      weekly_hours_target: Number(clampNum(req.body?.weekly_hours_target, current.weekly_hours_target, 0.5, 40).toFixed(1)),
      weekly_distance_km_target: Number(clampNum(req.body?.weekly_distance_km_target, current.weekly_distance_km_target, 1, 500).toFixed(1)),
      weight_goal_kg: Number(clampNum(req.body?.weight_goal_kg, current.weight_goal_kg, 30, 200).toFixed(1)),
      resting_hr_baseline_bpm: restingHrBaseline !== null ? Number(restingHrBaseline.toFixed(1)) : null,
      max_hr_bpm: Math.round(clampNum(req.body?.max_hr_bpm, current.max_hr_bpm, 130, 225))
    });
    const recomputed = syncEngine.recomputeAllDerived();
    res.json({ targets: updated, metricsWritten: recomputed.metricsWritten });
  });
  app.get("/api/quarantine", (_req, res) => {
    res.json({ items: store.listQuarantineImports() });
  });
  app.post("/api/quarantine/import", express2.json({ limit: "8mb" }), (req, res) => {
    try {
      const parsedName = sanitizeImportFilename(req.body?.filename);
      if (!parsedName) {
        res.status(400).json({ error: "Only .csv, .fit, or .zip filenames are accepted." });
        return;
      }
      const encoding = req.body?.encoding === "utf8" ? "utf8" : "base64";
      const rawContent = typeof req.body?.content === "string" ? req.body.content : "";
      if (!rawContent) {
        res.status(400).json({ error: "File content is empty." });
        return;
      }
      const buf = encoding === "utf8" ? Buffer.from(rawContent, "utf8") : Buffer.from(rawContent, "base64");
      if (buf.length === 0 || buf.length > MAX_QUARANTINE_BYTES) {
        res.status(400).json({ error: "File size must be between 1 byte and 5 MB." });
        return;
      }
      const sha256 = crypto4.createHash("sha256").update(buf).digest("hex");
      const existing = store.getQuarantineImportBySha256(sha256);
      if (existing) {
        const record = store.getQuarantineImportById(existing.id);
        res.json({ duplicate: true, item: record });
        return;
      }
      const inspection = inspectQuarantinePayload(parsedName.kind, buf);
      fs3.mkdirSync(QUARANTINE_DIR, { recursive: true });
      const diskFilename = `${sha256.slice(0, 16)}.${parsedName.kind}`;
      const targetPath = path3.resolve(QUARANTINE_DIR, diskFilename);
      if (!targetPath.startsWith(QUARANTINE_DIR + path3.sep)) {
        res.status(400).json({ error: "Invalid staging path." });
        return;
      }
      const tmpPath = `${targetPath}.tmp`;
      fs3.writeFileSync(tmpPath, buf);
      fs3.renameSync(tmpPath, targetPath);
      const notes = typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0, 500) : "";
      const item = store.insertQuarantineImport({
        filename: parsedName.safeName,
        file_kind: parsedName.kind,
        content_sha256: sha256,
        byte_length: buf.length,
        storage_relpath: path3.join("quarantine", diskFilename),
        magic_valid: inspection.magicValid,
        summary: inspection.summary,
        notes
      });
      res.status(201).json({ duplicate: false, item });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to stage import." });
    }
  });
  app.patch("/api/quarantine/:id", (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid quarantine item id." });
      return;
    }
    const rawStatus = String(req.body?.status ?? "");
    if (!ALLOWED_QUARANTINE_STATUSES.has(rawStatus)) {
      res.status(400).json({ error: "Status must be staged, approved_archive, or rejected." });
      return;
    }
    const notes = typeof req.body?.notes === "string" ? req.body.notes : void 0;
    const updated = store.updateQuarantineImportStatus(
      id,
      rawStatus,
      notes
    );
    if (!updated) {
      res.status(404).json({ error: "Quarantine import not found." });
      return;
    }
    res.json({ item: updated });
  });
  app.delete("/api/quarantine/:id", (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid quarantine item id." });
      return;
    }
    const removed = store.deleteQuarantineImport(id);
    if (!removed.deleted) {
      res.status(404).json({ error: "Quarantine import not found." });
      return;
    }
    if (removed.storage_relpath) {
      const resolvedFile = path3.resolve(DATA_DIR, removed.storage_relpath);
      if (resolvedFile.startsWith(QUARANTINE_DIR + path3.sep) && fs3.existsSync(resolvedFile)) {
        try {
          fs3.unlinkSync(resolvedFile);
        } catch {
        }
      }
    }
    res.json({ deleted: true });
  });
  app.get("/api/mock/status", (_req, res) => {
    res.json(mockServer.getState());
  });
  app.post("/api/mock/start", async (_req, res) => {
    try {
      const state = await mockServer.start();
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to start mock server." });
    }
  });
  app.post("/api/mock/stop", async (_req, res) => {
    try {
      const state = await mockServer.stop();
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to stop mock server." });
    }
  });
  app.post("/api/mock/scenario", (req, res) => {
    try {
      if (req.body?.clearLogs === true) {
        mockServer.clearLogs();
      }
      if (typeof req.body?.scenario === "string") {
        const scenario = req.body.scenario;
        const faultCount = Number.isFinite(Number(req.body?.faultCount)) ? Number(req.body.faultCount) : void 0;
        mockServer.setScenario(scenario, faultCount);
      }
      res.json(mockServer.getState());
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid mock scenario." });
    }
  });
  app.post("/api/db/clear-mock", (_req, res) => {
    try {
      const cleared = store.clearMockData();
      const recomputed = syncEngine.recomputeAllDerived();
      res.json({ ...cleared, metricsWritten: recomputed.metricsWritten });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to clear mock data." });
    }
  });
  app.post("/api/sync/run", async (req, res) => {
    const target = req.body?.target === "mock" ? "mock" : "live";
    if (syncInProgress) {
      res.status(429).json({ error: "A sync run is already in progress." });
      return;
    }
    const mode = req.body?.mode === "backfill" ? "backfill" : "incremental";
    const rawDays = Number(req.body?.days ?? (mode === "backfill" ? 28 : 7));
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(365, Math.floor(rawDays))) : 7;
    if (target === "mock") {
      if (!mockServer.isRunning()) {
        await mockServer.start();
      }
      syncInProgress = true;
      try {
        const mockVault = new AuthVault({
          apiKey: "mock_personal_api_key_local_dev",
          loopbackBaseUrl: mockServer.getUrl(),
          expiryTierDays: 90
        });
        const client = new GarminReadOnlyClient({
          vault: mockVault,
          pacingDelayMs: 0,
          backoff: { baseMs: 200, capMs: 1500, maxAttempts: 4 }
        });
        const result = await syncEngine.runSync(client, {
          mode,
          days,
          sourceOrigin: "garmin_mock",
          archiveToDisk: false
        });
        res.json({ ...result, target: "mock", mockState: mockServer.getState() });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : "Mock sync failed.",
          mockState: mockServer.getState()
        });
      } finally {
        syncInProgress = false;
      }
      return;
    }
    if (!vault.isConfigured()) {
      res.status(409).json({
        error: "GARMIN_PERSONAL_API_KEY is not configured in server environment secrets.",
        hint: "Use the Local Mock Garmin Server below to test end-to-end syncs, or set GARMIN_PERSONAL_API_KEY in Secrets for live data."
      });
      return;
    }
    syncInProgress = true;
    try {
      const client = new GarminReadOnlyClient({ vault });
      const result = await syncEngine.runSync(client, { mode, days, sourceOrigin: "garmin_api" });
      res.json({ ...result, target: "live" });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "Sync failed." });
    } finally {
      syncInProgress = false;
    }
  });
  app.post("/api/sync/recompute", (_req, res) => {
    try {
      const result = syncEngine.recomputeAllDerived();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Recompute failed." });
    }
  });
  app.post("/api/db/backup", (_req, res) => {
    try {
      const backup = store.createAtomicBackup(BACKUPS_DIR);
      res.json(backup);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Backup failed." });
    }
  });
  app.post("/api/tests/run", async (_req, res) => {
    try {
      const report = await runVerificationSuite();
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Verification suite failed." });
    }
  });
  if (process.env.NODE_ENV === "production") {
    const distDir = path3.resolve(process.cwd(), "dist");
    app.use(express2.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path3.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`GateWay server listening on http://0.0.0.0:${PORT} (WAL: ${store.getJournalMode()})`);
  });
}
startServer().catch((err) => {
  console.error("Failed to start GateWay server:", err);
  process.exit(1);
});
