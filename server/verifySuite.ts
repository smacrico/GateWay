import {
  averageStressSamples,
  computeHrvBaselineMetrics,
  computeSleepDurationSecFromUtc,
} from './analyticsCore.ts';
import { AuthRevokedError, AuthVault, redactSecrets } from './authVault.ts';
import { GarminReadOnlyClient } from './garminClient.ts';
import type { FetchLike } from './garminClient.ts';
import { SqliteStore } from './sqliteStore.ts';
import { SyncEngine } from './syncEngine.ts';

export interface VerificationResult {
  id: string;
  category: string;
  scenario: string;
  passed: boolean;
  durationMs: number;
  evidence: string;
}

function makeFakeResponse(status: number, body: string, headers: Record<string, string> = {}) {
  const lowerHeaders = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (n: string) => lowerHeaders[n.toLowerCase()] ?? null },
    text: async () => body,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  };
}

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

async function runCase(
  id: string,
  category: string,
  scenario: string,
  fn: () => Promise<string>
): Promise<VerificationResult> {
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
      evidence: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runVerificationSuite(): Promise<{
  passedCount: number;
  totalCount: number;
  executedAtUtc: string;
  results: VerificationResult[];
}> {
  const results: VerificationResult[] = [];

  results.push(
    await runCase('TC-01', 'Auth & Expiry', 'Expired JWT single-flight mutex (4 parallel callers)', async () => {
      let exchangeCalls = 0;
      const nowSec = Math.floor(Date.now() / 1000);
      const vault = new AuthVault({
        apiKey: 'synthetic_test_key_001',
        exchangeFn: async () => {
          exchangeCalls += 1;
          await new Promise((r) => setTimeout(r, 15));
          return { accessToken: `jwt_token_${exchangeCalls}`, expUnixSec: nowSec + 3600 };
        },
      });
      const tokens = await Promise.all([
        vault.getBearerToken(),
        vault.getBearerToken(),
        vault.getBearerToken(),
        vault.getBearerToken(),
      ]);
      assert(exchangeCalls === 1, `Expected 1 exchange call, saw ${exchangeCalls}`);
      assert(new Set(tokens).size === 1, 'Expected all callers to share identical JWT');
      return `4 parallel callers issued exactly ${exchangeCalls} token exchange under mutex.`;
    })
  );

  results.push(
    await runCase('TC-02', 'Auth & Expiry', 'Revoked Personal API key halts cleanly', async () => {
      const vault = new AuthVault({
        apiKey: 'synthetic_revoked_key',
        exchangeFn: async () => {
          throw new AuthRevokedError('HTTP 401 rejected key');
        },
      });
      let threwRevoked = false;
      try {
        await vault.getBearerToken();
      } catch (err) {
        threwRevoked = err instanceof AuthRevokedError;
      }
      assert(threwRevoked, 'Expected AuthRevokedError');
      assert(vault.getStatus().status === 'revoked', 'Expected vault status = revoked');
      return 'Transitioned cleanly to revoked status without retry loop.';
    })
  );

  results.push(
    await runCase('TC-03', 'Rate Limiting', '429 Storm with Retry-After & full jitter backoff', async () => {
      let callCount = 0;
      const mockFetch: FetchLike = async () => {
        callCount += 1;
        if (callCount === 1) return makeFakeResponse(429, '', { 'Retry-After': '3' });
        if (callCount === 2) return makeFakeResponse(429, '');
        return makeFakeResponse(200, JSON.stringify([{ calendarDate: '2026-12-30' }]));
      };
      const vault = new AuthVault({
        apiKey: 'synthetic_key_429',
        exchangeFn: async () => ({ accessToken: 'fake_jwt_429', expUnixSec: Math.floor(Date.now() / 1000) + 3600 }),
      });
      const slept: number[] = [];
      const client = new GarminReadOnlyClient({
        vault,
        fetchImpl: mockFetch,
        pacingDelayMs: 0,
        backoff: {
          baseMs: 2000,
          capMs: 60000,
          maxAttempts: 4,
          randFn: () => 0.5,
          sleepFn: async (ms) => {
            slept.push(ms);
          },
        },
      });
      const res = await client.getDailyStressRange('2026-12-24', '2026-12-30');
      assert(res.status === 200, 'Expected eventual 200');
      assert(slept[0] === 3000, `Expected Retry-After 3000ms, got ${slept[0]}`);
      assert(slept[1] === 2000, `Expected jittered 2000ms, got ${slept[1]}`);
      assert(client.rateLimitHits === 2, `Expected 2 rateLimitHits, got ${client.rateLimitHits}`);
      return `Honored Retry-After (${slept[0]}ms) then full-jitter (${slept[1]}ms); recovered on call #${callCount}.`;
    })
  );

  results.push(
    await runCase('TC-04', 'Idempotency', 'Duplicate backfill produces 0 new archive rows', async () => {
      const store = new SqliteStore({ dbPath: ':memory:' });
      try {
        const engine = new SyncEngine(store, '/tmp/gateway-verify-unused');
        const vault = new AuthVault({
          apiKey: 'synthetic_idem_key',
          exchangeFn: async () => ({ accessToken: 'fake_jwt_idem', expUnixSec: Math.floor(Date.now() / 1000) + 3600 }),
        });
        const mockFetch: FetchLike = async (url) => {
          if (url.includes('/stress/')) {
            return makeFakeResponse(200, JSON.stringify([{ calendarDate: '2026-12-30', values: { overallStressLevel: 26 } }]));
          }
          if (url.includes('/hrv/')) {
            return makeFakeResponse(200, JSON.stringify({ hrvSummaries: [{ calendarDate: '2026-12-30', lastNightAvg: 64, status: 'BALANCED' }] }));
          }
          if (url.includes('/sleep/')) {
            return makeFakeResponse(404, '');
          }
          return makeFakeResponse(200, JSON.stringify([]));
        };
        const client = new GarminReadOnlyClient({ vault, fetchImpl: mockFetch, pacingDelayMs: 0 });
        const run1 = await engine.runSync(client, { mode: 'backfill', days: 2, archiveToDisk: false });
        const run2 = await engine.runSync(client, { mode: 'backfill', days: 2, archiveToDisk: false });
        assert(run1.newArchiveFiles > 0, 'Expected run 1 to store payloads');
        assert(run2.newArchiveFiles === 0, `Expected 0 new archive rows on duplicate run, got ${run2.newArchiveFiles}`);
        return `Run 1 indexed ${run1.newArchiveFiles} unique payloads; duplicate Run 2 indexed 0.`;
      } finally {
        store.close();
      }
    })
  );

  results.push(
    await runCase('TC-05', 'Sparse / Null DTOs', 'Strips -1/-2 Garmin stress sentinels & guards HRV warm-up', async () => {
      const cleaned = averageStressSamples([-1, -2, 24, null, 36]);
      assert(cleaned.avg === 30, `Expected avg 30, got ${cleaned.avg}`);
      assert(cleaned.droppedSentinels === 2, `Expected 2 dropped sentinels, got ${cleaned.droppedSentinels}`);
      const hrvOut = computeHrvBaselineMetrics(
        [{ calendar_date: '2026-12-30', last_night_avg_ms: 62 }],
        new Date().toISOString()
      );
      const zRow = hrvOut.find((r) => r.metric_key === 'hrv_zscore');
      assert(zRow?.value_num === null && zRow?.confidence_label === 'warm_up', 'Expected warm_up null z-score');
      return `Dropped ${cleaned.droppedSentinels} sentinels (avg=${cleaned.avg}); single-day HRV tagged warm_up.`;
    })
  );

  results.push(
    await runCase('TC-06', 'DST / Timezones', 'Sleep duration computed from UTC epoch across DST jump', async () => {
      // 2026-03-08 US spring-forward: 01:30 PST (09:30 UTC) -> 09:00 PDT (16:00 UTC) = 6.5h actual sleep
      const startUtc = Date.parse('2026-03-08T09:30:00Z');
      const endUtc = Date.parse('2026-03-08T16:00:00Z');
      const dur = computeSleepDurationSecFromUtc(startUtc, endUtc);
      assert(dur === 23400, `Expected 23400s (6.5h), got ${dur}`);
      return 'Computed exact 6.5h (23,400s) across spring-forward boundary instead of 7.5h local clock diff.';
    })
  );

  results.push(
    await runCase('TC-07', 'FIT Integrity', 'Handles 404 manual activity without throwing', async () => {
      const vault = new AuthVault({
        apiKey: 'synthetic_fit_key',
        exchangeFn: async () => ({ accessToken: 'fake_jwt_fit', expUnixSec: Math.floor(Date.now() / 1000) + 3600 }),
      });
      const client = new GarminReadOnlyClient({
        vault,
        fetchImpl: async () => makeFakeResponse(404, ''),
        pacingDelayMs: 0,
      });
      const env = await client.downloadActivityFitZip(999999);
      assert(env.status === 404 && env.bytes === null, 'Expected clean 404 null binary envelope');
      return 'Manual/non-FIT activity returned clean status=404 tombstone envelope.';
    })
  );

  results.push(
    await runCase('TC-08', 'Secret Hygiene', 'Redacts ApiKey & Bearer JWT from error strings', async () => {
      const secretKey = 'SECRET_API_KEY_VALUE_12345';
      const fakeJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signaturePart';
      const redacted = redactSecrets(
        `Failed call Authorization: ApiKey ${secretKey} and Bearer ${fakeJwt}`,
        [secretKey, fakeJwt]
      );
      assert(!redacted.includes(secretKey), 'Raw API key leaked');
      assert(!redacted.includes(fakeJwt), 'Raw JWT leaked');
      return 'Both ApiKey and Bearer JWT tokens masked to [REDACTED].';
    })
  );

  const passedCount = results.filter((r) => r.passed).length;
  return {
    passedCount,
    totalCount: results.length,
    executedAtUtc: new Date().toISOString(),
    results,
  };
}
