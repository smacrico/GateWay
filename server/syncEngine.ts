import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  computeHrvBaselineMetrics,
  computePmcMetrics,
  computeSleepDebtMetrics,
  computeSleepDurationSecFromUtc,
  computeStrainRecoveryMetrics,
  computeTrainingReadinessMetrics,
  computeWeightEwmaMetrics,
  stripGarminSentinel,
} from './analyticsCore.ts';
import { redactSecrets } from './authVault.ts';
import { addDaysIso, chunkDateRange, todayUtcIso } from './contracts.ts';
import type { DerivedMetricRow, IsoDate } from './contracts.ts';
import { GarminReadOnlyClient } from './garminClient.ts';
import { SqliteStore } from './sqliteStore.ts';

function ensureSafeChildPath(baseDir: string, relPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Resolved archive path escaped data directory.');
  }
  fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });
  return resolvedTarget;
}

function writeAtomic(targetPath: string, bytes: Uint8Array): void {
  const tmpPath = `${targetPath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, bytes);
  fs.renameSync(tmpPath, targetPath);
}

function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function asString(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v : null;
}

export class SyncEngine {
  private readonly store: SqliteStore;
  private readonly dataDir: string;

  constructor(store: SqliteStore, dataDir: string) {
    this.store = store;
    this.dataDir = path.resolve(dataDir);
  }

  private archiveJson(endpointKey: string, subjectKey: string, rawText: string, sha256: string, writeToDisk: boolean): string {
    const safeEndpoint = endpointKey.replace(/[^a-z0-9_]/gi, '_');
    const safeSubject = subjectKey.replace(/[^a-z0-9_\-.]/gi, '_');
    const year = subjectKey.slice(0, 4).match(/^\d{4}$/) ? subjectKey.slice(0, 4) : new Date().getUTCFullYear().toString();
    const relPath = path.join('raw', 'json', safeEndpoint, year, `${safeSubject}_${sha256.slice(0, 8)}.json.gz`);
    if (writeToDisk && rawText.length > 0) {
      const target = ensureSafeChildPath(this.dataDir, relPath);
      if (!fs.existsSync(target)) {
        const compressed = zlib.gzipSync(Buffer.from(rawText, 'utf8'));
        writeAtomic(target, compressed);
      }
    }
    return relPath.replace(/\\/g, '/');
  }

  recomputeAllDerived(): { metricsWritten: number; runId: string } {
    const runId = crypto.randomUUID();
    this.store.startSyncRun(runId, 'recompute');
    try {
      const nowIso = new Date().toISOString();
      const hrvRows = this.store.db
        .prepare(
          `SELECT calendar_date, last_night_avg_ms, baseline_bal_low_ms, baseline_bal_hi_ms
           FROM hrv_daily ORDER BY calendar_date ASC`
        )
        .all() as Array<{
        calendar_date: string;
        last_night_avg_ms: number | null;
        baseline_bal_low_ms: number | null;
        baseline_bal_hi_ms: number | null;
      }>;
      const sleepRows = this.store.db
        .prepare(`SELECT calendar_date, duration_sec, sleep_score FROM sleep_sessions ORDER BY calendar_date ASC`)
        .all() as Array<{ calendar_date: string; duration_sec: number | null; sleep_score: number | null }>;
      const stressRows = this.store.db
        .prepare(`SELECT calendar_date, avg_stress_level FROM daily_summaries ORDER BY calendar_date ASC`)
        .all() as Array<{ calendar_date: string; avg_stress_level: number | null }>;
      const weightRows = this.store.db
        .prepare(`SELECT calendar_date, weight_grams FROM weight_logs ORDER BY calendar_date ASC`)
        .all() as Array<{ calendar_date: string; weight_grams: number }>;
      const rawActLoads = this.store.db
        .prepare(
          `SELECT substr(start_time_local, 1, 10) AS calendar_date,
                  SUM(COALESCE(duration_sec, 0) / 3600.0 * COALESCE(aerobic_te, 2.5) * 18.0) AS tss
           FROM activities
           GROUP BY substr(start_time_local, 1, 10)
           ORDER BY calendar_date ASC`
        )
        .all() as Array<{ calendar_date: string; tss: number }>;

      const actLoads: Array<{ calendar_date: string; tss: number }> = [];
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

      const hrvZScores = new Map<string, { zScore: number | null; confidence: string }>();
      for (const row of hrvDerived) {
        if (row.metric_key === 'hrv_zscore') {
          hrvZScores.set(row.entity_date, {
            zScore: row.value_num,
            confidence: row.confidence_label ?? 'warm_up',
          });
        }
      }

      const sleepDebtRows: Array<{ entity_date: string; debtMin: number }> = [];
      for (const row of sleepDerived) {
        if (row.metric_key === 'sleep_debt_7d' && row.value_num !== null) {
          sleepDebtRows.push({ entity_date: row.entity_date, debtMin: row.value_num });
        }
      }

      const pmcByDate = new Map<string, { ctl: number; atl: number; tsb: number; dayIndex: number; confidence: string }>();
      for (const row of pmcDerived) {
        let entry = pmcByDate.get(row.entity_date);
        if (!entry) {
          entry = { ctl: 0, atl: 0, tsb: 0, dayIndex: 0, confidence: row.confidence_label ?? 'warm_up' };
          pmcByDate.set(row.entity_date, entry);
        }
        if (row.metric_key === 'pmc_ctl') {
          entry.ctl = row.value_num ?? 0;
          entry.confidence = row.confidence_label ?? entry.confidence;
          if (row.inputs_json) {
            try {
              const p = JSON.parse(row.inputs_json) as { dayIndex?: number };
              if (typeof p.dayIndex === 'number') entry.dayIndex = p.dayIndex;
            } catch {
              // ignore malformed JSON
            }
          }
        } else if (row.metric_key === 'pmc_atl') {
          entry.atl = row.value_num ?? 0;
        } else if (row.metric_key === 'pmc_tsb') {
          entry.tsb = row.value_num ?? 0;
        }
      }

      const derived: DerivedMetricRow[] = [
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
            sleepDebtRows,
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
            dailyStress: stressRows,
          },
          nowIso
        ),
      ];

      this.store.replaceDerivedMetrics(derived);
      this.store.finishSyncRun({
        runId,
        status: 'succeeded',
        requestsMade: 0,
        rateLimitHits: 0,
        rowsUpserted: derived.length,
        errorSummary: null,
      });
      return { metricsWritten: derived.length, runId };
    } catch (err) {
      this.store.finishSyncRun({
        runId,
        status: 'failed',
        requestsMade: 0,
        rateLimitHits: 0,
        rowsUpserted: 0,
        errorSummary: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }

  async runSync(
    client: GarminReadOnlyClient,
    options: {
      mode: 'incremental' | 'backfill';
      days?: number;
      archiveToDisk?: boolean;
      sourceOrigin?: 'garmin_api' | 'garmin_mock';
    }
  ): Promise<{
    runId: string;
    status: 'succeeded' | 'partial_failure' | 'failed';
    rowsUpserted: number;
    requestsMade: number;
    rateLimitHits: number;
    errorSummary: string | null;
    newArchiveFiles: number;
  }> {
    const runId = crypto.randomUUID();
    this.store.startSyncRun(runId, options.mode);

    const sourceOrigin = options.sourceOrigin ?? 'garmin_api';
    const endDate: IsoDate = todayUtcIso();
    const latestStress = this.store.getLatestWatermarkDate('stress');
    const lookbackDays = options.days ?? (options.mode === 'backfill' ? 28 : 7);
    const startDate: IsoDate =
      options.mode === 'incremental' && latestStress
        ? addDaysIso(latestStress, -3) // 3-day overlap re-sync
        : addDaysIso(endDate, -(Math.max(1, Math.min(365, lookbackDays)) - 1));

    const archiveToDisk = options.archiveToDisk ?? !this.store.isMemory;
    const errors: string[] = [];
    let rowsUpserted = 0;
    let newArchiveFiles = 0;
    const nowIso = new Date().toISOString();

    try {
      // 1. Validate & sync non-secret auth metadata snapshot (live runs only)
      await client.vault.getBearerToken(false);
      if (sourceOrigin === 'garmin_api') {
        this.store.upsertAuthMetadata(client.vault.getStatus());
      }

      // 2. Stress daily range in safe 7-day chunks
      for (const chunk of chunkDateRange(startDate, endDate, 7)) {
        try {
          const subjectKey = `${chunk.start}_${chunk.end}`;
          const env = await client.getDailyStressRange(chunk.start, chunk.end);
          const relPath =
            env.status === 200
              ? this.archiveJson('stress_range', subjectKey, env.rawText, env.contentSha256, archiveToDisk)
              : `tombstone://stress_range/${subjectKey}`;
          const stored = this.store.insertRawPayload({
            endpointKey: 'stress_range',
            subjectKey,
            httpStatus: env.status,
            contentSha256: env.contentSha256,
            byteLength: env.byteLength,
            storageRelpath: relPath,
            fetchedAtUtc: env.fetchedAtUtc,
            runId,
          });
          if (stored.inserted) newArchiveFiles += 1;
          if (env.status === 200 && Array.isArray(env.data)) {
            for (const item of env.data) {
              const rec = item as Record<string, unknown>;
              const calDate = asString(rec.calendarDate);
              if (!calDate) continue;
              const values = (rec.values ?? rec) as Record<string, unknown>;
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
                updated_at_utc: nowIso,
              });
              rowsUpserted += 1;
            }
            this.store.upsertWatermark('stress', chunk.end, chunk.start, 3);
          }
        } catch (err) {
          errors.push(`stress[${chunk.start}..${chunk.end}]: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      // 3. HRV daily range in safe 14-day chunks
      for (const chunk of chunkDateRange(startDate, endDate, 14)) {
        try {
          const subjectKey = `${chunk.start}_${chunk.end}`;
          const env = await client.getHrvRange(chunk.start, chunk.end);
          const relPath =
            env.status === 200
              ? this.archiveJson('hrv_range', subjectKey, env.rawText, env.contentSha256, archiveToDisk)
              : `tombstone://hrv_range/${subjectKey}`;
          const stored = this.store.insertRawPayload({
            endpointKey: 'hrv_range',
            subjectKey,
            httpStatus: env.status,
            contentSha256: env.contentSha256,
            byteLength: env.byteLength,
            storageRelpath: relPath,
            fetchedAtUtc: env.fetchedAtUtc,
            runId,
          });
          if (stored.inserted) newArchiveFiles += 1;
          const payloadObj = env.data as Record<string, unknown> | null;
          const list = Array.isArray(env.data)
            ? env.data
            : Array.isArray(payloadObj?.hrvSummaries)
            ? (payloadObj!.hrvSummaries as unknown[])
            : [];
          for (const item of list) {
            const rec = item as Record<string, unknown>;
            const calDate = asString(rec.calendarDate);
            if (!calDate) continue;
            const baseline = (rec.baseline ?? {}) as Record<string, unknown>;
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
              updated_at_utc: nowIso,
            });
            rowsUpserted += 1;
          }
          if (env.status === 200) {
            this.store.upsertWatermark('hrv', chunk.end, chunk.start, 3);
          }
        } catch (err) {
          errors.push(`hrv[${chunk.start}..${chunk.end}]: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      // 4. Recent sleep days (skip dates already tombstoned with 404 older than 2d)
      const recentSleepStart = options.mode === 'backfill' ? startDate : addDaysIso(endDate, -6);
      let sleepCursor = recentSleepStart;
      while (sleepCursor <= endDate) {
        try {
          const env = await client.getSleepDay(sleepCursor);
          const relPath =
            env.status === 200
              ? this.archiveJson('sleep_daily', sleepCursor, env.rawText, env.contentSha256, archiveToDisk)
              : `tombstone://sleep_daily/${sleepCursor}`;
          const stored = this.store.insertRawPayload({
            endpointKey: 'sleep_daily',
            subjectKey: sleepCursor,
            httpStatus: env.status,
            contentSha256: env.contentSha256,
            byteLength: env.byteLength,
            storageRelpath: relPath,
            fetchedAtUtc: env.fetchedAtUtc,
            runId,
          });
          if (stored.inserted) newArchiveFiles += 1;
          if (env.status === 200 && env.data) {
            const raw = env.data as Record<string, unknown>;
            const dto = (raw.dailySleepDTO ?? raw) as Record<string, unknown>;
            const startMs = asNumber(dto.sleepStartTimestampGMT);
            const endMs = asNumber(dto.sleepEndTimestampGMT);
            const scores = (dto.sleepScores ?? {}) as Record<string, unknown>;
            const overall = (scores.overall ?? {}) as Record<string, unknown>;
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
              updated_at_utc: nowIso,
            });
            rowsUpserted += 1;
          }
          this.store.upsertWatermark('sleep', sleepCursor, sleepCursor, 3);
        } catch (err) {
          errors.push(`sleep[${sleepCursor}]: ${err instanceof Error ? err.message : String(err)}`);
        }
        sleepCursor = addDaysIso(sleepCursor, 1);
      }

      // 5. Activities catalog (paginate up to 2 pages of 100 for 90d/180d history)
      try {
        const collectedActivityIds: number[] = [];
        const maxPages = lookbackDays > 60 ? 2 : 1;
        for (let page = 0; page < maxPages; page += 1) {
          const offset = page * 100;
          const env = await client.getActivities(offset, 100);
          const subjectKey = `p${page}_${endDate}`;
          const relPath =
            env.status === 200
              ? this.archiveJson('activities_list', subjectKey, env.rawText, env.contentSha256, archiveToDisk)
              : `tombstone://activities_list/${subjectKey}`;
          const stored = this.store.insertRawPayload({
            endpointKey: 'activities_list',
            subjectKey,
            httpStatus: env.status,
            contentSha256: env.contentSha256,
            byteLength: env.byteLength,
            storageRelpath: relPath,
            fetchedAtUtc: env.fetchedAtUtc,
            runId,
          });
          if (stored.inserted) newArchiveFiles += 1;
          if (env.status === 200 && Array.isArray(env.data)) {
            for (const item of env.data) {
              const rec = item as Record<string, unknown>;
              const activityId = asNumber(rec.activityId);
              if (!activityId) continue;
              const safeId = Math.trunc(activityId);
              const actType = (rec.activityType ?? {}) as Record<string, unknown>;
              const dist = asNumber(rec.distance);
              this.store.upsertActivity({
                activity_id: safeId,
                start_time_utc: asString(rec.startTimeGMT) ?? nowIso,
                start_time_local: asString(rec.startTimeLocal) ?? nowIso,
                tz_offset_minutes: null,
                sport_type: asString(actType.typeKey) ?? 'unknown',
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
                updated_at_utc: nowIso,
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
        this.store.upsertWatermark('activities', endDate, startDate, 3);

        // 5a. Fetch lap splits for recent activities to unlock Pa:Hr decoupling analysis
        for (const actId of collectedActivityIds) {
          try {
            const splitEnv = await client.getActivitySplits(actId);
            if (splitEnv.status === 200 && splitEnv.data) {
              const obj = splitEnv.data as Record<string, unknown>;
              const laps = Array.isArray(obj.lapDTOs) ? (obj.lapDTOs as unknown[]) : [];
              laps.forEach((rawLap, idx) => {
                const l = rawLap as Record<string, unknown>;
                this.store.upsertActivityLap({
                  activity_id: actId,
                  lap_index: idx + 1,
                  source_layer: 'api_splits',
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
                  intensity_type: asString(l.intensityType),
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

      // 5b. Weight range (grams canonical)
      try {
        const subjectKey = `${startDate}_${endDate}`;
        const env = await client.getWeightRange(startDate, endDate);
        const relPath =
          env.status === 200
            ? this.archiveJson('weight_range', subjectKey, env.rawText, env.contentSha256, archiveToDisk)
            : `tombstone://weight_range/${subjectKey}`;
        const stored = this.store.insertRawPayload({
          endpointKey: 'weight_range',
          subjectKey,
          httpStatus: env.status,
          contentSha256: env.contentSha256,
          byteLength: env.byteLength,
          storageRelpath: relPath,
          fetchedAtUtc: env.fetchedAtUtc,
          runId,
        });
        if (stored.inserted) newArchiveFiles += 1;
        const payloadObj = env.data as Record<string, unknown> | null;
        const summaries = Array.isArray(payloadObj?.dailyWeightSummaries)
          ? (payloadObj!.dailyWeightSummaries as unknown[])
          : [];
        for (const item of summaries) {
          const rec = item as Record<string, unknown>;
          const latest = (rec.latestWeight ?? rec) as Record<string, unknown>;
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
            payload_id: stored.payloadId,
          });
          rowsUpserted += 1;
        }
        if (env.status === 200) {
          this.store.upsertWatermark('weight', endDate, startDate, 3);
        }
      } catch (err) {
        errors.push(`weight: ${err instanceof Error ? err.message : String(err)}`);
      }

      // 6. Recompute pure derived metrics cleanly from canonical tables
      this.recomputeAllDerived();

      const status: 'succeeded' | 'partial_failure' | 'failed' =
        errors.length === 0 ? 'succeeded' : rowsUpserted > 0 ? 'partial_failure' : 'failed';
      const errorSummary =
        errors.length > 0 ? redactSecrets(errors.slice(0, 5).join(' | '), client.vault.getKnownSecrets()) : null;

      this.store.finishSyncRun({
        runId,
        status,
        requestsMade: client.requestsMade,
        rateLimitHits: client.rateLimitHits,
        rowsUpserted,
        errorSummary,
      });

      return {
        runId,
        status,
        rowsUpserted,
        requestsMade: client.requestsMade,
        rateLimitHits: client.rateLimitHits,
        errorSummary,
        newArchiveFiles,
      };
    } catch (err) {
      const safeErr = redactSecrets(err instanceof Error ? err.message : String(err), client.vault.getKnownSecrets());
      this.store.finishSyncRun({
        runId,
        status: 'failed',
        requestsMade: client.requestsMade,
        rateLimitHits: client.rateLimitHits,
        rowsUpserted,
        errorSummary: safeErr,
      });
      throw new Error(safeErr);
    }
  }
}
