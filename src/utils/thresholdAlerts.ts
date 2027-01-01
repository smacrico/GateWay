import type { SleepPoint } from '../components/SleepArchitectureChart';

export interface RestingHrPoint {
  date: string;
  restingHrBpm: number;
  baseline28dBpm: number | null;
  deltaBpm: number | null;
  sourceOrigin: string;
}

export interface ThresholdSettings {
  rhrEnabled: boolean;
  rhrSpikeDeltaBpm: number; // alert when RHR >= 28d baseline + delta
  rhrAbsoluteMaxBpm: number; // alert when RHR >= absolute ceiling
  sleepEnabled: boolean;
  minSleepNightHrs: number; // alert when single night < min hours
  maxSleepDebt7dHrs: number; // alert when 7d cumulative sleep debt >= max hours
  lookbackDays: 1 | 3 | 7;
}

export interface ThresholdAlert {
  id: string;
  kind: 'rhr_spike' | 'rhr_ceiling' | 'sleep_night' | 'sleep_debt';
  severity: 'warning' | 'critical';
  date: string;
  title: string;
  metricLabel: string;
  thresholdLabel: string;
  guidance: string;
}

export const THRESHOLD_STORAGE_KEY = 'gateway_threshold_alerts_v1';

export const DEFAULT_THRESHOLD_SETTINGS: ThresholdSettings = {
  rhrEnabled: true,
  rhrSpikeDeltaBpm: 5,
  rhrAbsoluteMaxBpm: 68,
  sleepEnabled: true,
  minSleepNightHrs: 6.5,
  maxSleepDebt7dHrs: 4.0,
  lookbackDays: 7,
};

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function loadThresholdSettings(): ThresholdSettings {
  try {
    const raw = window.localStorage.getItem(THRESHOLD_STORAGE_KEY);
    if (!raw) return DEFAULT_THRESHOLD_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ThresholdSettings>;
    const lookback =
      parsed.lookbackDays === 1 || parsed.lookbackDays === 3 || parsed.lookbackDays === 7
        ? parsed.lookbackDays
        : DEFAULT_THRESHOLD_SETTINGS.lookbackDays;
    return {
      rhrEnabled:
        typeof parsed.rhrEnabled === 'boolean'
          ? parsed.rhrEnabled
          : DEFAULT_THRESHOLD_SETTINGS.rhrEnabled,
      rhrSpikeDeltaBpm: clampNum(
        parsed.rhrSpikeDeltaBpm,
        2,
        15,
        DEFAULT_THRESHOLD_SETTINGS.rhrSpikeDeltaBpm
      ),
      rhrAbsoluteMaxBpm: clampNum(
        parsed.rhrAbsoluteMaxBpm,
        45,
        110,
        DEFAULT_THRESHOLD_SETTINGS.rhrAbsoluteMaxBpm
      ),
      sleepEnabled:
        typeof parsed.sleepEnabled === 'boolean'
          ? parsed.sleepEnabled
          : DEFAULT_THRESHOLD_SETTINGS.sleepEnabled,
      minSleepNightHrs: Number(
        clampNum(
          parsed.minSleepNightHrs,
          4,
          9,
          DEFAULT_THRESHOLD_SETTINGS.minSleepNightHrs
        ).toFixed(1)
      ),
      maxSleepDebt7dHrs: Number(
        clampNum(
          parsed.maxSleepDebt7dHrs,
          1,
          15,
          DEFAULT_THRESHOLD_SETTINGS.maxSleepDebt7dHrs
        ).toFixed(1)
      ),
      lookbackDays: lookback,
    };
  } catch {
    return DEFAULT_THRESHOLD_SETTINGS;
  }
}

export function saveThresholdSettings(settings: ThresholdSettings): void {
  try {
    window.localStorage.setItem(THRESHOLD_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function evaluateThresholdAlerts(
  rhr: RestingHrPoint[],
  sleep: SleepPoint[],
  settings: ThresholdSettings
): ThresholdAlert[] {
  const alerts: ThresholdAlert[] = [];

  if (settings.rhrEnabled && rhr.length > 0) {
    const windowRhr = rhr.slice(-settings.lookbackDays).reverse();
    for (const pt of windowRhr) {
      if (
        pt.deltaBpm !== null &&
        pt.baseline28dBpm !== null &&
        pt.deltaBpm >= settings.rhrSpikeDeltaBpm
      ) {
        const critical = pt.deltaBpm >= settings.rhrSpikeDeltaBpm + 3;
        alerts.push({
          id: `rhr_spike:${pt.date}`,
          kind: 'rhr_spike',
          severity: critical ? 'critical' : 'warning',
          date: pt.date,
          title: 'Abnormal resting HR spike',
          metricLabel: `${pt.restingHrBpm} bpm (+${pt.deltaBpm.toFixed(1)} vs ${pt.baseline28dBpm.toFixed(1)} baseline)`,
          thresholdLabel: `Threshold: >= +${settings.rhrSpikeDeltaBpm} bpm`,
          guidance:
            'Elevated morning RHR can reflect accumulated fatigue, dehydration, travel, or early illness. Consider reducing intensity.',
        });
      }
      if (pt.restingHrBpm >= settings.rhrAbsoluteMaxBpm) {
        const critical = pt.restingHrBpm >= settings.rhrAbsoluteMaxBpm + 5;
        alerts.push({
          id: `rhr_ceiling:${pt.date}`,
          kind: 'rhr_ceiling',
          severity: critical ? 'critical' : 'warning',
          date: pt.date,
          title: 'Resting HR above ceiling',
          metricLabel: `${pt.restingHrBpm} bpm`,
          thresholdLabel: `Ceiling: >= ${settings.rhrAbsoluteMaxBpm} bpm`,
          guidance: 'Absolute resting heart rate exceeded your configured upper limit.',
        });
      }
    }
  }

  if (settings.sleepEnabled && sleep.length > 0) {
    const windowSleep = sleep.slice(-settings.lookbackDays).reverse();
    for (const pt of windowSleep) {
      if (pt.durationHrs !== null && pt.durationHrs < settings.minSleepNightHrs) {
        const deficit = settings.minSleepNightHrs - pt.durationHrs;
        alerts.push({
          id: `sleep_night:${pt.date}`,
          kind: 'sleep_night',
          severity: deficit >= 1.25 ? 'critical' : 'warning',
          date: pt.date,
          title: 'Short sleep night warning',
          metricLabel: `${pt.durationHrs.toFixed(1)}h slept (-${deficit.toFixed(1)}h below target)`,
          thresholdLabel: `Minimum: ${settings.minSleepNightHrs.toFixed(1)}h`,
          guidance:
            'Prioritize an earlier wind-down window tonight and avoid late high-intensity efforts.',
        });
      }
      if (pt.debt7dHrs !== null && pt.debt7dHrs >= settings.maxSleepDebt7dHrs) {
        const over = pt.debt7dHrs - settings.maxSleepDebt7dHrs;
        alerts.push({
          id: `sleep_debt:${pt.date}`,
          kind: 'sleep_debt',
          severity: over >= 2.5 ? 'critical' : 'warning',
          date: pt.date,
          title: '7-day sleep deficit exceeded',
          metricLabel: `${pt.debt7dHrs.toFixed(1)}h rolling debt`,
          thresholdLabel: `Limit: >= ${settings.maxSleepDebt7dHrs.toFixed(1)}h`,
          guidance:
            'Cumulative sleep debt across observed nights has crossed your threshold; plan extra recovery sleep.',
        });
      }
    }
  }

  return alerts.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
}
