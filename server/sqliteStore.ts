import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ActivityRow,
  AuthStatusView,
  DailySummaryRow,
  DerivedMetricRow,
  HrvDailyRow,
  SleepSessionRow,
  WeightLogRow,
} from './contracts.ts';

export class SqliteStore {
  readonly db: DatabaseSync;
  readonly dbPath: string;
  readonly isMemory: boolean;

  constructor(options: { dbPath: string; migrationSqlPath?: string }) {
    this.isMemory = options.dbPath === ':memory:';
    this.dbPath = this.isMemory ? ':memory:' : path.resolve(options.dbPath);

    if (!this.isMemory) {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }

    this.db = new DatabaseSync(this.dbPath);
    const migPath = options.migrationSqlPath ?? path.resolve(process.cwd(), 'schemas', 'migrations', '0001_init.sql');
    const sql = fs.readFileSync(migPath, 'utf8');
    // For :memory:, strip journal_mode=WAL warning gracefully while still running full DDL
    const effectiveSql = this.isMemory ? sql.replace('PRAGMA journal_mode = WAL;', '-- in-memory skip WAL') : sql;
    this.db.exec(effectiveSql);
    // Additive tables for subjective daily journaling & custom athlete targets (isolated from canonical Garmin rows)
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

  getJournalMode(): string {
    const row = this.db.prepare('PRAGMA journal_mode;').get() as { journal_mode?: string } | undefined;
    return row?.journal_mode ?? 'unknown';
  }

  getTableCounts(): Record<string, number> {
    const tables = [
      'auth_metadata',
      'sync_runs',
      'sync_watermarks',
      'raw_payloads',
      'fit_artifacts',
      'daily_summaries',
      'sleep_sessions',
      'hrv_daily',
      'body_battery_intervals',
      'activities',
      'activity_laps',
      'weight_logs',
      'nutrition_logs',
      'derived_metrics',
      'journal_entries',
      'athlete_targets',
      'quarantine_imports',
    ];
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const row = this.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number } | undefined;
      counts[table] = Number(row?.c ?? 0);
    }
    return counts;
  }

  upsertAuthMetadata(auth: AuthStatusView): void {
    if (!auth.configured || !auth.keyFingerprintPrefix) return;
    const now = new Date().toISOString();
    const mappedStatus: 'active' | 'expiring_soon' | 'expired' | 'revoked' =
      auth.status === 'unconfigured' ? 'active' : auth.status;
    this.db
      .prepare(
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
      )
      .run(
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

  startSyncRun(runId: string, mode: 'incremental' | 'backfill' | 'fit_parse' | 'recompute'): void {
    this.db
      .prepare(
        `INSERT INTO sync_runs (run_id, mode, started_at_utc, status, requests_made, rate_limit_hits, rows_upserted)
         VALUES (?, ?, ?, 'running', 0, 0, 0)`
      )
      .run(runId, mode, new Date().toISOString());
  }

  finishSyncRun(params: {
    runId: string;
    status: 'succeeded' | 'partial_failure' | 'failed';
    requestsMade: number;
    rateLimitHits: number;
    rowsUpserted: number;
    errorSummary: string | null;
  }): void {
    this.db
      .prepare(
        `UPDATE sync_runs
         SET finished_at_utc = ?, status = ?, requests_made = ?, rate_limit_hits = ?, rows_upserted = ?, error_summary = ?
         WHERE run_id = ?`
      )
      .run(
        new Date().toISOString(),
        params.status,
        params.requestsMade,
        params.rateLimitHits,
        params.rowsUpserted,
        params.errorSummary,
        params.runId
      );
  }

  getSyncRuns(limit = 20): unknown[] {
    return this.db
      .prepare(
        `SELECT run_id, mode, started_at_utc, finished_at_utc, status, requests_made, rate_limit_hits, rows_upserted, error_summary
         FROM sync_runs ORDER BY started_at_utc DESC LIMIT ?`
      )
      .all(Math.max(1, Math.min(100, limit)));
  }

  getWatermarks(): unknown[] {
    return this.db
      .prepare(
        `SELECT domain, scope, earliest_date, latest_date, last_cursor_utc, overlap_days, updated_at_utc
         FROM sync_watermarks ORDER BY domain, scope`
      )
      .all();
  }

  upsertWatermark(domain: string, latestDate: string, earliestDate?: string, overlapDays = 3): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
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
      )
      .run(domain, earliestDate ?? latestDate, latestDate, now, overlapDays, now);
  }

  getLatestWatermarkDate(domain: string): string | null {
    const row = this.db
      .prepare(`SELECT latest_date FROM sync_watermarks WHERE domain = ? AND scope = 'all'`)
      .get(domain) as { latest_date: string | null } | undefined;
    return row?.latest_date ?? null;
  }

  hasRawPayload(endpointKey: string, subjectKey: string, contentSha256: string): number | null {
    const row = this.db
      .prepare(
        `SELECT payload_id FROM raw_payloads WHERE endpoint_key = ? AND subject_key = ? AND content_sha256 = ?`
      )
      .get(endpointKey, subjectKey, contentSha256) as { payload_id: number } | undefined;
    return row?.payload_id ?? null;
  }

  insertRawPayload(params: {
    endpointKey: string;
    subjectKey: string;
    httpStatus: number;
    contentSha256: string;
    byteLength: number;
    storageRelpath: string;
    fetchedAtUtc: string;
    runId: string;
  }): { payloadId: number; inserted: boolean } {
    const existing = this.hasRawPayload(params.endpointKey, params.subjectKey, params.contentSha256);
    if (existing !== null) {
      return { payloadId: existing, inserted: false };
    }
    const res = this.db
      .prepare(
        `INSERT INTO raw_payloads (
          endpoint_key, subject_key, http_status, content_sha256,
          byte_length, storage_relpath, fetched_at_utc, run_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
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

  upsertDailySummary(row: DailySummaryRow): void {
    this.db
      .prepare(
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
      )
      .run(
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

  upsertSleepSession(row: SleepSessionRow): void {
    this.db
      .prepare(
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
      )
      .run(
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

  upsertHrvDaily(row: HrvDailyRow): void {
    this.db
      .prepare(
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
      )
      .run(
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

  upsertActivity(row: ActivityRow): void {
    this.db
      .prepare(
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
      )
      .run(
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

  upsertWeightLog(row: WeightLogRow): void {
    this.db
      .prepare(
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
      )
      .run(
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

  recordFitArtifact(params: {
    activityId: number;
    zipSha256: string;
    storageRelpath: string;
    byteLength: number;
    parseStatus: 'pending' | 'parsed' | 'unsupported_format' | 'failed';
    downloadedAt: string;
  }): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO fit_artifacts (
          activity_id, zip_sha256, storage_relpath, byte_length, parse_status, downloaded_at
        ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(params.activityId, params.zipSha256, params.storageRelpath, params.byteLength, params.parseStatus, params.downloadedAt);
  }

  replaceDerivedMetrics(rows: DerivedMetricRow[]): void {
    this.db.exec('BEGIN TRANSACTION;');
    try {
      this.db.exec('DELETE FROM derived_metrics;');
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
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  getReadinessOverview(days = 28): unknown[] {
    return this.db
      .prepare(
        `SELECT v.*, d.source_origin
         FROM v_daily_readiness_overview v
         LEFT JOIN daily_summaries d ON d.calendar_date = v.calendar_date
         ORDER BY v.calendar_date DESC LIMIT ?`
      )
      .all(Math.max(1, Math.min(365, days)));
  }

  getRecentActivities(limit = 20): unknown[] {
    return this.db
      .prepare(
        `SELECT activity_id, start_time_local, sport_type, name, distance_m, duration_sec, avg_hr_bpm, max_hr_bpm, elevation_gain_m, calories_kcal, aerobic_te, anaerobic_te, has_fit_archive, source_origin
         FROM activities ORDER BY start_time_utc DESC LIMIT ?`
      )
      .all(Math.max(1, Math.min(300, limit)));
  }

  getPmcSeries(days = 90): Array<{
    date: string;
    ctl: number;
    atl: number;
    tsb: number;
    load: number;
    confidence: string;
    dayIndex: number;
  }> {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db
      .prepare(
        `SELECT entity_date, metric_key, value_num, confidence_label, inputs_json
         FROM derived_metrics
         WHERE metric_key IN ('pmc_ctl', 'pmc_atl', 'pmc_tsb')
           AND algorithm_version = 'pmc-v1.0'
         ORDER BY entity_date ASC`
      )
      .all() as Array<{
        entity_date: string;
        metric_key: string;
        value_num: number | null;
        confidence_label: string | null;
        inputs_json: string | null;
      }>;

    const byDate = new Map<
      string,
      { date: string; ctl: number; atl: number; tsb: number; load: number; confidence: string; dayIndex: number }
    >();

    for (const r of rows) {
      let entry = byDate.get(r.entity_date);
      if (!entry) {
        entry = {
          date: r.entity_date,
          ctl: 0,
          atl: 0,
          tsb: 0,
          load: 0,
          confidence: r.confidence_label ?? 'warm_up',
          dayIndex: 0,
        };
        byDate.set(r.entity_date, entry);
      }
      if (r.metric_key === 'pmc_ctl') {
        entry.ctl = r.value_num ?? 0;
        entry.confidence = r.confidence_label ?? entry.confidence;
        if (r.inputs_json) {
          try {
            const parsed = JSON.parse(r.inputs_json) as { load?: number; dayIndex?: number };
            if (typeof parsed.load === 'number' && Number.isFinite(parsed.load)) {
              entry.load = Math.round(parsed.load * 10) / 10;
            }
            if (typeof parsed.dayIndex === 'number' && Number.isFinite(parsed.dayIndex)) {
              entry.dayIndex = parsed.dayIndex;
            }
          } catch {
            // ignore malformed inputs_json
          }
        }
      } else if (r.metric_key === 'pmc_atl') {
        entry.atl = r.value_num ?? 0;
      } else if (r.metric_key === 'pmc_tsb') {
        entry.tsb = r.value_num ?? 0;
      }
    }

    const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    return sorted.slice(-clampedDays);
  }

  upsertActivityLap(lap: {
    activity_id: number;
    lap_index: number;
    source_layer: 'fit' | 'api_splits';
    start_time_utc: string | null;
    distance_m: number | null;
    duration_sec: number | null;
    avg_speed_mps: number | null;
    avg_hr_bpm: number | null;
    max_hr_bpm: number | null;
    avg_cadence_spm: number | null;
    avg_power_w: number | null;
    elevation_gain_m: number | null;
    lap_trigger: string | null;
    intensity_type: string | null;
  }): void {
    this.db
      .prepare(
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
      )
      .run(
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

  getHrvSeries(days = 180): Array<{
    date: string;
    nightlyMs: number | null;
    high5mMs: number | null;
    avg7dMs: number | null;
    baselineLowMs: number | null;
    baselineBalLowMs: number | null;
    baselineBalHiMs: number | null;
    mean28Ms: number | null;
    sd28Ms: number | null;
    n28: number | null;
    zScore: number | null;
    garminStatus: string | null;
    confidence: string;
    sourceOrigin: string;
  }> {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db
      .prepare(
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
      )
      .all() as Array<{
        date: string;
        nightlyMs: number | null;
        high5mMs: number | null;
        avg7dMs: number | null;
        baselineLowMs: number | null;
        baselineBalLowMs: number | null;
        baselineBalHiMs: number | null;
        zScore: number | null;
        zInputsJson: string | null;
        garminStatus: string | null;
        confidence: string;
        sourceOrigin: string;
      }>;
    return rows.slice(-clampedDays).map((r) => {
      let mean28Ms: number | null = null;
      let sd28Ms: number | null = null;
      let n28: number | null = null;
      if (r.zInputsJson) {
        try {
          const parsed = JSON.parse(r.zInputsJson) as {
            mean28?: number;
            sd28?: number;
            n28?: number;
          };
          if (typeof parsed.mean28 === 'number' && Number.isFinite(parsed.mean28)) {
            mean28Ms = parsed.mean28;
          }
          if (typeof parsed.sd28 === 'number' && Number.isFinite(parsed.sd28)) {
            sd28Ms = parsed.sd28;
          }
          if (typeof parsed.n28 === 'number' && Number.isFinite(parsed.n28)) {
            n28 = parsed.n28;
          }
        } catch {
          // ignore malformed inputs_json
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
        sourceOrigin: r.sourceOrigin,
      };
    });
  }

  getSleepSeries(days = 180): Array<{
    date: string;
    durationHrs: number | null;
    deepHrs: number;
    lightHrs: number;
    remHrs: number;
    awakeHrs: number;
    sleepScore: number | null;
    avgSpo2: number | null;
    debt7dHrs: number | null;
    confidence: string;
    sourceOrigin: string;
  }> {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db
      .prepare(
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
      )
      .all() as Array<{
        date: string;
        durationSec: number | null;
        deepSec: number | null;
        lightSec: number | null;
        remSec: number | null;
        awakeSec: number | null;
        sleepScore: number | null;
        avgSpo2: number | null;
        debt7dMin: number | null;
        confidence: string;
        sourceOrigin: string;
      }>;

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
      sourceOrigin: r.sourceOrigin,
    }));
    return mapped.slice(-clampedDays);
  }

  getWeightSeries(days = 180): Array<{
    date: string;
    weightKg: number;
    ewmaKg: number | null;
    bmi: number | null;
    bodyFatPct: number | null;
    confidence: string;
    sourceOrigin: string;
  }> {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db
      .prepare(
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
      )
      .all() as Array<{
        date: string;
        weightGrams: number;
        ewmaKg: number | null;
        bmi: number | null;
        bodyFatPct: number | null;
        confidence: string;
        sourceOrigin: string;
      }>;

    return rows
      .map((r) => ({
        date: r.date,
        weightKg: Number((r.weightGrams / 1000).toFixed(2)),
        ewmaKg: r.ewmaKg,
        bmi: r.bmi,
        bodyFatPct: r.bodyFatPct,
        confidence: r.confidence,
        sourceOrigin: r.sourceOrigin,
      }))
      .slice(-clampedDays);
  }

  getActivityDetail(activityId: number): {
    activity: Record<string, unknown> | null;
    laps: Array<{
      lap_index: number;
      source_layer: string;
      distance_m: number | null;
      duration_sec: number | null;
      avg_speed_mps: number | null;
      avg_hr_bpm: number | null;
      max_hr_bpm: number | null;
      avg_cadence_spm: number | null;
      avg_power_w: number | null;
      elevation_gain_m: number | null;
      intensity_type: string | null;
    }>;
  } {
    const activity = (this.db
      .prepare(`SELECT * FROM activities WHERE activity_id = ?`)
      .get(activityId) ?? null) as Record<string, unknown> | null;

    if (!activity) return { activity: null, laps: [] };

    const laps = this.db
      .prepare(
        `SELECT lap_index, source_layer, distance_m, duration_sec, avg_speed_mps,
                avg_hr_bpm, max_hr_bpm, avg_cadence_spm, avg_power_w, elevation_gain_m, intensity_type
         FROM activity_laps
         WHERE activity_id = ?
         ORDER BY lap_index ASC`
      )
      .all(activityId) as Array<{
      lap_index: number;
      source_layer: string;
      distance_m: number | null;
      duration_sec: number | null;
      avg_speed_mps: number | null;
      avg_hr_bpm: number | null;
      max_hr_bpm: number | null;
      avg_cadence_spm: number | null;
      avg_power_w: number | null;
      elevation_gain_m: number | null;
      intensity_type: string | null;
    }>;

    return { activity, laps };
  }

  getStrainRecoverySeries(days = 180): Array<{
    date: string;
    strainScore: number | null;
    recoveryScore: number | null;
    balance: number | null;
    confidence: string;
    stateLabel: string;
    activityTss: number;
    stressLoadBump: number;
    effectiveLoad: number;
    workoutLoadSharePct: number;
    passiveStressSharePct: number;
    stressLevel: number | null;
    hrvMs: number | null;
    hrvZ: number | null;
    hrvSource: string | null;
    hrvComponent: number | null;
    hrvWeightPct: number;
    sleepHrs: number | null;
    sleepScoreRaw: number | null;
    sleepDeficitMin: number | null;
    sleepDebt7dHrs: number | null;
    sleepComponent: number | null;
    sleepWeightPct: number;
    stressComponent: number | null;
    stressWeightPct: number;
  }> {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db
      .prepare(
        `SELECT entity_date, metric_key, value_num, confidence_label, inputs_json
         FROM derived_metrics
         WHERE metric_key IN ('strain_score', 'recovery_score', 'strain_recovery_balance')
           AND algorithm_version = 'strain-recovery-v1.0'
         ORDER BY entity_date ASC`
      )
      .all() as Array<{
      entity_date: string;
      metric_key: string;
      value_num: number | null;
      confidence_label: string | null;
      inputs_json: string | null;
    }>;

    const num = (v: unknown): number | null =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;

    const byDate = new Map<
      string,
      {
        date: string;
        strainScore: number | null;
        recoveryScore: number | null;
        balance: number | null;
        confidence: string;
        stateLabel: string;
        activityTss: number;
        stressLoadBump: number;
        effectiveLoad: number;
        workoutLoadSharePct: number;
        passiveStressSharePct: number;
        stressLevel: number | null;
        hrvMs: number | null;
        hrvZ: number | null;
        hrvSource: string | null;
        hrvComponent: number | null;
        hrvWeightPct: number;
        sleepHrs: number | null;
        sleepScoreRaw: number | null;
        sleepDeficitMin: number | null;
        sleepDebt7dHrs: number | null;
        sleepComponent: number | null;
        sleepWeightPct: number;
        stressComponent: number | null;
        stressWeightPct: number;
      }
    >();

    for (const r of rows) {
      let entry = byDate.get(r.entity_date);
      if (!entry) {
        entry = {
          date: r.entity_date,
          strainScore: null,
          recoveryScore: null,
          balance: null,
          confidence: r.confidence_label ?? 'warm_up',
          stateLabel: 'insufficient_data',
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
          stressWeightPct: 0,
        };
        if (r.inputs_json) {
          try {
            const p = JSON.parse(r.inputs_json) as Record<string, unknown>;
            const tss = num(p.activityTss) ?? 0;
            const stress = num(p.stressLevel);
            const fallbackBump = stress !== null ? Number((Math.max(0, stress - 20) * 0.35).toFixed(1)) : 0;
            const bump = num(p.stressLoadBump) ?? fallbackBump;
            const eff = num(p.effectiveLoad) ?? Number((tss + bump).toFixed(1));
            entry.activityTss = tss;
            entry.stressLoadBump = bump;
            entry.effectiveLoad = eff;
            entry.workoutLoadSharePct =
              num(p.workoutLoadSharePct) ?? (eff > 0 ? Number(((tss / eff) * 100).toFixed(1)) : 0);
            entry.passiveStressSharePct =
              num(p.passiveStressSharePct) ?? (eff > 0 ? Number(((bump / eff) * 100).toFixed(1)) : 0);
            entry.stressLevel = stress;
            entry.hrvMs = num(p.hrvMs);
            entry.hrvZ = num(p.hrvZ);
            entry.hrvSource = typeof p.hrvSource === 'string' ? p.hrvSource : null;
            entry.hrvComponent = num(p.hrvComponent);
            entry.sleepHrs = num(p.sleepHrs);
            entry.sleepScoreRaw = num(p.sleepScoreRaw);
            entry.sleepDeficitMin =
              num(p.sleepDeficitMin) ??
              (entry.sleepHrs !== null ? Math.round(Math.max(0, (7.5 - entry.sleepHrs) * 60)) : null);
            entry.sleepDebt7dHrs = num(p.sleepDebt7dHrs);
            entry.sleepComponent = num(p.sleepComponent);
            entry.stressComponent = num(p.stressComponent);
            entry.stateLabel = typeof p.stateLabel === 'string' ? p.stateLabel : 'insufficient_data';

            // Recompute normalized recovery weights cleanly if reading legacy inputs_json
            const rawW =
              (entry.hrvComponent !== null ? 0.55 : 0) +
              (entry.sleepComponent !== null ? 0.3 : 0) +
              (entry.stressComponent !== null ? 0.15 : 0);
            entry.hrvWeightPct =
              num(p.hrvWeightPct) ??
              (rawW > 0 && entry.hrvComponent !== null ? Number(((0.55 / rawW) * 100).toFixed(1)) : 0);
            entry.sleepWeightPct =
              num(p.sleepWeightPct) ??
              (rawW > 0 && entry.sleepComponent !== null ? Number(((0.3 / rawW) * 100).toFixed(1)) : 0);
            entry.stressWeightPct =
              num(p.stressWeightPct) ??
              (rawW > 0 && entry.stressComponent !== null ? Number(((0.15 / rawW) * 100).toFixed(1)) : 0);
          } catch {
            // ignore malformed JSON
          }
        }
        byDate.set(r.entity_date, entry);
      }

      if (r.metric_key === 'strain_score') entry.strainScore = r.value_num;
      else if (r.metric_key === 'recovery_score') entry.recoveryScore = r.value_num;
      else if (r.metric_key === 'strain_recovery_balance') entry.balance = r.value_num;
      entry.confidence = r.confidence_label ?? entry.confidence;
    }

    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-clampedDays);
  }

  getTrainingReadinessSeries(days = 180): Array<{
    date: string;
    score: number;
    tier: string;
    limiter: string | null;
    confidence: string;
    factorsPresent: number;
    sleepFactor: number | null;
    recoveryFactor: number | null;
    loadFactor: number | null;
    stressFactor: number | null;
    sleepHrs: number | null;
    sleepScoreRaw: number | null;
    sleepDebt7dHrs: number | null;
    hrvMs: number | null;
    hrvZ: number | null;
    hrvSource: string | null;
    pmcCtl: number | null;
    pmcAtl: number | null;
    pmcTsb: number | null;
    acwr: number | null;
    stressToday: number | null;
    stress3dAvg: number | null;
  }> {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db
      .prepare(
        `SELECT entity_date, value_num, confidence_label, inputs_json
         FROM derived_metrics
         WHERE metric_key = 'training_readiness_score'
           AND algorithm_version = 'training-readiness-v1.0'
         ORDER BY entity_date ASC`
      )
      .all() as Array<{
      entity_date: string;
      value_num: number | null;
      confidence_label: string | null;
      inputs_json: string | null;
    }>;

    const out = rows
      .filter((r) => r.value_num !== null && Number.isFinite(r.value_num))
      .map((r) => {
        let parsed: Record<string, unknown> = {};
        if (r.inputs_json) {
          try {
            parsed = JSON.parse(r.inputs_json) as Record<string, unknown>;
          } catch {
            parsed = {};
          }
        }
        const numOrNull = (v: unknown): number | null =>
          typeof v === 'number' && Number.isFinite(v) ? v : null;
        return {
          date: r.entity_date,
          score: r.value_num as number,
          tier: typeof parsed.tier === 'string' ? parsed.tier : 'moderate',
          limiter: typeof parsed.limiter === 'string' ? parsed.limiter : null,
          confidence: r.confidence_label ?? 'warm_up',
          factorsPresent: typeof parsed.factorsPresent === 'number' ? parsed.factorsPresent : 0,
          sleepFactor: numOrNull(parsed.sleepFactor),
          recoveryFactor: numOrNull(parsed.recoveryFactor),
          loadFactor: numOrNull(parsed.loadFactor),
          stressFactor: numOrNull(parsed.stressFactor),
          sleepHrs: numOrNull(parsed.sleepHrs),
          sleepScoreRaw: numOrNull(parsed.sleepScoreRaw),
          sleepDebt7dHrs: numOrNull(parsed.sleepDebt7dHrs),
          hrvMs: numOrNull(parsed.hrvMs),
          hrvZ: numOrNull(parsed.hrvZ),
          hrvSource: typeof parsed.hrvSource === 'string' ? parsed.hrvSource : null,
          pmcCtl: numOrNull(parsed.pmcCtl),
          pmcAtl: numOrNull(parsed.pmcAtl),
          pmcTsb: numOrNull(parsed.pmcTsb),
          acwr: numOrNull(parsed.acwr),
          stressToday: numOrNull(parsed.stressToday),
          stress3dAvg: numOrNull(parsed.stress3dAvg),
        };
      });

    return out.slice(-clampedDays);
  }

  getRestingHrSeries(days = 180): Array<{
    date: string;
    restingHrBpm: number;
    baseline28dBpm: number | null;
    deltaBpm: number | null;
    sourceOrigin: string;
  }> {
    const clampedDays = Math.max(7, Math.min(365, Math.floor(days)));
    const rows = this.db
      .prepare(
        `SELECT calendar_date AS date, resting_hr_bpm AS restingHrBpm, source_origin AS sourceOrigin
         FROM daily_summaries
         WHERE resting_hr_bpm IS NOT NULL AND resting_hr_bpm > 0
         ORDER BY calendar_date ASC`
      )
      .all() as Array<{ date: string; restingHrBpm: number; sourceOrigin: string }>;

    const out = rows.map((row, idx) => {
      // Compare each day against up to 28 strictly prior observed days (never include spike itself in baseline)
      const priorWindow = rows.slice(Math.max(0, idx - 28), idx).map((r) => r.restingHrBpm);
      const baseline =
        priorWindow.length >= 7
          ? Number((priorWindow.reduce((sum, v) => sum + v, 0) / priorWindow.length).toFixed(1))
          : null;
      const delta = baseline !== null ? Number((row.restingHrBpm - baseline).toFixed(1)) : null;
      return {
        date: row.date,
        restingHrBpm: row.restingHrBpm,
        baseline28dBpm: baseline,
        deltaBpm: delta,
        sourceOrigin: row.sourceOrigin,
      };
    });

    return out.slice(-clampedDays);
  }

  getJournalEntries(days = 180): Array<{
    calendar_date: string;
    tags: string[];
    note: string;
    mood_score: number | null;
    soreness_score: number | null;
    updated_at_utc: string;
  }> {
    const clamped = Math.max(1, Math.min(730, Math.floor(days)));
    const rows = this.db
      .prepare(
        `SELECT calendar_date, tags_json, note, mood_score, soreness_score, updated_at_utc
         FROM journal_entries
         ORDER BY calendar_date DESC
         LIMIT ?`
      )
      .all(clamped) as Array<{
        calendar_date: string;
        tags_json: string;
        note: string;
        mood_score: number | null;
        soreness_score: number | null;
        updated_at_utc: string;
      }>;
    return rows
      .map((r) => {
        let tags: string[] = [];
        try {
          const parsed = JSON.parse(r.tags_json) as unknown;
          if (Array.isArray(parsed)) {
            tags = parsed.filter((t): t is string => typeof t === 'string');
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
          updated_at_utc: r.updated_at_utc,
        };
      })
      .reverse();
  }

  upsertJournalEntry(input: {
    calendar_date: string;
    tags: string[];
    note: string;
    mood_score: number | null;
    soreness_score: number | null;
  }): {
    calendar_date: string;
    tags: string[];
    note: string;
    mood_score: number | null;
    soreness_score: number | null;
    updated_at_utc: string;
  } {
    const now = new Date().toISOString();
    const cleanTags = Array.from(new Set(input.tags.map((t) => t.trim()).filter(Boolean))).slice(0, 12);
    const cleanNote = input.note.slice(0, 2000);
    this.db
      .prepare(
        `INSERT INTO journal_entries (calendar_date, tags_json, note, mood_score, soreness_score, updated_at_utc)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(calendar_date) DO UPDATE SET
           tags_json = excluded.tags_json,
           note = excluded.note,
           mood_score = excluded.mood_score,
           soreness_score = excluded.soreness_score,
           updated_at_utc = excluded.updated_at_utc`
      )
      .run(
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
      updated_at_utc: now,
    };
  }

  deleteJournalEntry(date: string): { deleted: boolean } {
    const res = this.db.prepare(`DELETE FROM journal_entries WHERE calendar_date = ?`).run(date);
    return { deleted: Number(res.changes ?? 0) > 0 };
  }

  getAthleteTargets(): {
    sleep_goal_hrs: number;
    weekly_hours_target: number;
    weekly_distance_km_target: number;
    weight_goal_kg: number;
    resting_hr_baseline_bpm: number | null;
    max_hr_bpm: number;
    updated_at_utc: string;
  } {
    const row = this.db
      .prepare(
        `SELECT sleep_goal_hrs, weekly_hours_target, weekly_distance_km_target, weight_goal_kg, resting_hr_baseline_bpm, max_hr_bpm, updated_at_utc
         FROM athlete_targets
         WHERE id = 1`
      )
      .get() as
      | {
          sleep_goal_hrs: number;
          weekly_hours_target: number;
          weekly_distance_km_target: number;
          weight_goal_kg: number;
          resting_hr_baseline_bpm: number | null;
          max_hr_bpm: number;
          updated_at_utc: string;
        }
      | undefined;
    if (row) return row;
    return {
      sleep_goal_hrs: 7.5,
      weekly_hours_target: 7.0,
      weekly_distance_km_target: 45.0,
      weight_goal_kg: 70.5,
      resting_hr_baseline_bpm: null,
      max_hr_bpm: 188,
      updated_at_utc: new Date().toISOString(),
    };
  }

  upsertAthleteTargets(input: {
    sleep_goal_hrs: number;
    weekly_hours_target: number;
    weekly_distance_km_target: number;
    weight_goal_kg: number;
    resting_hr_baseline_bpm: number | null;
    max_hr_bpm: number;
  }): {
    sleep_goal_hrs: number;
    weekly_hours_target: number;
    weekly_distance_km_target: number;
    weight_goal_kg: number;
    resting_hr_baseline_bpm: number | null;
    max_hr_bpm: number;
    updated_at_utc: string;
  } {
    const now = new Date().toISOString();
    this.db
      .prepare(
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
      )
      .run(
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

  listQuarantineImports(): Array<{
    id: number;
    filename: string;
    file_kind: 'csv' | 'fit' | 'zip';
    content_sha256: string;
    byte_length: number;
    storage_relpath: string;
    magic_valid: boolean;
    summary: Record<string, unknown>;
    status: 'staged' | 'approved_archive' | 'rejected';
    notes: string;
    created_at_utc: string;
    updated_at_utc: string;
  }> {
    const rows = this.db
      .prepare(
        `SELECT id, filename, file_kind, content_sha256, byte_length, storage_relpath,
                magic_valid, summary_json, status, notes, created_at_utc, updated_at_utc
         FROM quarantine_imports
         ORDER BY created_at_utc DESC, id DESC
         LIMIT 200`
      )
      .all() as Array<{
      id: number;
      filename: string;
      file_kind: 'csv' | 'fit' | 'zip';
      content_sha256: string;
      byte_length: number;
      storage_relpath: string;
      magic_valid: number;
      summary_json: string;
      status: 'staged' | 'approved_archive' | 'rejected';
      notes: string;
      created_at_utc: string;
      updated_at_utc: string;
    }>;

    return rows.map((r) => {
      let summary: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(r.summary_json) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          summary = parsed as Record<string, unknown>;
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
        updated_at_utc: r.updated_at_utc,
      };
    });
  }

  getQuarantineImportById(id: number): {
    id: number;
    filename: string;
    file_kind: 'csv' | 'fit' | 'zip';
    content_sha256: string;
    byte_length: number;
    storage_relpath: string;
    magic_valid: boolean;
    summary: Record<string, unknown>;
    status: 'staged' | 'approved_archive' | 'rejected';
    notes: string;
    created_at_utc: string;
    updated_at_utc: string;
  } | null {
    const row = this.db
      .prepare(
        `SELECT id, filename, file_kind, content_sha256, byte_length, storage_relpath,
                magic_valid, summary_json, status, notes, created_at_utc, updated_at_utc
         FROM quarantine_imports
         WHERE id = ?`
      )
      .get(id) as
      | {
          id: number;
          filename: string;
          file_kind: 'csv' | 'fit' | 'zip';
          content_sha256: string;
          byte_length: number;
          storage_relpath: string;
          magic_valid: number;
          summary_json: string;
          status: 'staged' | 'approved_archive' | 'rejected';
          notes: string;
          created_at_utc: string;
          updated_at_utc: string;
        }
      | undefined;
    if (!row) return null;
    let summary: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(row.summary_json) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        summary = parsed as Record<string, unknown>;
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
      updated_at_utc: row.updated_at_utc,
    };
  }

  getQuarantineImportBySha256(sha256: string): { id: number; filename: string; status: string } | null {
    const row = this.db
      .prepare(`SELECT id, filename, status FROM quarantine_imports WHERE content_sha256 = ?`)
      .get(sha256) as { id: number; filename: string; status: string } | undefined;
    return row ?? null;
  }

  insertQuarantineImport(input: {
    filename: string;
    file_kind: 'csv' | 'fit' | 'zip';
    content_sha256: string;
    byte_length: number;
    storage_relpath: string;
    magic_valid: boolean;
    summary: Record<string, unknown>;
    notes?: string;
  }) {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO quarantine_imports (
          filename, file_kind, content_sha256, byte_length, storage_relpath,
          magic_valid, summary_json, status, notes, created_at_utc, updated_at_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'staged', ?, ?, ?)`
      )
      .run(
        input.filename.slice(0, 120),
        input.file_kind,
        input.content_sha256,
        input.byte_length,
        input.storage_relpath,
        input.magic_valid ? 1 : 0,
        JSON.stringify(input.summary ?? {}),
        (input.notes ?? '').slice(0, 500),
        now,
        now
      );
    const id = Number(res.lastInsertRowid);
    return this.getQuarantineImportById(id)!;
  }

  updateQuarantineImportStatus(
    id: number,
    status: 'staged' | 'approved_archive' | 'rejected',
    notes?: string
  ) {
    const existing = this.getQuarantineImportById(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const nextNotes = notes !== undefined ? notes.trim().slice(0, 500) : existing.notes;
    this.db
      .prepare(
        `UPDATE quarantine_imports
         SET status = ?, notes = ?, updated_at_utc = ?
         WHERE id = ?`
      )
      .run(status, nextNotes, now, id);
    return this.getQuarantineImportById(id);
  }

  deleteQuarantineImport(id: number): { deleted: boolean; storage_relpath: string | null } {
    const existing = this.getQuarantineImportById(id);
    if (!existing) return { deleted: false, storage_relpath: null };
    const res = this.db.prepare(`DELETE FROM quarantine_imports WHERE id = ?`).run(id);
    return {
      deleted: Number(res.changes ?? 0) > 0,
      storage_relpath: existing.storage_relpath,
    };
  }

  getExportDataset(dataset: string): Array<Record<string, unknown>> {
    switch (dataset) {
      case 'readiness':
        return this.getReadinessOverview(365) as Array<Record<string, unknown>>;
      case 'training_readiness':
        return this.getTrainingReadinessSeries(365) as unknown as Array<Record<string, unknown>>;
      case 'hrv':
        return this.getHrvSeries(365) as unknown as Array<Record<string, unknown>>;
      case 'sleep':
        return this.getSleepSeries(365) as unknown as Array<Record<string, unknown>>;
      case 'weight':
        return this.getWeightSeries(365) as unknown as Array<Record<string, unknown>>;
      case 'pmc':
        return this.getPmcSeries(365) as unknown as Array<Record<string, unknown>>;
      case 'strain_recovery':
        return this.getStrainRecoverySeries(365) as unknown as Array<Record<string, unknown>>;
      case 'journal':
        return this.getJournalEntries(365) as unknown as Array<Record<string, unknown>>;
      case 'activities':
        return this.db
          .prepare(`SELECT * FROM activities ORDER BY start_time_utc DESC LIMIT 500`)
          .all() as Array<Record<string, unknown>>;
      default:
        throw new Error(`Unsupported export dataset: ${dataset}`);
    }
  }

  clearMockData(): { deletedRows: number } {
    let deleted = 0;
    this.db.exec('BEGIN TRANSACTION;');
    try {
      const tables = ['daily_summaries', 'sleep_sessions', 'hrv_daily', 'activities', 'weight_logs', 'nutrition_logs'];
      for (const tbl of tables) {
        const res = this.db.prepare(`DELETE FROM ${tbl} WHERE source_origin = 'garmin_mock'`).run();
        deleted += Number(res.changes ?? 0);
      }
      // Clean raw mock payload tombstones/entries not referenced anymore
      this.db
        .prepare(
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
        )
        .run();
      this.db.exec('COMMIT;');
      return { deletedRows: deleted };
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  createAtomicBackup(backupsDir: string): { filename: string; bytes: number; createdAtUtc: string } {
    if (this.isMemory) {
      throw new Error('Cannot create disk backup for in-memory database.');
    }
    const resolvedDir = path.resolve(backupsDir);
    fs.mkdirSync(resolvedDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `gateway_${stamp}.sqlite`;
    const targetPath = path.resolve(resolvedDir, filename);
    if (!targetPath.startsWith(resolvedDir + path.sep)) {
      throw new Error('Backup target escaped backups directory.');
    }
    this.db.prepare('VACUUM INTO ?').run(targetPath);
    const stat = fs.statSync(targetPath);
    return { filename, bytes: stat.size, createdAtUtc: new Date().toISOString() };
  }

  close(): void {
    this.db.close();
  }
}
