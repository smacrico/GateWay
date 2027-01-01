export type IsoDate = string;
export type IsoTimestamp = string;
export type GarminRegion = 'global' | 'cn';

export const REGION_HOSTS: Record<GarminRegion, string> = {
  global: 'personal.connectapi.garmin.com',
  cn: 'personal.connectapi.garmin.cn',
};

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export function addDaysIso(dateStr: IsoDate, deltaDays: number): IsoDate {
  const dt = new Date(`${dateStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function todayUtcIso(): IsoDate {
  return new Date().toISOString().slice(0, 10);
}

export function chunkDateRange(startDate: IsoDate, endDate: IsoDate, maxChunkDays: number): Array<{ start: IsoDate; end: IsoDate }> {
  const chunks: Array<{ start: IsoDate; end: IsoDate }> = [];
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

export interface AuthStatusView {
  configured: boolean;
  regionHost: string;
  keyFingerprintPrefix: string | null;
  keyExpiryTierDays: number | null;
  keyExpiresAtUtc: string | null;
  daysUntilExpiry: number | null;
  lastTokenExchangeAt: string | null;
  lastJwtExpUtc: string | null;
  status: 'unconfigured' | 'active' | 'expiring_soon' | 'expired' | 'revoked';
}

export interface RawApiEnvelope<T = unknown> {
  status: 200 | 404;
  data: T | null;
  rawText: string;
  contentSha256: string;
  byteLength: number;
  fetchedAtUtc: IsoTimestamp;
  endpointKey: string;
}

export interface RawBinaryEnvelope {
  status: 200 | 404;
  bytes: Uint8Array | null;
  zipSha256: string | null;
  byteLength: number;
  contentType: string | null;
  fetchedAtUtc: IsoTimestamp;
}

export interface DailySummaryRow {
  calendar_date: string;
  tz_offset_minutes: number | null;
  total_steps: number | null;
  total_distance_m: number | null;
  active_kcal: number | null;
  bmr_kcal: number | null;
  resting_hr_bpm: number | null;
  min_hr_bpm: number | null;
  max_hr_bpm: number | null;
  avg_stress_level: number | null;
  bb_charged: number | null;
  bb_drained: number | null;
  moderate_int_min: number | null;
  vigorous_int_min: number | null;
  wear_coverage_pct: number | null;
  source_origin: string;
  payload_id: number | null;
  updated_at_utc: string;
}

export interface SleepSessionRow {
  calendar_date: string;
  sleep_start_utc_ms: number | null;
  sleep_end_utc_ms: number | null;
  tz_offset_minutes: number | null;
  duration_sec: number | null;
  deep_sec: number | null;
  light_sec: number | null;
  rem_sec: number | null;
  awake_sec: number | null;
  sleep_score: number | null;
  avg_sleep_stress: number | null;
  avg_spo2: number | null;
  avg_respiration: number | null;
  source_origin: string;
  payload_id: number | null;
  updated_at_utc: string;
}

export interface HrvDailyRow {
  calendar_date: string;
  last_night_avg_ms: number | null;
  last_night_5m_hi_ms: number | null;
  weekly_avg_ms: number | null;
  baseline_low_ms: number | null;
  baseline_bal_low_ms: number | null;
  baseline_bal_hi_ms: number | null;
  garmin_status: string | null;
  source_origin: string;
  payload_id: number | null;
  updated_at_utc: string;
}

export interface ActivityRow {
  activity_id: number;
  start_time_utc: string;
  start_time_local: string;
  tz_offset_minutes: number | null;
  sport_type: string;
  name: string | null;
  distance_m: number | null;
  duration_sec: number | null;
  moving_duration_sec: number | null;
  avg_hr_bpm: number | null;
  max_hr_bpm: number | null;
  avg_speed_mps: number | null;
  elevation_gain_m: number | null;
  calories_kcal: number | null;
  aerobic_te: number | null;
  anaerobic_te: number | null;
  avg_cadence_spm: number | null;
  avg_power_w: number | null;
  device_serial: string | null;
  workout_id: number | null;
  has_fit_archive: number;
  source_origin: string;
  payload_id: number | null;
  updated_at_utc: string;
}

export interface WeightLogRow {
  ts_utc_ms: number;
  calendar_date: string;
  weight_grams: number;
  bmi: number | null;
  body_fat_pct: number | null;
  body_water_pct: number | null;
  muscle_mass_grams: number | null;
  bone_mass_grams: number | null;
  source_type: string | null;
  source_origin: string;
  payload_id: number | null;
}

export interface DerivedMetricRow {
  metric_key: string;
  entity_date: string;
  algorithm_version: string;
  value_num: number | null;
  confidence_label: 'high' | 'warm_up' | 'low_coverage' | 'cutover';
  inputs_json: string | null;
  computed_at_utc: string;
}
