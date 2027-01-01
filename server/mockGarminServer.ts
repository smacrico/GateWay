import crypto from 'node:crypto';
import type { Server } from 'node:http';
import express from 'express';
import { addDaysIso, isValidIsoDate, todayUtcIso } from './contracts.ts';

export type MockFaultScenario = 'normal' | 'rate_limit_429' | 'auth_401' | 'revoked_key' | 'upstream_503';

export interface MockRequestLogEntry {
  id: number;
  tsUtc: string;
  method: string;
  path: string;
  status: number;
  note: string;
}

export interface MockServerState {
  running: boolean;
  url: string;
  port: number;
  scenario: MockFaultScenario;
  remainingFaults: number;
  tokenExchanges: number;
  totalRequests: number;
  requestLog: MockRequestLogEntry[];
}

function deterministicHash(seed: string): number {
  const digest = crypto.createHash('sha256').update(seed).digest();
  return digest.readUInt32BE(0) / 0xffffffff;
}

function makeSyntheticJwt(ttlSec: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = Buffer.from(
    JSON.stringify({ sub: 'mock-garmin-personal-user', iss: 'gateway-mock-server', exp })
  ).toString('base64url');
  const sig = crypto.randomBytes(18).toString('base64url');
  return `${header}.${payload}.${sig}`;
}

function eachDateInclusive(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 400) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
    guard += 1;
  }
  return dates;
}

/**
 * Minimal valid ZIP archive bytes containing an empty placeholder entry ("mock.fit").
 * Safe for testing magic-byte (PK) checks without shipping binary blobs.
 */
