-- GateWay SQLite Schema (0001_init.sql)
-- Engine: SQLite 3.45+ (Node 22 node:sqlite compatible) | Mode: WAL

PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA temp_store = MEMORY;

CREATE TABLE IF NOT EXISTS auth_metadata (
  id                     INTEGER PRIMARY KEY CHECK (id = 1),
  region_host            TEXT NOT NULL DEFAULT 'personal.connectapi.garmin.com',
  key_fingerprint_prefix TEXT NOT NULL,
  key_expiry_tier_days   INTEGER NOT NULL CHECK (key_expiry_tier_days IN (30, 90, 180, 365)),
  key_issued_at_utc      TEXT NOT NULL,
  key_expires_at_utc     TEXT NOT NULL,
  last_token_exchange_at TEXT,
  last_jwt_exp_utc       TEXT,
  status                 TEXT NOT NULL CHECK (status IN ('active', 'expiring_soon', 'expired', 'revoked')),
  updated_at_utc         TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sync_runs (
  run_id           TEXT PRIMARY KEY,
  mode             TEXT NOT NULL CHECK (mode IN ('incremental', 'backfill', 'fit_parse', 'recompute')),
  started_at_utc   TEXT NOT NULL,
  finished_at_utc  TEXT,
  status           TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'partial_failure', 'failed')),
  requests_made    INTEGER NOT NULL DEFAULT 0,
  rate_limit_hits  INTEGER NOT NULL DEFAULT 0,
  rows_upserted    INTEGER NOT NULL DEFAULT 0,
  error_summary    TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS sync_watermarks (
  domain            TEXT NOT NULL,
  scope             TEXT NOT NULL DEFAULT 'all',
  earliest_date     TEXT,
  latest_date       TEXT,
  last_cursor_utc   TEXT,
  overlap_days      INTEGER NOT NULL DEFAULT 3,
  updated_at_utc    TEXT NOT NULL,
  PRIMARY KEY (domain, scope)
) STRICT;

