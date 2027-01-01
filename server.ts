import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { computeAerobicDecouplingPct } from './server/analyticsCore.ts';
import { AuthVault } from './server/authVault.ts';
import type { GarminRegion } from './server/contracts.ts';
import { GarminReadOnlyClient } from './server/garminClient.ts';
import { SqliteStore } from './server/sqliteStore.ts';
import { SyncEngine } from './server/syncEngine.ts';
import { MockGarminServerController } from './server/mockGarminServer.ts';
import type { MockFaultScenario } from './server/mockGarminServer.ts';
import { runVerificationSuite } from './server/verifySuite.ts';

const ALLOWED_EXPORT_DATASETS = new Set([
  'readiness',
  'training_readiness',
  'hrv',
  'sleep',
  'weight',
  'pmc',
  'strain_recovery',
  'journal',
  'activities',
]);

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // Neutralize spreadsheet formula injection while preserving signed numbers
  if (/^[=+\-@\t\r]/.test(str) && !/^-?\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

const PORT = Number(process.env.PORT || 3000);
const MOCK_PORT = Number(process.env.MOCK_GARMIN_PORT || 3099);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const DB_PATH = path.join(DATA_DIR, 'db', 'gateway.sqlite');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const QUARANTINE_DIR = path.resolve(DATA_DIR, 'quarantine');
const MAX_QUARANTINE_BYTES = 5 * 1024 * 1024;
const ALLOWED_QUARANTINE_STATUSES = new Set<'staged' | 'approved_archive' | 'rejected'>([
  'staged',
  'approved_archive',
  'rejected',
]);
const REGION: GarminRegion = process.env.GARMIN_REGION === 'cn' ? 'cn' : 'global';
const EXPIRY_TIER = Number(process.env.GARMIN_KEY_TTL_DAYS || 90);

const mockServer = new MockGarminServerController(MOCK_PORT);

const store = new SqliteStore({ dbPath: DB_PATH });
const vault = new AuthVault({
  apiKey: process.env.GARMIN_PERSONAL_API_KEY,
  region: REGION,
  expiryTierDays: EXPIRY_TIER,
  expiresAtUtc: process.env.GARMIN_KEY_EXPIRES_AT || null,
});
store.upsertAuthMetadata(vault.getStatus());
const syncEngine = new SyncEngine(store, DATA_DIR);

let syncInProgress = false;

function listBackups(): Array<{ filename: string; bytes: number; modifiedAtUtc: string }> {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  return fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.sqlite'))
    .map((filename) => {
      const stat = fs.statSync(path.join(BACKUPS_DIR, filename));
      return { filename, bytes: stat.size, modifiedAtUtc: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.modifiedAtUtc.localeCompare(a.modifiedAtUtc));
}

function sanitizeImportFilename(raw: unknown): { safeName: string; kind: 'csv' | 'fit' | 'zip' } | null {
  if (typeof raw !== 'string') return null;
  const base = path.basename(raw.trim());
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  if (lower.endsWith('.csv')) return { safeName: cleaned, kind: 'csv' };
  if (lower.endsWith('.fit')) return { safeName: cleaned, kind: 'fit' };
  if (lower.endsWith('.zip')) return { safeName: cleaned, kind: 'zip' };
  return null;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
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
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function inspectQuarantinePayload(
  kind: 'csv' | 'fit' | 'zip',
  buf: Buffer
): { magicValid: boolean; summary: Record<string, unknown> } {
  if (kind === 'fit') {
    const magicValid =
      buf.length >= 14 &&
      buf.subarray(8, 12).toString('ascii') === '.FIT';
    const headerSize = magicValid ? buf[0] : null;
    const protocolVersion = magicValid ? buf[1] : null;
    const dataSize = magicValid ? buf.readUInt32LE(4) : null;
    return {
      magicValid,
      summary: {
        format: 'Garmin FIT binary',
        headerSize,
        protocolVersion,
        declaredDataBytes: dataSize,
        signature: magicValid ? '.FIT' : 'invalid_or_missing',
      },
    };
  }
  if (kind === 'zip') {
    const magicValid =
      buf.length >= 4 &&
      buf[0] === 0x50 &&
      buf[1] === 0x4b &&
      (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07) &&
      (buf[3] === 0x04 || buf[3] === 0x06 || buf[3] === 0x08);
    return {
      magicValid,
      summary: {
        format: 'ZIP archive',
        signature: magicValid ? 'PK header verified' : 'invalid_pk_signature',
      },
    };
  }
  // CSV inspection (reject binary null bytes in initial chunk)
  const sampleSlice = buf.subarray(0, Math.min(buf.length, 8192));
  const hasNullByte = sampleSlice.includes(0);
  if (hasNullByte) {
    return {
      magicValid: false,
      summary: { format: 'CSV text', error: 'Binary null bytes detected in CSV payload.' },
    };
  }
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      magicValid: false,
      summary: { format: 'CSV text', error: 'File contains no readable lines.' },
    };
  }
  const headers = parseCsvLine(lines[0]).slice(0, 32).map((h) => h.slice(0, 48));
  const rowCount = Math.max(0, lines.length - 1);
  const lowerHeaders = headers.map((h) => h.toLowerCase());
  const detectedDomains: string[] = [];
  if (lowerHeaders.some((h) => h.includes('date') || h.includes('time'))) detectedDomains.push('timestamp');
  if (lowerHeaders.some((h) => h.includes('hrv') || h.includes('rmssd'))) detectedDomains.push('hrv');
  if (lowerHeaders.some((h) => h.includes('hr') || h.includes('heart') || h.includes('bpm'))) detectedDomains.push('heart_rate');
  if (lowerHeaders.some((h) => h.includes('sleep'))) detectedDomains.push('sleep');
  if (lowerHeaders.some((h) => h.includes('weight') || h.includes('kg'))) detectedDomains.push('weight');
  if (lowerHeaders.some((h) => h.includes('dist') || h.includes('km') || h.includes('pace') || h.includes('dur'))) detectedDomains.push('activity');
  if (lowerHeaders.some((h) => h.includes('power') || h.includes('watt'))) detectedDomains.push('power');
  const previewRows = lines.slice(1, 4).map((l) => {
    const cells = parseCsvLine(l).slice(0, headers.length);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h || `col_${idx + 1}`] = (cells[idx] ?? '').slice(0, 48);
    });
    return obj;
  });
  return {
    magicValid: headers.length >= 1,
    summary: {
      format: 'CSV text',
      columnCount: headers.length,
      rowCount,
      columns: headers.slice(0, 12),
      detectedDomains,
      previewRows,
    },
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, walMode: store.getJournalMode() });
  });

  app.get('/api/status', (_req, res) => {
    res.json({
      auth: vault.getStatus(),
      sqlite: {
        journalMode: store.getJournalMode(),
        tableCounts: store.getTableCounts(),
      },
      syncInProgress,
      recentRuns: store.getSyncRuns(10),
      watermarks: store.getWatermarks(),
      backups: listBackups().slice(0, 10),
    });
  });

  app.get('/api/telemetry', (req, res) => {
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
      targets: store.getAthleteTargets(),
    });
  });

  app.get('/api/activities/:activityId/detail', (req, res) => {
    const activityId = Number(req.params.activityId);
    if (!Number.isInteger(activityId) || activityId <= 0) {
      res.status(400).json({ error: 'Invalid activityId.' });
      return;
    }
    const { activity, laps } = store.getActivityDetail(activityId);
    if (!activity) {
      res.status(404).json({ error: 'Activity not found.' });
      return;
    }

    // Compute Pa:Hr aerobic decoupling comparing first half vs second half of valid laps
    let decouplingPct: number | null = null;
    const validLaps = laps.filter(
      (l) => l.avg_speed_mps !== null && l.avg_speed_mps > 0 && l.avg_hr_bpm !== null && l.avg_hr_bpm > 0
    );
    if (validLaps.length >= 2) {
      const mid = Math.floor(validLaps.length / 2);
      const half1 = validLaps.slice(0, mid);
      const half2 = validLaps.slice(validLaps.length - mid);
      const meanOf = (items: typeof validLaps, key: 'avg_speed_mps' | 'avg_hr_bpm') =>
        items.reduce((acc, item) => acc + (item[key] ?? 0), 0) / items.length;
      decouplingPct = computeAerobicDecouplingPct(
        meanOf(half1, 'avg_speed_mps'),
        meanOf(half1, 'avg_hr_bpm'),
        meanOf(half2, 'avg_speed_mps'),
        meanOf(half2, 'avg_hr_bpm')
      );
    }

    res.json({ activity, laps, decouplingPct });
  });

  app.get('/api/export/:dataset', (req, res) => {
    const dataset = String(req.params.dataset ?? '').toLowerCase();
    if (!ALLOWED_EXPORT_DATASETS.has(dataset)) {
      res.status(400).json({ error: 'Unsupported dataset. Choose readiness, training_readiness, hrv, sleep, weight, pmc, strain_recovery, journal, or activities.' });
      return;
    }
    const format = req.query.format === 'json' ? 'json' : 'csv';
    const rows = store.getExportDataset(dataset);
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json;charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="gateway_${dataset}_${stamp}.json"`);
      res.send(JSON.stringify({ dataset, exportedAtUtc: new Date().toISOString(), rowCount: rows.length, rows }, null, 2));
      return;
    }
    res.setHeader('Content-Type', 'text/csv;charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gateway_${dataset}_${stamp}.csv"`);
    res.send(toCsv(rows));
  });

  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const ALLOWED_JOURNAL_TAGS = new Set([
    'illness',
    'travel',
    'alcohol',
    'sore_legs',
    'late_meal',
    'caffeine',
    'high_stress',
    'race_day',
  ]);

  app.get('/api/journal', (req, res) => {
    const rawDays = Number(req.query.days ?? 365);
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(730, Math.floor(rawDays))) : 365;
    res.json({ entries: store.getJournalEntries(days) });
  });

  app.put('/api/journal/:date', (req, res) => {
    const date = String(req.params.date ?? '');
    if (!ISO_DATE_RE.test(date)) {
      res.status(400).json({ error: 'Date must be YYYY-MM-DD.' });
      return;
    }
    const rawTags = Array.isArray(req.body?.tags) ? req.body.tags : [];
    const tags = rawTags.filter((t: unknown): t is string => typeof t === 'string' && ALLOWED_JOURNAL_TAGS.has(t));
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 2000) : '';
    const parseScore = (val: unknown): number | null => {
      if (val === null || val === undefined || val === '') return null;
      const n = Number(val);
      return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
    };
    const entry = store.upsertJournalEntry({
      calendar_date: date,
      tags,
      note,
      mood_score: parseScore(req.body?.mood_score),
      soreness_score: parseScore(req.body?.soreness_score),
    });
    res.json({ entry });
  });

  app.delete('/api/journal/:date', (req, res) => {
    const date = String(req.params.date ?? '');
    if (!ISO_DATE_RE.test(date)) {
      res.status(400).json({ error: 'Date must be YYYY-MM-DD.' });
      return;
    }
    res.json(store.deleteJournalEntry(date));
  });

  app.get('/api/targets', (_req, res) => {
    res.json({ targets: store.getAthleteTargets() });
  });

  app.put('/api/targets', (req, res) => {
    const clampNum = (val: unknown, fallback: number, min: number, max: number): number => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, n));
    };
    const current = store.getAthleteTargets();
    const rawRhr = req.body?.resting_hr_baseline_bpm;
    const restingHrBaseline =
      rawRhr === null || rawRhr === undefined || rawRhr === ''
        ? null
        : clampNum(rawRhr, 52, 30, 110);
    const updated = store.upsertAthleteTargets({
      sleep_goal_hrs: Number(clampNum(req.body?.sleep_goal_hrs, current.sleep_goal_hrs, 5, 11).toFixed(2)),
      weekly_hours_target: Number(clampNum(req.body?.weekly_hours_target, current.weekly_hours_target, 0.5, 40).toFixed(1)),
      weekly_distance_km_target: Number(clampNum(req.body?.weekly_distance_km_target, current.weekly_distance_km_target, 1, 500).toFixed(1)),
      weight_goal_kg: Number(clampNum(req.body?.weight_goal_kg, current.weight_goal_kg, 30, 200).toFixed(1)),
      resting_hr_baseline_bpm: restingHrBaseline !== null ? Number(restingHrBaseline.toFixed(1)) : null,
      max_hr_bpm: Math.round(clampNum(req.body?.max_hr_bpm, current.max_hr_bpm, 130, 225)),
    });
    const recomputed = syncEngine.recomputeAllDerived();
    res.json({ targets: updated, metricsWritten: recomputed.metricsWritten });
  });

  app.get('/api/quarantine', (_req, res) => {
    res.json({ items: store.listQuarantineImports() });
  });

  app.post('/api/quarantine/import', express.json({ limit: '8mb' }), (req, res) => {
    try {
      const parsedName = sanitizeImportFilename(req.body?.filename);
      if (!parsedName) {
        res.status(400).json({ error: 'Only .csv, .fit, or .zip filenames are accepted.' });
        return;
      }
      const encoding = req.body?.encoding === 'utf8' ? 'utf8' : 'base64';
      const rawContent = typeof req.body?.content === 'string' ? req.body.content : '';
      if (!rawContent) {
        res.status(400).json({ error: 'File content is empty.' });
        return;
      }
      const buf =
        encoding === 'utf8'
          ? Buffer.from(rawContent, 'utf8')
          : Buffer.from(rawContent, 'base64');
      if (buf.length === 0 || buf.length > MAX_QUARANTINE_BYTES) {
        res.status(400).json({ error: 'File size must be between 1 byte and 5 MB.' });
        return;
      }

      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const existing = store.getQuarantineImportBySha256(sha256);
      if (existing) {
        const record = store.getQuarantineImportById(existing.id);
        res.json({ duplicate: true, item: record });
        return;
      }

      const inspection = inspectQuarantinePayload(parsedName.kind, buf);
      fs.mkdirSync(QUARANTINE_DIR, { recursive: true });
      const diskFilename = `${sha256.slice(0, 16)}.${parsedName.kind}`;
      const targetPath = path.resolve(QUARANTINE_DIR, diskFilename);
      if (!targetPath.startsWith(QUARANTINE_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid staging path.' });
        return;
      }
      const tmpPath = `${targetPath}.tmp`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, targetPath);

      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';
      const item = store.insertQuarantineImport({
        filename: parsedName.safeName,
        file_kind: parsedName.kind,
        content_sha256: sha256,
        byte_length: buf.length,
        storage_relpath: path.join('quarantine', diskFilename),
        magic_valid: inspection.magicValid,
        summary: inspection.summary,
        notes,
      });
      res.status(201).json({ duplicate: false, item });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to stage import.' });
    }
  });

  app.patch('/api/quarantine/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid quarantine item id.' });
      return;
    }
    const rawStatus = String(req.body?.status ?? '');
    if (!ALLOWED_QUARANTINE_STATUSES.has(rawStatus as 'staged' | 'approved_archive' | 'rejected')) {
      res.status(400).json({ error: 'Status must be staged, approved_archive, or rejected.' });
      return;
    }
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : undefined;
    const updated = store.updateQuarantineImportStatus(
      id,
      rawStatus as 'staged' | 'approved_archive' | 'rejected',
      notes
    );
    if (!updated) {
      res.status(404).json({ error: 'Quarantine import not found.' });
      return;
    }
    res.json({ item: updated });
  });

  app.delete('/api/quarantine/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid quarantine item id.' });
      return;
    }
    const removed = store.deleteQuarantineImport(id);
    if (!removed.deleted) {
      res.status(404).json({ error: 'Quarantine import not found.' });
      return;
    }
    if (removed.storage_relpath) {
      const resolvedFile = path.resolve(DATA_DIR, removed.storage_relpath);
      if (resolvedFile.startsWith(QUARANTINE_DIR + path.sep) && fs.existsSync(resolvedFile)) {
        try {
          fs.unlinkSync(resolvedFile);
        } catch {
          // non-fatal cleanup error
        }
      }
    }
    res.json({ deleted: true });
  });

  app.get('/api/mock/status', (_req, res) => {
    res.json(mockServer.getState());
  });

  app.post('/api/mock/start', async (_req, res) => {
    try {
      const state = await mockServer.start();
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start mock server.' });
    }
  });

  app.post('/api/mock/stop', async (_req, res) => {
    try {
      const state = await mockServer.stop();
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to stop mock server.' });
    }
  });

  app.post('/api/mock/scenario', (req, res) => {
    try {
      if (req.body?.clearLogs === true) {
        mockServer.clearLogs();
      }
      if (typeof req.body?.scenario === 'string') {
        const scenario = req.body.scenario as MockFaultScenario;
        const faultCount = Number.isFinite(Number(req.body?.faultCount)) ? Number(req.body.faultCount) : undefined;
        mockServer.setScenario(scenario, faultCount);
      }
      res.json(mockServer.getState());
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid mock scenario.' });
    }
  });

  app.post('/api/db/clear-mock', (_req, res) => {
    try {
      const cleared = store.clearMockData();
      const recomputed = syncEngine.recomputeAllDerived();
      res.json({ ...cleared, metricsWritten: recomputed.metricsWritten });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to clear mock data.' });
    }
  });

  app.post('/api/sync/run', async (req, res) => {
    const target = req.body?.target === 'mock' ? 'mock' : 'live';
    if (syncInProgress) {
      res.status(429).json({ error: 'A sync run is already in progress.' });
      return;
    }
    const mode = req.body?.mode === 'backfill' ? 'backfill' : 'incremental';
    const rawDays = Number(req.body?.days ?? (mode === 'backfill' ? 28 : 7));
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(365, Math.floor(rawDays))) : 7;

    if (target === 'mock') {
      if (!mockServer.isRunning()) {
        await mockServer.start();
      }
      syncInProgress = true;
      try {
        const mockVault = new AuthVault({
          apiKey: 'mock_personal_api_key_local_dev',
          loopbackBaseUrl: mockServer.getUrl(),
          expiryTierDays: 90,
        });
        const client = new GarminReadOnlyClient({
          vault: mockVault,
          pacingDelayMs: 0,
          backoff: { baseMs: 200, capMs: 1500, maxAttempts: 4 },
        });
        const result = await syncEngine.runSync(client, {
          mode,
          days,
          sourceOrigin: 'garmin_mock',
          archiveToDisk: false,
        });
        res.json({ ...result, target: 'mock', mockState: mockServer.getState() });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Mock sync failed.',
          mockState: mockServer.getState(),
        });
      } finally {
        syncInProgress = false;
      }
      return;
    }

    if (!vault.isConfigured()) {
      res.status(409).json({
        error: 'GARMIN_PERSONAL_API_KEY is not configured in server environment secrets.',
        hint: 'Use the Local Mock Garmin Server below to test end-to-end syncs, or set GARMIN_PERSONAL_API_KEY in Secrets for live data.',
      });
      return;
    }

    syncInProgress = true;
    try {
      const client = new GarminReadOnlyClient({ vault });
      const result = await syncEngine.runSync(client, { mode, days, sourceOrigin: 'garmin_api' });
      res.json({ ...result, target: 'live' });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Sync failed.' });
    } finally {
      syncInProgress = false;
    }
  });

  app.post('/api/sync/recompute', (_req, res) => {
    try {
      const result = syncEngine.recomputeAllDerived();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Recompute failed.' });
    }
  });

  app.post('/api/db/backup', (_req, res) => {
    try {
      const backup = store.createAtomicBackup(BACKUPS_DIR);
      res.json(backup);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Backup failed.' });
    }
  });

  app.post('/api/tests/run', async (_req, res) => {
    try {
      const report = await runVerificationSuite();
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Verification suite failed.' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GateWay server listening on http://0.0.0.0:${PORT} (WAL: ${store.getJournalMode()})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GateWay server:', err);
  process.exit(1);
});