function buildSyntheticFitZipBytes(): Buffer {
  // End-of-central-directory-only valid empty PKZIP magic payload for download-service smoke tests
  return Buffer.from([
    0x50, 0x4b, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
}

function buildMockActivities(anchorDate: string) {
  const recentTemplates = [
    { id: 18400101, daysAgo: 1, sport: 'running', name: 'Easy Aerobic Run', dist: 8420, dur: 2740, hr: 141, maxHr: 156, speed: 3.07, elev: 42, kcal: 548, aerobicTe: 3.1, anaerobicTe: 0.4, cad: 174, power: 268 },
    { id: 18400102, daysAgo: 3, sport: 'running', name: 'Threshold Cruise Intervals', dist: 12150, dur: 3320, hr: 162, maxHr: 179, speed: 3.66, elev: 68, kcal: 842, aerobicTe: 4.1, anaerobicTe: 2.2, cad: 182, power: 318 },
    { id: 18400103, daysAgo: 5, sport: 'running', name: 'Long Progression Run', dist: 18200, dur: 5760, hr: 151, maxHr: 168, speed: 3.16, elev: 135, kcal: 1290, aerobicTe: 4.4, anaerobicTe: 0.9, cad: 176, power: 284 },
    { id: 18400104, daysAgo: 7, sport: 'cycling', name: 'Recovery Spin', dist: 24300, dur: 3060, hr: 124, maxHr: 139, speed: 7.94, elev: 112, kcal: 495, aerobicTe: 2.3, anaerobicTe: 0.0, cad: 88, power: 165 },
    { id: 18400105, daysAgo: 9, sport: 'running', name: 'Track 400m Repeats', dist: 9600, dur: 2680, hr: 166, maxHr: 186, speed: 3.58, elev: 10, kcal: 690, aerobicTe: 3.6, anaerobicTe: 3.3, cad: 188, power: 342 },
    { id: 18400106, daysAgo: 12, sport: 'running', name: 'Steady Trail Run', dist: 14800, dur: 5120, hr: 148, maxHr: 171, speed: 2.89, elev: 384, kcal: 1110, aerobicTe: 3.9, anaerobicTe: 0.8, cad: 168, power: 274 },
    { id: 18400107, daysAgo: 15, sport: 'running', name: 'Tempo Out & Back', dist: 11200, dur: 3090, hr: 160, maxHr: 175, speed: 3.62, elev: 54, kcal: 760, aerobicTe: 3.8, anaerobicTe: 1.4, cad: 180, power: 312 },
    { id: 18400108, daysAgo: 19, sport: 'running', name: 'Easy Shakeout Jog', dist: 6100, dur: 2110, hr: 134, maxHr: 146, speed: 2.89, elev: 28, kcal: 392, aerobicTe: 2.4, anaerobicTe: 0.1, cad: 172, power: 252 },
    { id: 18400109, daysAgo: 23, sport: 'running', name: 'Weekend Long Run', dist: 21100, dur: 6540, hr: 154, maxHr: 173, speed: 3.23, elev: 162, kcal: 1485, aerobicTe: 4.6, anaerobicTe: 1.1, cad: 177, power: 292 },
    { id: 999001, daysAgo: 25, sport: 'strength_training', name: 'Manual Core & Mobility (no FIT)', dist: 0, dur: 1800, hr: 108, maxHr: 128, speed: 0, elev: 0, kcal: 185, aerobicTe: 1.2, anaerobicTe: 0.2, cad: 0, power: 0 },
  ];

  // Deterministically generate 180-day history (daysAgo 27..180) for calibrated CTL/ATL/TSB & HRV baselines
  const workoutCatalog = [
    { sport: 'running', name: 'Easy Aerobic Run', baseDist: 8500, baseSpeed: 3.05, hr: 140, maxHr: 155, elev: 48, te: 3.0, ana: 0.3, cad: 174, power: 266 },
    { sport: 'running', name: 'Threshold Tempo', baseDist: 11500, baseSpeed: 3.62, hr: 161, maxHr: 178, elev: 62, te: 3.9, ana: 1.8, cad: 181, power: 314 },
    { sport: 'running', name: 'Weekend Long Run', baseDist: 19200, baseSpeed: 3.18, hr: 152, maxHr: 170, elev: 148, te: 4.4, ana: 0.9, cad: 176, power: 286 },
    { sport: 'cycling', name: 'Zone 2 Endurance Ride', baseDist: 32000, baseSpeed: 8.1, hr: 128, maxHr: 145, elev: 185, te: 2.8, ana: 0.2, cad: 88, power: 182 },
    { sport: 'running', name: 'VO2 Max Repeats', baseDist: 9200, baseSpeed: 3.48, hr: 165, maxHr: 185, elev: 20, te: 3.6, ana: 3.1, cad: 186, power: 334 },
  ];

  const historical = [];
  let seq = 18400200;
  for (let daysAgo = 27; daysAgo <= 180; daysAgo += 1) {
    const dow = (anchorDate.charCodeAt(9) + daysAgo) % 7;
    // Periodized 3-week build + 1-week deload feel
    const cycleMod = Math.floor(daysAgo / 7) % 4 === 0 ? 0.78 : 1.0 + Math.sin(daysAgo / 18) * 0.1;
    const roll = deterministicHash(`act-day:${daysAgo}`);
    if (dow === 1 || dow === 4) continue; // ~2 rest days/week
    if (roll < 0.12) continue;

    const tmplIdx = dow === 6 ? 2 : dow === 2 ? 1 : dow === 5 ? 3 : roll > 0.72 ? 4 : 0;
    const t = workoutCatalog[tmplIdx];
    const dist = Math.round(t.baseDist * cycleMod * (0.9 + roll * 0.22));
    const speed = Number((t.baseSpeed * (0.95 + roll * 0.1)).toFixed(2));
    const dur = Math.max(1200, Math.round(dist / speed));
    const elev = Math.round(t.elev * (0.8 + roll * 0.4));
    const kcal = Math.round((dur / 60) * (t.sport === 'cycling' ? 9.5 : 12.6));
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
      power: Math.round(t.power * (0.96 + roll * 0.08)),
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
      avgPower: t.power || null,
    };
  });
}

const ALLOWED_SCENARIOS = new Set<MockFaultScenario>([
  'normal',
  'rate_limit_429',
  'auth_401',
  'revoked_key',
  'upstream_503',
]);

export class MockGarminServerController {
  private server: Server | null = null;
  private port: number;
  private scenario: MockFaultScenario = 'normal';
  private remainingFaults = 0;
  private tokenExchanges = 0;
  private totalRequests = 0;
  private nextLogId = 1;
  private requestLog: MockRequestLogEntry[] = [];
  private activeTokens = new Set<string>();

  constructor(port = 3099) {
    this.port = port;
  }

  private record(method: string, reqPath: string, status: number, note: string) {
    this.totalRequests += 1;
    this.requestLog.unshift({
      id: this.nextLogId++,
      tsUtc: new Date().toISOString(),
      method,
      path: reqPath,
      status,
      note,
    });
    if (this.requestLog.length > 30) {
      this.requestLog.length = 30;
    }
  }

  getUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  isRunning(): boolean {
    return this.server !== null;
  }

  getState(): MockServerState {
    return {
      running: this.isRunning(),
      url: this.getUrl(),
      port: this.port,
      scenario: this.scenario,
      remainingFaults: this.remainingFaults,
      tokenExchanges: this.tokenExchanges,
      totalRequests: this.totalRequests,
      requestLog: [...this.requestLog],
    };
  }

  setScenario(scenario: MockFaultScenario, faultCount?: number): MockServerState {
    if (!ALLOWED_SCENARIOS.has(scenario)) {
      throw new Error(`Unsupported mock scenario: ${scenario}`);
    }
    this.scenario = scenario;
    if (scenario === 'normal') {
      this.remainingFaults = 0;
    } else if (scenario === 'revoked_key') {
      this.remainingFaults = 999;
      this.activeTokens.clear();
    } else {
      this.remainingFaults = Math.max(1, Math.min(20, Math.floor(faultCount ?? 2)));
    }
    return this.getState();
  }

  clearLogs(): void {
    this.requestLog = [];
    this.totalRequests = 0;
    this.tokenExchanges = 0;
  }

  private buildExpressApp() {
    const app = express();
    app.disable('x-powered-by');
    app.use(express.json({ limit: '32kb' }));

    // Control surface (loopback test harness only)
    app.get('/__mock/state', (_req, res) => {
      res.json(this.getState());
    });

    app.post('/__mock/control', (req, res) => {
      if (req.body?.clearLogs === true) {
        this.clearLogs();
      }
      if (typeof req.body?.scenario === 'string') {
        const nextScenario = req.body.scenario as MockFaultScenario;
        if (!ALLOWED_SCENARIOS.has(nextScenario)) {
          res.status(400).json({ error: 'Invalid fault scenario.' });
          return;
        }
        this.setScenario(nextScenario, Number(req.body?.faultCount));
      }
      res.json(this.getState());
    });

    // POST /personalapitoken-service/personal-api/personal-api-key/token
    app.post('/personalapitoken-service/personal-api/personal-api-key/token', (req, res) => {
      const authHeader = req.header('authorization') ?? '';
      if (!authHeader.startsWith('ApiKey ') || authHeader.slice(7).trim().length === 0) {
        this.record('POST', req.path, 401, 'Missing ApiKey header');
        res.status(401).json({ error: 'Missing Authorization: ApiKey <key>' });
        return;
      }
      if (this.scenario === 'revoked_key') {
        this.record('POST', req.path, 401, 'Injected revoked_key fault');
        res.status(401).json({ error: 'Mock API key is revoked or expired.' });
        return;
      }

      const token = makeSyntheticJwt(24 * 3600);
      this.activeTokens.add(token);
      this.tokenExchanges += 1;
      this.record('POST', req.path, 200, 'Issued synthetic 24h JWT');
      res.json({ access_token: token, expires_in: 86400, token_type: 'Bearer' });
    });

    // Bearer auth + fault-injection middleware for all simulated Garmin GET endpoints
    const requireBearerAndInject = (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const auth = req.header('authorization') ?? '';
      if (!auth.startsWith('Bearer ')) {
        this.record(req.method, req.path, 401, 'Missing Bearer JWT');
        res.status(401).json({ error: 'Missing Authorization: Bearer <jwt>' });
        return;
      }
      const token = auth.slice(7).trim();
      if (!this.activeTokens.has(token)) {
        this.record(req.method, req.path, 401, 'Unknown or cleared JWT');
        res.status(401).json({ error: 'Token invalid or expired.' });
        return;
      }

      if (this.scenario === 'rate_limit_429' && this.remainingFaults > 0) {
        this.remainingFaults -= 1;
        this.record(req.method, req.path, 429, `Injected 429 Retry-After: 1 (${this.remainingFaults} left)`);
        res.setHeader('Retry-After', '1');
        res.status(429).json({ error: 'Too Many Requests (mock fault injection).' });
        return;
      }

      if (this.scenario === 'auth_401' && this.remainingFaults > 0) {
        this.remainingFaults -= 1;
        this.activeTokens.delete(token);
        this.record(req.method, req.path, 401, `Injected expired JWT 401 (${this.remainingFaults} left)`);
        res.status(401).json({ error: 'JWT expired (mock fault injection).' });
        return;
      }

      if (this.scenario === 'upstream_503' && this.remainingFaults > 0) {
        this.remainingFaults -= 1;
        this.record(req.method, req.path, 503, `Injected upstream 503 (${this.remainingFaults} left)`);
        res.status(503).json({ error: 'Service temporarily unavailable (mock fault injection).' });
        return;
      }

      next();
    };

    // Profile settings
    app.get('/userprofile-service/userprofile/user-settings', requireBearerAndInject, (req, res) => {
      this.record('GET', req.path, 200, 'Profile settings');
      res.json({
        userData: {
          weight: 71400,
          height: 178,
          measurementSystem: 'metric',
          timeFormat: 'time_twenty_four_hr',
        },
        userSleep: { sleepTime: 82800, wakeTime: 25200 },
      });
    });

    // Activity search
    app.get('/activitylist-service/activities/search/activities', requireBearerAndInject, (req, res) => {
      const start = Math.max(0, Math.floor(Number(req.query.start ?? 0) || 0));
      const limit = Math.min(100, Math.max(1, Math.floor(Number(req.query.limit ?? 50) || 50)));
      const all = buildMockActivities(todayUtcIso());
      const slice = all.slice(start, start + limit);
      this.record('GET', req.path, 200, `Returned ${slice.length} mock activities`);
      res.json(slice);
    });

    // Activity splits / laps (for aerobic decoupling & lap breakdown charts)
    app.get('/activity-service/activity/:activityId/splits', requireBearerAndInject, (req, res) => {
      const id = Number(req.params.activityId);
      if (!Number.isInteger(id) || id <= 0) {
        this.record('GET', req.path, 400, 'Invalid activityId');
        res.status(400).json({ error: 'Invalid activityId' });
        return;
      }
      const all = buildMockActivities(todayUtcIso());
      const act = all.find((a) => a.activityId === id);
      if (!act || id === 999001 || !act.distance || act.distance <= 0) {
        this.record('GET', req.path, 404, `No splits for activity ${id}`);
        res.status(404).json({ error: 'No split data available.' });
        return;
      }
      const lapDist = act.activityType.typeKey === 'cycling' ? 5000 : 1000;
      const lapCount = Math.max(3, Math.min(16, Math.round(act.distance / lapDist)));
      const driftTotal = 0.025 + deterministicHash(`drift:${id}`) * 0.065; // 2.5% - 9% realistic cardiac drift
      const lapDTOs = Array.from({ length: lapCount }, (_, idx) => {
        const progress = lapCount > 1 ? idx / (lapCount - 1) : 0;
        const r = deterministicHash(`lap:${id}:${idx}`);
        const speed = Number((act.averageSpeed * (0.96 + r * 0.08 - progress * 0.015)).toFixed(3));
        const dist = idx === lapCount - 1 ? Math.max(250, act.distance - lapDist * (lapCount - 1)) : lapDist;
        const duration = Number((dist / speed).toFixed(1));
        const avgHr = Math.round(act.averageHR * (0.94 + progress * (0.06 + driftTotal) + (r - 0.5) * 0.02));
        return {
          startTimeGMT: new Date(Date.parse(act.startTimeGMT) + idx * duration * 1000).toISOString(),
          distance: dist,
          duration,
          averageSpeed: speed,
          averageHR: avgHr,
          maxHR: Math.min(act.maxHR + 3, avgHr + 5),
          averageRunCadence: act.averageRunningCadenceInStepsPerMinute
            ? Math.round(act.averageRunningCadenceInStepsPerMinute + (r - 0.5) * 6)
            : null,
          averagePower: act.avgPower ? Math.round(act.avgPower * (0.95 + r * 0.1)) : null,
          elevationGain: Math.round((act.elevationGain / lapCount) * (0.5 + r)),
          intensityType: idx === 0 ? 'WARMUP' : idx === lapCount - 1 ? 'COOLDOWN' : 'ACTIVE',
        };
      });
      this.record('GET', req.path, 200, `${lapDTOs.length} lap splits`);
      res.json({ activityId: id, lapDTOs });
    });

    // Daily stress stats (enforces 28-day cap & injects realistic -1 / -2 sentinels)
    app.get('/usersummary-service/stats/stress/daily/:startDate/:endDate', requireBearerAndInject, (req, res) => {
      const { startDate, endDate } = req.params;
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
        this.record('GET', req.path, 400, 'Invalid date params');
        res.status(400).json({ error: 'Invalid YYYY-MM-DD range.' });
        return;
      }
      const dates = eachDateInclusive(startDate, endDate);
      if (dates.length > 28) {
        this.record('GET', req.path, 400, `Window ${dates.length}d exceeds 28d cap`);
        res.status(400).json({ error: 'Stress range window cannot exceed 28 days.' });
        return;
      }
      const payload = dates.map((calendarDate) => {
        const r = deterministicHash(`stress:${calendarDate}`);
        const rHr = deterministicHash(`rhr:${calendarDate}`);
        // Deliberately return -1 / -2 sentinel values occasionally to prove sentinel stripping works
        const overall = r < 0.08 ? -2 : r < 0.14 ? -1 : Math.round(20 + r * 32);
        // Baseline ~51 bpm with rare realistic +6 to +9 bpm illness/overreaching spike days
        const isSpike = rHr > 0.94;
        const restingHeartRate = isSpike
          ? Math.round(58 + (rHr - 0.94) * 55)
          : Math.round(49 + rHr * 5.2);
        return {
          calendarDate,
          restingHeartRate,
          values: {
            overallStressLevel: overall,
            restingHeartRate,
            restStressDuration: Math.round(22000 + r * 8000),
            lowStressDuration: Math.round(14000 + r * 5000),
            mediumStressDuration: Math.round(5000 + r * 4000),
            highStressDuration: Math.round(1200 + r * 2400),
          },
        };
      });
      this.record('GET', req.path, 200, `${payload.length} stress/rhr days`);
      res.json(payload);
    });