CREATE TABLE IF NOT EXISTS raw_payloads (
  payload_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint_key     TEXT NOT NULL,
  subject_key      TEXT NOT NULL,
  http_status      INTEGER NOT NULL,
  content_sha256   TEXT NOT NULL,
  byte_length      INTEGER NOT NULL,
  storage_relpath  TEXT NOT NULL,
  fetched_at_utc   TEXT NOT NULL,
  run_id           TEXT REFERENCES sync_runs(run_id),
  UNIQUE (endpoint_key, subject_key, content_sha256)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_raw_payloads_lookup
  ON raw_payloads (endpoint_key, subject_key, fetched_at_utc DESC);

CREATE TABLE IF NOT EXISTS fit_artifacts (
  artifact_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id      INTEGER NOT NULL,
  zip_sha256       TEXT NOT NULL,
  fit_sha256       TEXT,
  storage_relpath  TEXT NOT NULL,
  byte_length      INTEGER NOT NULL,
  device_serial    TEXT,
  device_product   TEXT,
  software_version TEXT,
  parse_status     TEXT NOT NULL CHECK (parse_status IN ('pending', 'parsed', 'unsupported_format', 'failed')),
  parser_version   TEXT,
  downloaded_at    TEXT NOT NULL,
  parsed_at_utc    TEXT,
  UNIQUE (activity_id, zip_sha256)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_fit_pending ON fit_artifacts (parse_status) WHERE parse_status = 'pending';

CREATE TABLE IF NOT EXISTS daily_summaries (
  calendar_date        TEXT PRIMARY KEY,
  tz_offset_minutes    INTEGER,
  total_steps          INTEGER,
  total_distance_m     REAL,
  active_kcal          REAL,
  bmr_kcal             REAL,
  resting_hr_bpm       INTEGER,
  min_hr_bpm           INTEGER,
  max_hr_bpm           INTEGER,
  avg_stress_level     INTEGER,
  bb_charged           INTEGER,
  bb_drained           INTEGER,
  moderate_int_min     INTEGER,
  vigorous_int_min     INTEGER,
  wear_coverage_pct    REAL,
  source_origin        TEXT NOT NULL DEFAULT 'garmin_api',
  payload_id           INTEGER REFERENCES raw_payloads(payload_id),
  updated_at_utc       TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sleep_sessions (
  calendar_date        TEXT PRIMARY KEY,
  sleep_start_utc_ms   INTEGER,
  sleep_end_utc_ms     INTEGER,
  tz_offset_minutes    INTEGER,
  duration_sec         INTEGER,
  deep_sec             INTEGER,
  light_sec            INTEGER,
  rem_sec              INTEGER,
  awake_sec            INTEGER,
  sleep_score          INTEGER,
  avg_sleep_stress     REAL,
  avg_spo2             REAL,
  avg_respiration      REAL,
  source_origin        TEXT NOT NULL DEFAULT 'garmin_api',
  payload_id           INTEGER REFERENCES raw_payloads(payload_id),
  updated_at_utc       TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS hrv_daily (
  calendar_date        TEXT PRIMARY KEY,
  last_night_avg_ms    REAL,
  last_night_5m_hi_ms  REAL,
  weekly_avg_ms        REAL,
  baseline_low_ms      REAL,
  baseline_bal_low_ms  REAL,
  baseline_bal_hi_ms   REAL,
  garmin_status        TEXT,
  source_origin        TEXT NOT NULL DEFAULT 'garmin_api',
  payload_id           INTEGER REFERENCES raw_payloads(payload_id),
  updated_at_utc       TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS body_battery_intervals (
  ts_utc_ms            INTEGER PRIMARY KEY,
  calendar_date        TEXT NOT NULL,
  level                INTEGER CHECK (level IS NULL OR (level BETWEEN 0 AND 100)),
  stress_level         INTEGER,
  source_origin        TEXT NOT NULL DEFAULT 'garmin_api'
) STRICT;

CREATE INDEX IF NOT EXISTS idx_bb_date ON body_battery_intervals (calendar_date, ts_utc_ms);

CREATE TABLE IF NOT EXISTS activities (
  activity_id          INTEGER PRIMARY KEY,
  start_time_utc       TEXT NOT NULL,
  start_time_local     TEXT NOT NULL,
  tz_offset_minutes    INTEGER,
  sport_type           TEXT NOT NULL,
  name                 TEXT,
  distance_m           REAL,
  duration_sec         REAL,
  moving_duration_sec  REAL,
  avg_hr_bpm           INTEGER,
  max_hr_bpm           INTEGER,
  avg_speed_mps        REAL,
  elevation_gain_m     REAL,
  calories_kcal        REAL,
  aerobic_te           REAL,
  anaerobic_te         REAL,
  avg_cadence_spm      REAL,
  avg_power_w          REAL,
  device_serial        TEXT,
  workout_id           INTEGER,
  has_fit_archive      INTEGER NOT NULL DEFAULT 0,
  source_origin        TEXT NOT NULL DEFAULT 'garmin_api',
  payload_id           INTEGER REFERENCES raw_payloads(payload_id),
  updated_at_utc       TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_activities_start ON activities (start_time_utc DESC);
CREATE INDEX IF NOT EXISTS idx_activities_sport ON activities (sport_type, start_time_utc DESC);

CREATE TABLE IF NOT EXISTS activity_laps (
  activity_id          INTEGER NOT NULL REFERENCES activities(activity_id) ON DELETE CASCADE,
  lap_index            INTEGER NOT NULL,
  source_layer         TEXT NOT NULL CHECK (source_layer IN ('fit', 'api_splits')),
  start_time_utc       TEXT,
  distance_m           REAL,
  duration_sec         REAL,
  avg_speed_mps        REAL,
  avg_hr_bpm           INTEGER,
  max_hr_bpm           INTEGER,
  avg_cadence_spm      REAL,
  avg_power_w          REAL,
  elevation_gain_m     REAL,
  lap_trigger          TEXT,
  intensity_type       TEXT,
  PRIMARY KEY (activity_id, lap_index, source_layer)
) STRICT;

CREATE TABLE IF NOT EXISTS weight_logs (
  ts_utc_ms            INTEGER PRIMARY KEY,
  calendar_date        TEXT NOT NULL,
  weight_grams         INTEGER NOT NULL,
  bmi                  REAL,
  body_fat_pct         REAL,
  body_water_pct       REAL,
  muscle_mass_grams    INTEGER,
  bone_mass_grams      INTEGER,
  source_type          TEXT,
  source_origin        TEXT NOT NULL DEFAULT 'garmin_api',
  payload_id           INTEGER REFERENCES raw_payloads(payload_id)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_weight_date ON weight_logs (calendar_date);

CREATE TABLE IF NOT EXISTS nutrition_logs (
  calendar_date        TEXT PRIMARY KEY,
  calories_kcal        REAL,
  carbs_g              REAL,
  protein_g            REAL,
  fat_g                REAL,
  hydration_ml         INTEGER,
  hydration_goal_ml    INTEGER,
  sweat_loss_ml        INTEGER,
  source_origin        TEXT NOT NULL DEFAULT 'garmin_api',
  payload_id           INTEGER REFERENCES raw_payloads(payload_id),
  updated_at_utc       TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS derived_metrics (
  metric_key           TEXT NOT NULL,
  entity_date          TEXT NOT NULL,
  algorithm_version    TEXT NOT NULL,
  value_num            REAL,
  confidence_label     TEXT CHECK (confidence_label IN ('high', 'warm_up', 'low_coverage', 'cutover')),
  inputs_json          TEXT,
  computed_at_utc      TEXT NOT NULL,
  PRIMARY KEY (metric_key, entity_date, algorithm_version)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_derived_lookup
  ON derived_metrics (metric_key, algorithm_version, entity_date DESC);

CREATE VIEW IF NOT EXISTS v_daily_readiness_overview AS
SELECT
  d.calendar_date,
  d.resting_hr_bpm,
  d.avg_stress_level,
  d.bb_charged,
  d.bb_drained,
  d.total_steps,
  d.wear_coverage_pct,
  s.duration_sec AS sleep_duration_sec,
  s.sleep_score,
  h.last_night_avg_ms AS hrv_nightly_ms,
  h.weekly_avg_ms AS hrv_weekly_ms,
  h.garmin_status AS hrv_status,
  (SELECT value_num FROM derived_metrics m
     WHERE m.entity_date = d.calendar_date AND m.metric_key = 'hrv_zscore'
     ORDER BY m.algorithm_version DESC LIMIT 1) AS hrv_zscore,
  (SELECT value_num FROM derived_metrics m
     WHERE m.entity_date = d.calendar_date AND m.metric_key = 'pmc_tsb'
     ORDER BY m.algorithm_version DESC LIMIT 1) AS pmc_tsb
FROM daily_summaries d
LEFT JOIN sleep_sessions s ON s.calendar_date = d.calendar_date
LEFT JOIN hrv_daily h ON h.calendar_date = d.calendar_date;
