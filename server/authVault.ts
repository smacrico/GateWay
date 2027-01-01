import crypto from 'node:crypto';
import type { AuthStatusView, GarminRegion } from './contracts.ts';
import { REGION_HOSTS } from './contracts.ts';

export class AuthRevokedError extends Error {
  readonly code = 'KEY_EXPIRED_OR_REVOKED';
  constructor(message: string) {
    super(message);
    this.name = 'AuthRevokedError';
  }
}

export interface TokenExchangeResult {
  accessToken: string;
  expUnixSec: number | null;
}

export type TokenExchangeFn = (apiKey: string, regionHost: string) => Promise<TokenExchangeResult>;

export function decodeJwtExpUnix(token: string): number | null {
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { exp?: unknown };
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : null;
  } catch {
    return null;
  }
}

export function sha256Hex(input: string | Uint8Array): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function redactSecrets(message: string, secrets: Array<string | null | undefined>): string {
  let out = message;
  for (const s of secrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [REDACTED]');
  out = out.replace(/ApiKey\s+[^\s"']+/gi, 'ApiKey [REDACTED]');
  return out;
}

export class AuthVault {
  private readonly apiKey: string | null;
  private readonly regionHost: string;
  private readonly loopbackBaseUrl: string | null;
  private readonly expiryTierDays: number;
  private readonly expiresAtUtc: string | null;
  private readonly skewSec = 300; // Proactive refresh at exp - 5m
  private readonly exchangeFn: TokenExchangeFn;
  private readonly nowMs: () => number;

  private cachedToken: string | null = null;
  private cachedExpSec: number | null = null;
  private lastExchangeAtUtc: string | null = null;
  private status: AuthStatusView['status'];
  private inFlight: Promise<string> | null = null;

  constructor(options: {
    apiKey?: string | null;
    region?: GarminRegion;
    loopbackBaseUrl?: string | null;
    expiryTierDays?: number;
    expiresAtUtc?: string | null;
    exchangeFn?: TokenExchangeFn;
    nowMs?: () => number;
  }) {
    const rawKey = (options.apiKey ?? '').trim();
    this.apiKey = rawKey.length > 0 ? rawKey : null;
    this.regionHost = REGION_HOSTS[options.region ?? 'global'];
    this.loopbackBaseUrl = options.loopbackBaseUrl ? validateLoopbackUrl(options.loopbackBaseUrl) : null;
    const tier = options.expiryTierDays ?? 90;
    this.expiryTierDays = [30, 90, 180, 365].includes(tier) ? tier : 90;
    this.expiresAtUtc = options.expiresAtUtc && options.expiresAtUtc.trim() ? options.expiresAtUtc.trim() : null;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.status = this.computeBaseStatus();
    this.exchangeFn =
      options.exchangeFn ??
      ((key, host) => defaultTokenExchange(key, host, this.loopbackBaseUrl));
  }

  private computeBaseStatus(): AuthStatusView['status'] {
    if (!this.apiKey) return 'unconfigured';
    if (this.expiresAtUtc) {
      const daysLeft = (Date.parse(this.expiresAtUtc) - this.nowMs()) / (24 * 3600 * 1000);
      if (daysLeft <= 0) return 'expired';
      if (daysLeft <= 14) return 'expiring_soon';
    }
    return 'active';
  }

  getRegionHost(): string {
    return this.regionHost;
  }

  getLoopbackBaseUrl(): string | null {
    return this.loopbackBaseUrl;
  }

  isConfigured(): boolean {
    return this.apiKey !== null;
  }

  getKnownSecrets(): string[] {
    return [this.apiKey, this.cachedToken].filter((v): v is string => Boolean(v));
  }

  getStatus(): AuthStatusView {
    const daysUntilExpiry = this.expiresAtUtc
      ? Math.floor((Date.parse(this.expiresAtUtc) - this.nowMs()) / (24 * 3600 * 1000))
      : null;
    return {
      configured: this.apiKey !== null,
      regionHost: this.regionHost,
      keyFingerprintPrefix: this.apiKey ? sha256Hex(this.apiKey).slice(0, 8) : null,
      keyExpiryTierDays: this.apiKey ? this.expiryTierDays : null,
      keyExpiresAtUtc: this.expiresAtUtc,
      daysUntilExpiry,
      lastTokenExchangeAt: this.lastExchangeAtUtc,
      lastJwtExpUtc: this.cachedExpSec ? new Date(this.cachedExpSec * 1000).toISOString() : null,
      status: this.status === 'revoked' ? 'revoked' : this.computeBaseStatus(),
    };
  }

  clearCachedToken(): void {
    this.cachedToken = null;
    this.cachedExpSec = null;
  }

  async getBearerToken(forceRefresh = false): Promise<string> {
    if (!this.apiKey) {
      throw new AuthRevokedError('GARMIN_PERSONAL_API_KEY is not configured on the server.');
    }
    if (this.status === 'revoked') {
      throw new AuthRevokedError('Garmin Personal API key was revoked or rejected.');
    }

    const nowSec = Math.floor(this.nowMs() / 1000);
    if (!forceRefresh && this.cachedToken && this.cachedExpSec && this.cachedExpSec - this.skewSec > nowSec) {
      return this.cachedToken;
    }

    // Single-flight mutex guarantees N concurrent callers issue exactly 1 POST /token.
    if (this.inFlight) {
      return this.inFlight;
    }

    this.inFlight = (async () => {
      try {
        const res = await this.exchangeFn(this.apiKey!, this.regionHost);
        const decodedExp = res.expUnixSec ?? decodeJwtExpUnix(res.accessToken) ?? nowSec + 23 * 3600;
        this.cachedToken = res.accessToken;
        this.cachedExpSec = decodedExp;
        this.lastExchangeAtUtc = new Date(this.nowMs()).toISOString();
        this.status = this.computeBaseStatus();
        return res.accessToken;
      } catch (err) {
        this.clearCachedToken();
        if (err instanceof AuthRevokedError) {
          this.status = 'revoked';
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
}

const ALLOWED_TOKEN_HOSTS = new Set<string>(Object.values(REGION_HOSTS));

export function validateLoopbackUrl(raw: string): string {
  const parsed = new URL(raw);
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1' || !parsed.port) {
    throw new Error('Mock loopback base URL must be http://127.0.0.1:<port>.');
  }
  return `http://127.0.0.1:${parsed.port}`;
}

async function defaultTokenExchange(
  apiKey: string,
  regionHost: string,
  loopbackBaseUrl: string | null = null
): Promise<TokenExchangeResult> {
  let baseUrl: string;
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
    method: 'POST',
    headers: {
      Authorization: `ApiKey ${apiKey}`,
      Accept: 'application/json, text/plain',
    },
  });

  if (resp.status === 401 || resp.status === 403) {
    throw new AuthRevokedError(`Garmin /token rejected API key with HTTP ${resp.status}.`);
  }
  if (!resp.ok) {
    throw new Error(`Garmin /token returned HTTP ${resp.status}.`);
  }

  const text = (await resp.text()).trim();
  let token = text;
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const candidate = parsed.access_token ?? parsed.token ?? parsed.accessToken;
      if (typeof candidate === 'string' && candidate.length > 0) {
        token = candidate;
      }
    } catch {
      // fall back to raw text check
    }
  }
  if (!token || token.length < 16) {
    throw new Error('Garmin /token returned an empty or unexpected token payload.');
  }
  return {
    accessToken: token,
    expUnixSec: decodeJwtExpUnix(token),
  };
}