    // HRV daily range
    app.get('/hrv-service/hrv/daily/:startDate/:endDate', requireBearerAndInject, (req, res) => {
      const { startDate, endDate } = req.params;
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
        this.record('GET', req.path, 400, 'Invalid HRV date params');
        res.status(400).json({ error: 'Invalid YYYY-MM-DD range.' });
        return;
      }
      const dates = eachDateInclusive(startDate, endDate);
      if (dates.length > 31) {
        this.record('GET', req.path, 400, `Window ${dates.length}d exceeds 31d cap`);
        res.status(400).json({ error: 'HRV range window cannot exceed 31 days.' });
        return;
      }
      const hrvSummaries = dates
        .filter((d) => deterministicHash(`hrv-skip:${d}`) > 0.08)
        .map((calendarDate) => {
          const r = deterministicHash(`hrv:${calendarDate}`);
          const nightly = Math.round(52 + r * 22);
          const status = nightly >= 58 ? 'BALANCED' : nightly >= 54 ? 'UNBALANCED' : 'LOW';
          return {
            calendarDate,
            lastNightAvg: nightly,
            lastNight5MinHigh: nightly + Math.round(10 + r * 14),
            weeklyAvg: Math.round(61 + (r - 0.5) * 6),
            status,
            baseline: { lowUpper: 53, balancedLow: 57, balancedUpper: 71 },
          };
        });
      this.record('GET', req.path, 200, `${hrvSummaries.length} HRV nights`);
      res.json({ hrvSummaries });
    });

    // Single-day HRV summary
    app.get('/hrv-service/hrv/:date', requireBearerAndInject, (req, res) => {
      const date = req.params.date;
      if (!isValidIsoDate(date)) {
        this.record('GET', req.path, 400, 'Invalid date');
        res.status(400).json({ error: 'Invalid date format.' });
        return;
      }
      const r = deterministicHash(`hrv:${date}`);
      const nightly = Math.round(52 + r * 22);
      this.record('GET', req.path, 200, `HRV ${nightly} ms`);
      res.json({
        hrvSummary: {
          calendarDate: date,
          lastNightAvg: nightly,
          lastNight5MinHigh: nightly + 14,
          weeklyAvg: 62,
          baseline: { lowUpper: 53, balancedLow: 57, balancedUpper: 71 },
          status: nightly >= 58 ? 'BALANCED' : 'UNBALANCED',
        },
      });
    });

    // Sleep daily (returns real 404 tombstone for occasional sparse nights)
    app.get('/sleep-service/sleep/dailySleepData', requireBearerAndInject, (req, res) => {
      const date = String(req.query.date ?? '');
      if (!isValidIsoDate(date)) {
        this.record('GET', req.path, 400, 'Invalid sleep date');
        res.status(400).json({ error: 'Provide ?date=YYYY-MM-DD' });
        return;
      }
      const skipRoll = deterministicHash(`sleep-skip:${date}`);
      if (skipRoll < 0.14) {
        this.record('GET', req.path, 404, `Off-wrist sparse day (${date})`);
        res.status(404).json({ error: 'No sleep data recorded for date.' });
        return;
      }
      const r = deterministicHash(`sleep:${date}`);
      const durationSec = Math.round((6.4 + r * 2.0) * 3600);
      const startMs = Date.parse(`${addDaysIso(date, -1)}T23:00:00Z`) + Math.round(r * 3600 * 1000);
      const endMs = startMs + durationSec * 1000;
      const deepSec = Math.round(durationSec * 0.19);
      const remSec = Math.round(durationSec * 0.23);
      const awakeSec = Math.round(600 + r * 1400);
      const lightSec = Math.max(0, durationSec - deepSec - remSec);
      const score = Math.round(66 + r * 27);

      this.record('GET', req.path, 200, `${(durationSec / 3600).toFixed(1)}h (score ${score})`);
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
          averageRespirationValue: Number((13.0 + r * 2.2).toFixed(1)),
          sleepScores: { overall: { value: score } },
        },
      });
    });

    // Weight range (grams canonical unit, gradual realistic trend across 180d)
    app.get('/weight-service/weight/range/:startDate/:endDate', requireBearerAndInject, (req, res) => {
      const { startDate, endDate } = req.params;
      if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
        this.record('GET', req.path, 400, 'Invalid weight date range');
        res.status(400).json({ error: 'Invalid YYYY-MM-DD range.' });
        return;
      }
      const todayMs = Date.parse(`${todayUtcIso()}T00:00:00Z`);
      const dates = eachDateInclusive(startDate, endDate).filter((_, idx) => idx % 3 === 0);
      const dailyWeightSummaries = dates.map((d) => {
        const daysAgo = Math.max(0, Math.round((todayMs - Date.parse(`${d}T00:00:00Z`)) / 86400000));
        const r = deterministicHash(`weight:${d}`);
        // Gradual 1.5 kg drop over 180 days with realistic hydration noise
        const trendGrams = 70800 + (Math.min(180, daysAgo) / 180) * 1500;
        const grams = Math.round(trendGrams + (r - 0.5) * 850);
        return {
          summaryDate: d,
          latestWeight: {
            timestampGMT: Date.parse(`${d}T06:45:00Z`),
            weight: grams,
            bmi: Number((grams / 1000 / (1.78 * 1.78)).toFixed(1)),
            bodyFat: Number((13.8 + (Math.min(180, daysAgo) / 180) * 1.4 + (r - 0.5) * 0.6).toFixed(1)),
            sourceType: 'INDEX_SCALE',
          },
        };
      });
      this.record('GET', req.path, 200, `${dailyWeightSummaries.length} weigh-ins`);
      res.json({ dailyWeightSummaries });
    });

    // Activity FIT ZIP binary download (404 for manual entry 999001)
    app.get('/download-service/files/activity/:activityId', requireBearerAndInject, (req, res) => {
      const id = Number(req.params.activityId);
      if (!Number.isInteger(id) || id <= 0) {
        this.record('GET', req.path, 400, 'Invalid activityId');
        res.status(400).json({ error: 'Invalid activityId' });
        return;
      }
      if (id === 999001) {
        this.record('GET', req.path, 404, 'Manual activity has no .FIT file');
        res.status(404).json({ error: 'No source file for manual activity.' });
        return;
      }
      const zip = buildSyntheticFitZipBytes();
      this.record('GET', req.path, 200, `Synthetic ZIP (${zip.byteLength}B)`);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${id}.zip"`);
      res.send(zip);
    });

    return app;
  }

  async start(): Promise<MockServerState> {
    if (this.server) return this.getState();
    const app = this.buildExpressApp();
    await new Promise<void>((resolve, reject) => {
      const srv = app.listen(this.port, '127.0.0.1', () => {
        this.server = srv;
        resolve();
      });
      srv.on('error', reject);
    });
    return this.getState();
  }

  async stop(): Promise<MockServerState> {
    if (!this.server) return this.getState();
    const srv = this.server;
    this.server = null;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    return this.getState();
  }
}
