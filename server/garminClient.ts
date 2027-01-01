import { REGION_HOSTS } from './contracts.ts';
import type { IsoDate, RawApiEnvelope, RawBinaryEnvelope } from './contracts.ts';
import { AuthRevokedError, AuthVault, redactSecrets, sha256Hex } from './authVault.ts';

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string> }) => Promise<{
  status: number;
  ok: boolean;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface BackoffOptions {
  baseMs: number;
  capMs: number;
  maxAttempts: number;
  sleepFn?: (ms: number) => Promise<void>;
  randFn?: () => number;
}

const ALLOWED_HOSTS = new Set<string>(Object.values(REGION_HOSTS));

export function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.round(numeric * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

export function computeFullJitterDelayMs(attempt: number, baseMs: number, capMs: number, randFn = Math.random): number {
  const ceiling = Math.min(capMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  return Math.round(ceiling * randFn());
}

export class GarminReadOnlyClient {
  readonly vault: AuthVault;
  private readonly fetchImpl: FetchLike;
  private readonly backoff: Required<BackoffOptions>;
  private readonly pacingDelayMs: number;

  requestsMade = 0;
  rateLimitHits = 0;
  lastBackoffDelaysMs: number[] = [];

  constructor(options: {
    vault: AuthVault;
    fetchImpl?: FetchLike;
    backoff?: Partial<BackoffOptions>;
    pacingDelayMs?: number;
  }) {
    this.vault = options.vault;
    this.fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
    this.pacingDelayMs = options.pacingDelayMs ?? 150;
    this.backoff = {
      baseMs: options.backoff?.baseMs ?? 2000,
      capMs: options.backoff?.capMs ?? 120000,
      maxAttempts: options.backoff?.maxAttempts ?? 5,
      sleepFn: options.backoff?.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      randFn: options.backoff?.randFn ?? Math.random,
    };
  }

  private buildUrl(pathname: string): string {
    if (!pathname.startsWith('/')) {
      throw new Error('Garmin API path must start with /');
    }
    const loopback = this.vault.getLoopbackBaseUrl();
    if (loopback) {
      const url = new URL(`${loopback}${pathname}`);
      if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:') {
        throw new Error('Mock URL escaped 127.0.0.1 loopback origin.');
      }
      return url.toString();
    }
    const host = this.vault.getRegionHost();
    if (!ALLOWED_HOSTS.has(host)) {
      throw new Error(`Disallowed Garmin API host: ${host}`);
    }
    const url = new URL(`https://${host}${pathname}`);
    if (url.hostname !== host || url.protocol !== 'https:') {
      throw new Error('Resolved URL escaped allowlisted Garmin HTTPS origin.');
    }
    return url.toString();
  }

  private async requestWithGuards(pathname: string, accept: string): Promise<{
    status: number;
    headers: { get(name: string): string | null };
    text: () => Promise<string>;
    arrayBuffer: () => Promise<ArrayBuffer>;
  }> {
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
        method: 'GET', // Read-only enforcement
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: accept,
        },
      });

      if (resp.status === 401 && !retried401) {
        retried401 = true;
        this.vault.clearCachedToken();
        await this.vault.getBearerToken(true);
        continue;
      }

      if (resp.status === 401) {
        throw new AuthRevokedError('HTTP 401 persisted after single-flight token refresh.');
      }

      if (resp.status === 429 || (resp.status >= 500 && resp.status < 600)) {
        if (resp.status === 429) this.rateLimitHits += 1;
        attempt += 1;
        if (attempt > this.backoff.maxAttempts) {
          const safeErr = redactSecrets(
            `Exhausted ${this.backoff.maxAttempts} retries after HTTP ${resp.status} on ${pathname}`,
            this.vault.getKnownSecrets()
          );
          throw new Error(safeErr);
        }
        const retryAfter = resp.status === 429 ? parseRetryAfterMs(resp.headers.get('retry-after')) : null;
        const delayMs =
          retryAfter !== null
            ? Math.min(this.backoff.capMs, retryAfter)
            : computeFullJitterDelayMs(attempt, this.backoff.baseMs, this.backoff.capMs, this.backoff.randFn);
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

  async getJson<T = unknown>(endpointKey: string, pathname: string): Promise<RawApiEnvelope<T>> {
    const resp = await this.requestWithGuards(pathname, 'application/json');
    const fetchedAtUtc = new Date().toISOString();

    if (resp.status === 404) {
      return {
        status: 404,
        data: null,
        rawText: '',
        contentSha256: sha256Hex('404_TOMBSTONE'),
        byteLength: 0,
        fetchedAtUtc,
        endpointKey,
      };
    }

    const rawText = await resp.text();
    const contentSha256 = sha256Hex(rawText);
    const data = rawText ? (JSON.parse(rawText) as T) : null;
    return {
      status: 200,
      data,
      rawText,
      contentSha256,
      byteLength: Buffer.byteLength(rawText, 'utf8'),
      fetchedAtUtc,
      endpointKey,
    };
  }

  async downloadActivityFitZip(activityId: number): Promise<RawBinaryEnvelope> {
    if (!Number.isInteger(activityId) || activityId <= 0) {
      throw new Error('Invalid activityId for FIT archive download.');
    }
    const resp = await this.requestWithGuards(
      `/download-service/files/activity/${activityId}`,
      'application/zip, application/octet-stream'
    );
    const fetchedAtUtc = new Date().toISOString();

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
      contentType: resp.headers.get('content-type'),
      fetchedAtUtc,
    };
  }

  getUserProfileSettings() {
    return this.getJson('user_profile', '/userprofile-service/userprofile/user-settings');
  }

  getActivities(start = 0, limit = 50) {
    const safeStart = Math.max(0, Math.floor(start));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    return this.getJson<unknown[]>(
      'activities_list',
      `/activitylist-service/activities/search/activities?start=${safeStart}&limit=${safeLimit}`
    );
  }

  getDailyStressRange(startDate: IsoDate, endDate: IsoDate) {
    return this.getJson<unknown[]>(
      'stress_range',
      `/usersummary-service/stats/stress/daily/${encodeURIComponent(startDate)}/${encodeURIComponent(endDate)}`
    );
  }

  getSleepDay(date: IsoDate) {
    return this.getJson('sleep_daily', `/sleep-service/sleep/dailySleepData?date=${encodeURIComponent(date)}`);
  }

  getHrvRange(startDate: IsoDate, endDate: IsoDate) {
    return this.getJson('hrv_range', `/hrv-service/hrv/daily/${encodeURIComponent(startDate)}/${encodeURIComponent(endDate)}`);
  }

  getWeightRange(startDate: IsoDate, endDate: IsoDate) {
    return this.getJson('weight_range', `/weight-service/weight/range/${encodeURIComponent(startDate)}/${encodeURIComponent(endDate)}`);
  }

  getActivitySplits(activityId: number) {
    if (!Number.isInteger(activityId) || activityId <= 0) {
      throw new Error('Invalid activityId for activity splits request.');
    }
    return this.getJson('activity_splits', `/activity-service/activity/${activityId}/splits`);
  }
}
