# GateWay Architecture

This document captures the technical architecture, security boundaries, data lifecycle, SQLite warehouse design, analytics engines, first-run initialization sequence, and deployment topologies (including Vercel compatibility) for **GateWay**, a single-user personal telemetry platform centered on the **Garmin Connect Personal API** (`personal.connectapi.garmin.com`).

> **Specification Discipline:** Any unconfirmed Garmin field name, query-window bound, rate-limit ceiling, or regional parity detail (`connect.garmin.cn`) is explicitly tagged `[VERIFY IN SWAGGER/DOCS]` inside the application audit dataset (`src/data/apiCatalog.ts`) and must be validated against your own account's OpenAPI snapshot during Milestone 1.

---

## 1. Architectural Principles & Scope

- **Single-User Personal Warehouse:** Designed for local, single-owner analytics—not multi-tenant SaaS.
- **Read-Only Source Authority:** Garmin Connect remains the authoritative writer. The ingestion client enforces `GET`-only requests against Garmin data services (with one exception: `POST /personalapitoken-service/personal-api/personal-api-key/token` for key-to-JWT exchange).
- **Immutable Raw First:** Raw JSON payloads (gzipped) and original binary `.ZIP`/`.FIT` downloads are archived content-addressed on disk *before* normalization so parsers and analytical models can always be re-run without re-polling Garmin.
- **Isolated Derived Layer:** Pure, deterministic physiological engines write versioned outputs (`algorithm_version`) into `derived_metrics`. Rebuilding `derived_metrics` (e.g., when changing `athlete_targets.sleep_goal_hrs`) never alters canonical telemetry tables or user journal notes.
- **User-Authored & Quarantine Preservation:** Personal `journal_entries`, `athlete_targets`, and `quarantine_imports` are stored outside `source_origin = 'garmin_mock'` scoping so clearing simulated telemetry never erases subjective notes, athlete goals, or staged external files.
- **Zero-Trust Browser Boundary:** The React frontend (`src/`) never handles raw API keys, bearer JWTs, SQLite drivers, or direct external API requests.

---

## 2. System Topology

```text
  Garmin Connect Personal API              Local Mock Garmin Server
  (personal.connectapi.garmin.com / .cn)   (http://127.0.0.1:3099)
              ▲                                     ▲
              │ HTTPS GET (+ POST /token)           │ Loopback-only HTTP override
              │ Strict HTTPS allowlist              │ (validateLoopbackUrl guard)
              └───────────────┬─────────────────────┘
                              │
┌─────────────────────────────┴──────────────────────────┐
│  Node.js 22+ Server (server.ts — Express)              │
│                                                        │
│  authVault.ts        ──► env secret, JWT exp, mutex    │
│  garminClient.ts     ──► 401 re-auth, 429 jitter, 404  │
│  syncEngine.ts       ──► chunking, dedupe, recompute   │
│  analyticsCore.ts    ──► pure math (0 I/O)             │
│  sqliteStore.ts      ──► node:sqlite (WAL, STRICT DDL) │
│  mockGarminServer.ts ──► embedded fault-injecting mock │
│                                                        │
│  REST API: /api/health, /api/status, /api/telemetry,   │
│  /api/activities/:id/detail, /api/export/:dataset,     │
│  /api/journal, /api/targets, /api/quarantine/*,        │
│  /api/sync/*, /api/db/*, /api/mock/*, /api/tests/run   │
└───────┬──────────────────────────┬─────────────────────┘
        │                          │
        ▼                          ▼
  data/ (gitignored)        React SPA (src/) — jHeel Stillwater Themes
  ├─ raw/json/*.json.gz     ├─ Live Dashboard (5 tabs, synced custom/preset range)
  ├─ raw/fit/*.zip          │  ├─ Overview (brief, alerts, weekly, readiness, HRV trends)
  ├─ quarantine/*           │  ├─ Recovery (HRV band/z, strain/recovery modal, sleep, weight)
  ├─ db/gateway.sqlite      │  ├─ Load & Activities (PMC, ACWR, HR zones, taper, calendar)
  └─ backups/*.sqlite       │  ├─ Correlations & Journal (Pearson, tag impact, targets)
                            │  └─ Sync & Ops (status, mock, sync, TC-01..08, quarantine)
  Optional Sidecar:         └─ Blueprint Views (Executive Overview, 01–06 + .md export)
  workers/fit-parser/
  parse_fit.py (Python 3.12+)
```

---

## 3. First-Run Initialization Sequence

When `server.ts` starts against an empty or missing `DATA_DIR`:

1. **Environment Hydration:** `dotenv/config` loads `.env` (`PORT`, `DATA_DIR`, `MOCK_GARMIN_PORT`, `GARMIN_REGION`, `GARMIN_KEY_TTL_DAYS`, `GARMIN_KEY_EXPIRES_AT`, `GARMIN_PERSONAL_API_KEY`).
2. **SQLite Bootstrap (`SqliteStore` constructor):**
   - Ensures `DATA_DIR/db/` exists.
   - Opens `gateway.sqlite` via native `node:sqlite`, sets `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and `PRAGMA busy_timeout = 5000`.
   - Applies `schemas/migrations/0001_init.sql` idempotently (`CREATE TABLE IF NOT EXISTS` / views).
   - Runs additive `CREATE TABLE IF NOT EXISTS` DDL for `journal_entries`, `athlete_targets`, and `quarantine_imports` so existing database files upgrade safely without destructive migrations.
   - Seeds default `athlete_targets` if absent (`sleep_goal_hrs = 7.5`, `weekly_hours_target = 7.0`, `weekly_distance_km_target = 45.0`, `weight_goal_kg = 70.5`, `resting_hr_baseline_bpm = NULL`, `max_hr_bpm = 188`).
3. **Auth Vault Hydration:** Constructs `AuthVault` from environment secrets (never browser input) and persists non-secret metadata (expiry tier, region host, 8-char SHA-256 fingerprint prefix, status) to `auth_metadata`.
4. **Sync Engine & Mock Controller Init:** Instantiates `SyncEngine(store, DATA_DIR)` and `MockGarminServerController(MOCK_PORT)` (mock server stays stopped until requested by the user or `target: 'mock'` sync).
5. **Express & Vite/Static Binding:**
   - In development (`npm run dev`), mounts Vite middleware for the React SPA alongside `/api/*`.
   - In production (`npm start`), serves pre-built assets from `dist/` with SPA fallback routing to `dist/index.html`.
   - Listens on `0.0.0.0:${PORT}` (default `3000`).
6. **First Telemetry Load:**
   - **Mock path:** `POST /api/sync/run` with `{ mode: 'backfill', days: 90 | 180, target: 'mock' }` auto-starts the loopback mock server, syncs normalized `garmin_mock` rows, and executes `recomputeAllDerived()`.
   - **Live path:** With `GARMIN_PERSONAL_API_KEY` set, `POST /api/sync/run` with `{ mode: 'incremental' | 'backfill', target: 'live' }` exchanges the key for a 24h JWT, archives raw gzipped payloads to `data/raw/json/`, upserts canonical `garmin_api` rows, and executes `recomputeAllDerived()`.

---

## 4. Target Monorepo vs. Current Single-Repo Layout

The repository runs as a unified Node.js/Vite project (`server/`, `src/`, `schemas/`, `scripts/`, `workers/`) for rapid local execution. The **03. Monorepo Structure** blueprint view defines the long-term `pnpm` workspace target layout:

- `packages/contracts` — Pure TS DTOs and Zod validators (zero internal dependencies).
- `packages/auth-vault` — OS keychain integration, JWT caching, single-flight refresh lock.
- `packages/garmin-client` — Read-only REST client, retry/backoff policies, endpoint registry.
- `packages/sync-engine` — Chunking, watermarks, SHA-256 deduplication, atomic archival.
- `packages/db` — SQLite WAL connection, migrations, parameterized repositories, atomic backups.
- `packages/analytics-core` — Pure, DB-agnostic engines (`pmcEngine`, `hrvBaseline`, `sleepDebt`, `decoupling`, `strainRecovery`, `readiness`).
- `apps/web`, `apps/api`, `apps/cli` — Runnable surfaces enforcing strictly acyclic imports (`apps/web` may never import `garmin-client`, `auth-vault`, or `db`).
- `workers/fit-parser` — Isolated Python 3.12+ sidecar reading `data/raw/fit/` read-only.

---

## 5. API Capability Tiers & Supplemental Quarantine

### Three Truth Layers
1. **Native JSON (`personal.connectapi.garmin.com`):** Daily wellness summaries, sleep staging/scores, HRV nightly/weekly summaries, Body Battery, stress stats, resting/daily HR, SpO2, steps, VO2 max, fitness age, hydration, weight, nutrition logs, user settings, HR zones, optional cycle tracking, activity lists/summaries/splits, and read-only workouts.
2. **`.FIT`-Unlockable (`/download-service/files/activity/{activityId}`):** Lossless 1Hz GPS/HR/power/cadence/altitude/temperature records, exact lap triggers, running dynamics (GCT, vertical oscillation, stride length), event messages, Connect IQ developer fields, and `device_info` (serial/product/firmware for cutover detection).
3. **Hard API Gaps:** No write/upload/workout-push endpoints, no raw beat-to-beat RR/BBI interval streams, no webhooks (pull-only), no refresh tokens, no social/badges/gear-wear services, and potential absence of Health Snapshot/ECG raw waveforms (`[VERIFY IN SWAGGER/DOCS]`).

### Supplemental Quarantine Rules
External exports (`.csv`, `.fit`, `.zip` uploads via **Sync & Ops → QuarantineImportPanel**) never write directly into canonical API tables. Instead, `POST /api/quarantine/import` validates filename extensions and magic bytes (`.FIT`, `PK` ZIP signature, UTF-8 CSV structure/headers with null-byte rejection), enforces a 5 MB decoded limit and SHA-256 deduplication, writes atomically to `data/quarantine/<sha256-prefix>.<ext>` under strict directory containment, and tracks triage state (`staged | approved_archive | rejected`) inside the isolated `quarantine_imports` SQLite table.

---

## 6. Auth, Token Lifecycle & Rate-Limit State Machine

Implementation: `server/authVault.ts` & `server/garminClient.ts`.

- **API Key Storage:** User selects 30, 90, 180, or 365-day expiration in Garmin Connect Web (one-time display). Server reads `GARMIN_PERSONAL_API_KEY` from environment secrets (or Windows Credential Manager locally via `scripts/rotate-key.ps1`). Only the first 8 hex chars of `SHA-256(key)` are stored in `auth_metadata`.
- **JWT Lifecycle:** Bearer tokens last up to **24 hours** with **no refresh token**. `AuthVault` decodes the JWT `exp` claim and proactively refreshes when `now >= exp - 300s`.
- **Single-Flight Mutex:** Concurrent requests share a single in-flight `Promise<string>` exchange so `N` parallel callers trigger exactly `1` `POST /token` request.
- **`401` Recovery:** Clears cached token, acquires mutex, refreshes once, retries the failed `GET` once. If `/token` itself returns `401` or `403`, transitions immediately to `revoked` and halts with zero retry spam.
- **`429` & `5xx` Backoff:** Honors `Retry-After` headers (seconds or HTTP-date) when present; otherwise applies bounded full-jitter exponential backoff:
  ```text
  delayMs = random(0, min(capMs, baseMs * 2^(attempt - 1)))
  ```
  Defaults: `baseMs = 2000`, `capMs = 120000`, `maxAttempts = 5`, with sequential pacing between calls.
- **Secret Redaction:** `redactSecrets()` scrubs known keys, `Bearer <jwt>`, and `ApiKey <key>` values before recording `error_summary` or returning HTTP errors.

### Zero-Downtime Key Rotation
1. Pre-expiry warning triggers at `T-14d` / `T-7d` / `T-1d` (from non-secret `auth_metadata`).
2. Generate replacement key in Garmin Connect Web.
3. Run `scripts/rotate-key.ps1` (validates `POST /token` in memory *before* updating the vault).
4. After the next clean incremental sync, revoke the superseded key inside Garmin Connect Web.

---

## 7. Sync Engine, Archival & SQLite Schema

Implementation: `server/syncEngine.ts`, `server/sqliteStore.ts`, `schemas/migrations/0001_init.sql`.

### Reliability Guarantees
- **Safe Query Chunking:** Stress ranges use 7-day chunks; HRV ranges use 14-day chunks; weight ranges sync via `weight_range`; activities paginate `start`/`limit` (max 100).
- **Watermark Overlap:** Incremental runs re-fetch `latest_date - 3 days` to capture delayed Garmin sleep edits or late watch syncs.
- **SHA-256 Deduplication:** `raw_payloads` enforces `UNIQUE (endpoint_key, subject_key, content_sha256)`. Re-running an identical backfill writes zero duplicate files or rows.
- **`404` Tombstoning:** Missing sparse days (off-wrist sleep, manual activities without `.FIT`) store a `404` marker in `raw_payloads` rather than failing the run.
- **Atomic File Writes:** Gzipped raw payloads write to `*.tmp` and `fs.renameSync()` into `data/raw/json/<endpoint>/<year>/` with strict `DATA_DIR + path.sep` containment.
- **WAL & Atomic Backups:** Database runs in `WAL` mode with `STRICT` tables, `foreign_keys = ON`, and `busy_timeout = 5000`. Daily backups execute `VACUUM INTO ?` inside `data/backups/`—never raw file-copying an active WAL file.
- **Provenance-Scoped Cleanup:** `clearMockData()` runs inside a transaction deleting `source_origin = 'garmin_mock'` rows across `daily_summaries`, `sleep_sessions`, `hrv_daily`, `activities`, `weight_logs`, and `nutrition_logs`, prunes unreferenced `raw_payloads` entries, **preserves `journal_entries`, `athlete_targets`, and `quarantine_imports`**, and triggers deterministic `recomputeAllDerived()`.

### Schema Layers
| Layer | Tables / View | Role |
| :--- | :--- | :--- |
| **Control Plane** | `auth_metadata`, `sync_runs`, `sync_watermarks` | Non-secret auth state, audit trail, resumable cursors. |
| **Immutable Archive** | `raw_payloads`, `fit_artifacts` | Content-addressed payload & `.ZIP`/`.FIT` index + parse state. |
| **Quarantine Staging** | `quarantine_imports` | Hash-deduplicated local `.csv`/`.fit`/`.zip` uploads (`staged`, `approved_archive`, `rejected`), magic-byte status & CSV summary metadata, strictly isolated from canonical telemetry. |
| **Canonical Telemetry** | `daily_summaries`, `sleep_sessions`, `hrv_daily`, `body_battery_intervals`, `activities`, `activity_laps`, `weight_logs`, `nutrition_logs` | Normalized facts; Garmin negative sentinels (`-1`, `-2`) converted to `NULL`. |
| **User Context (Preserved)** | `journal_entries`, `athlete_targets` | Daily tags (`illness`, `travel`, `alcohol`, `sore_legs`, `late_meal`, `caffeine`, `high_stress`, `race_day`), notes, mood/soreness (1–5), and customizable targets (`sleep_goal_hrs`, weekly hours/km, weight goal, optional RHR baseline override, max HR). |
| **Derived Analytics** | `derived_metrics`, `v_daily_readiness_overview` | Versioned, fully rebuildable outputs joined cleanly for read views. |

---

## 8. Pure Analytics Engine & Client-Side Explorers

### Server-Side Pure Engines (`server/analyticsCore.ts`, zero I/O)
- **Sentinel Stripping (`stripGarminSentinel`):** Negative Garmin values (`-1` unmeasurable, `-2` off-wrist) become `null`. Missing wear days are never coerced to `0`.
- **HRV Baseline (`hrv-z-v1.0`):** Rolling 7-day average, 28-day baseline mean/SD (`mean28Ms`, `sd28Ms`, `n28`), and z-score. Emits `confidence_label = 'warm_up'` with `value_num = null` until at least 14 valid overnight readings exist (`high` at `>= 21`).
- **Sleep Debt (`sleep-debt-v1.0`):** Computes duration strictly from UTC epoch timestamps (`sleep_end_utc_ms - sleep_start_utc_ms`) to eliminate DST skew. Reads the user's configured `athlete_targets.sleep_goal_hrs` inside `SyncEngine.recomputeAllDerived()` so updating the sleep target immediately recalculates historical 7-day debt.
- **PMC (`pmc-v1.0`):** Exponentially weighted `CTL` (42d), `ATL` (7d), and `TSB = CTL - ATL`. Tagged `warm_up` until day 42.
- **Weight Trend (`weight-ewma-v1.0`):** Converts canonical Garmin grams to kg before applying EWMA smoothing (`alpha = 0.12`).
- **Strain vs. Recovery Reserve:** Summarizes acute workout load, passive stress, and sleep debt against resting HRV reserves; exposes component shares for the interactive breakdown modal.
- **Training Readiness Composite:** Combines sleep, recovery reserve, acute load, and stress history into a single readiness score with confidence caveats.
- **Aerobic Decoupling:** `Pa:Hr` drift `% = (EF_half1 - EF_half2) / EF_half1 * 100`, where `EF = speed_mps / avg_hr` across valid lap halves (served by `/api/activities/:activityId/detail`).

### Frontend Interactive Analytics (`src/components/`)
- **Global Synced Date Range (`GlobalDateRangePicker`, `src/utils/dateRange.ts`):** Manages `14d | 28d | 90d | 180d` presets plus a custom `[startDate, endDate]` calendar popover persisted in `localStorage`. Filters all charts/widgets cleanly while keeping rolling baselines calibrated from full synced history and scoping `WeeklySummaryCard` and `RaceTaperPlanner` up to `activeRange.endDate`.
- **Dual HRV Architecture:** Retains both `HrvTrendsChart` on **Overview** (status-colored nightly RMSSD trend, rolling 7-day CV% stability, weekday & status distribution patterns) and `HrvBaselineChart` on **Recovery** (split/overlay Balanced vs. 28d ±1 SD corridor, z-score adaptation bands, pinned day inspector with `Log/Edit Journal`).
- **ACWR Injury-Risk Corridor (`AcwrChart`):** Computes `ATL / CTL` (guarded for `CTL >= 5`) with shaded underload (`<0.8`), sweet-spot (`0.8–1.3`), caution (`1.3–1.5`), and spike danger (`>1.5`) zones plus daily TSS context.
- **HR Zone Distribution & Polarized 80/20 Split (`HrZoneDistributionChart`):** Classifies activity durations into Z1–Z5 using Karvonen HRR (when `athlete_targets.resting_hr_baseline_bpm` is set) or `%HRmax`, comparing actual Easy / Moderate / High shares against the `80 / 5 / 15` polarized target. Notes that session average HR is used until 1Hz `.FIT` streams are decoded.
- **Race Taper Planner (`RaceTaperPlanner`):** Anchors to the latest PMC state (`ctl`, `atl`, `tsb`) and forward-simulates daily `CTL` (42d), `ATL` (7d), and morning `TSB` through race day + 3d recovery for configurable race date, taper duration (`7–21d`), and volume reduction (`25%–75%`), highlighting the `+5` to `+20` peaking corridor and CTL retention %.
- **Journal Event Markers & Click-to-Edit (`QuickJournalModal`):** `journalByDate` renders subtle vertical `ReferenceLine` markers across PMC, ACWR, HRV, Strain vs. Recovery, and Sleep charts. Clicking any day across those charts, the Training Load Calendar cells, or Correlation Explorer scatter points opens `QuickJournalModal` for immediate create/edit/delete persisted via `/api/journal/:date`.
- **Correlation Explorer & Journal Tag Impact Report:** `CorrelationExplorer` computes same-day (`lag = 0`) and next-day (`lag = 1`) Pearson `r` matrices + scatter trendlines client-side. `JournalTagImpactReport` compares tagged vs. untagged baseline means across HRV, sleep duration, sleep score, RHR, and readiness (with `All History` vs. `Selected Range`, `+1d` vs. `0d` lag, and low-sample `n < 3` indicators).
- **Weekly Summary & Load Calendar:** Compares the latest 7 days against the prior 7 days with target progress bars driven by `athlete_targets`, alongside a monthly TSS heatmap and side-by-side activity comparison panel (fetching `/api/activities/:id/detail` for `Pa:Hr` decoupling).

---

## 9. jHeel Stillwater Theme System & Design Tokens

Implementation: `index.html`, `src/index.css`, `src/App.tsx`, `src/components/ThemeSwitcher.tsx`, `src/components/useChartTheme.ts`, and `src/utils/journalMeta.ts`.

### Theme Architecture
- **Pre-Hydration Boot (`index.html`):** Defaults `<html lang="en" data-theme="jheel-light">`, loads Google Fonts **`Inter`** (300–700) and **`JetBrains Mono`** (400–600), and runs a tiny inline script before React mounts to read `localStorage["gateway_theme"]` (migrating legacy `'dark'` → `'jheel-dark'`, defaulting everything else to `'jheel-light'`) to prevent flash of wrong theme.
- **Dual-Attribute Sync (`src/App.tsx`):** Tailwind CSS v4 uses `@custom-variant dark (&:where(.dark, .dark *));`. Changing the theme updates **both** `document.documentElement.setAttribute('data-theme', theme)` and `classList.toggle('dark', theme === 'jheel-dark')`, then persists `gateway_theme` to `localStorage`.
- **Top-Bar Swatch Dropdown (`ThemeSwitcher.tsx`):** Accessible `role="menu"` / `role="menuitemradio"` popover offering **only** **Morning Fog** (`jheel-light`) and **Dusk Lake** (`jheel-dark`) with 2×2 color swatches, outside-click dismissal, and `Escape` keyboard closing.
- **Reactive Chart Palette (`useChartTheme.ts`):** Uses a `MutationObserver` watching both `class` and `data-theme` on `<html>`. Exports `GateWayTheme`, `JheelChartPalette`, and `getChartPalette(theme)` along with `isDark` (backwards-compatible) and `animate` (`!prefersReducedMotion`). All Recharts components (`PerformanceManagementChart`, `AcwrChart`, `HrZoneDistributionChart`, `RaceTaperPlanner`, `HrvTrendsChart`, `HrvBaselineChart`, `StrainRecoveryChart`, `StrainRecoveryBreakdownModal`, `SleepArchitectureChart`, `WeightTrendChart`, `TrainingReadinessWidget`, `CorrelationExplorer`, `JournalTagImpactReport`) read lines, baseline corridors, gridlines, axes, dot strokes, cursors, and tooltips directly from `palette`.
- **Journal Marker Harmony (`src/utils/journalMeta.ts`):** Light/dark marker hexes (`markerColorLight` / `markerColorDark`) use muted lake-compatible tones matching the semantic state palette.

### Design Token Reference (`src/index.css`)
| Token | Morning Fog (`jheel-light`, default) | Dusk Lake (`jheel-dark`) | Purpose |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#EEF2F3` | `#12181E` | Outer page backdrop |
| `--bg-surface` | `#F7F9FA` | `#1A232B` | Cards, sidebar, header, modals |
| `--bg-elevated` | `#E6ECEE` | `#232F3A` | Inset strips, controls, tooltips |
| `--border-subtle` | `#D2DCE0` | `#2B3945` | Hairline borders, dividers, chart grids |
| `--text-primary` | `#243138` | `#D8E2E8` | Headings & primary values |
| `--text-secondary` | `#5B6E78` | `#8FA1AD` | Body copy & chart axis ticks |
| `--text-muted` | `#7C8F98` | `#647682` | Captions, metadata & zero lines |
| `--accent-primary` | `#3B7A91` | `#6BA3BE` | Primary series, buttons & active focus |
| `--state-still` | `#4A806A` | `#74A892` | Optimal / restored / sweet spot |
| `--state-ripple` | `#9E7F43` | `#C7A972` | Monitor / mild load / caution |
| `--state-choppy` | `#A35E53` | `#C48176` | Rest / strain / spike risk |
| `--radius-card` | `16px` | `16px` | Cards, primary panels & modal dialogs |
| `--radius-input` | `10px` | `10px` | Text inputs, selects, textareas & switcher |
| `--shadow-soft` | `0 8px 24px rgba(36,49,56,0.06)` | `0 4px 20px rgba(0,0,0,0.22)` | Low-contrast card elevation |
| `--shadow-tooltip` | `0 6px 18px rgba(36,49,56,0.12)` | `0 6px 18px rgba(0,0,0,0.35)` | Dropdown menus, tooltips & dialogs |

All rules are scoped under `.gateway-shell` to keep surfaces, borders, semantic text tones, focus rings, and scrollbars cohesive across every dashboard and blueprint view while honoring `@media (prefers-reduced-motion: reduce)`.

---

## 10. Local Mock Garmin Server & Fault-Injection Harness

Implementation: `server/mockGarminServer.ts`, `scripts/start-mock-garmin.ts`, and `/api/mock/*` routes in `server.ts`.

- **Purpose:** Exercises the real `AuthVault`, `GarminReadOnlyClient`, `SyncEngine`, `SqliteStore`, and 5-tab Live Dashboard end-to-end without requiring a live Garmin API key.
- **Binding & Runtime Modes:** Always binds strictly to `127.0.0.1:<port>` (default `3099`, via `MOCK_GARMIN_PORT`). Runs embedded inside `server.ts` (`/api/mock/*`) or standalone via `npm run mock:garmin` (`/__mock/state`, `/__mock/control`).
- **Simulated Edge Cases:** 28d stress caps, 31d HRV caps, `-1`/`-2` sentinels, sparse HRV gaps, `404` off-wrist sleep nights, manual activity `999001` without `.FIT`, synthetic 24h JWTs, weight logs in grams, and PKZIP `.FIT` magic payloads.
- **Fault Injection:** `normal`, `rate_limit_429` (`Retry-After: 1`), `auth_401`, `revoked_key`, and `upstream_503`.
- **Fast Mock Profile:** `target: 'mock'` runs with an ephemeral `AuthVault` (loopback validated), `sourceOrigin: 'garmin_mock'`, `archiveToDisk: false`, zero pacing delay, and never overwrites live `auth_metadata`.

---

## 11. Deployment Topologies & Vercel Compatibility

### Why Pure Serverless Cannot Host `node:sqlite` WAL Directly
GateWay's current runtime expects:
1. A writable, persistent filesystem at `DATA_DIR` for `gateway.sqlite` (WAL + `-shm` / `-wal` sidecar files), gzipped raw payload archives (`data/raw/`), and atomic `VACUUM INTO` backups (`data/backups/`).
2. A long-lived Express process (`server.ts`) listening on `PORT` for API routes and optional loopback mock orchestration.

Vercel Serverless Functions provide an ephemeral, read-only filesystem (outside transient `/tmp`) and stateless function invocations, so deploying `server.ts` as-is will not persist synced data, journal notes, or athlete targets.

### Supported Production Topologies

| Topology | How It Works | Persistence | Effort |
| :--- | :--- | :--- | :--- |
| **A. Persistent Container Host (Recommended)** | Run `npm run build` → `npm start` on Node 22+ with a mounted volume (`DATA_DIR=/app/data`). Examples: Cloud Run, Fly.io, Railway, Render, home server / VPS. | Full SQLite WAL + raw archives + backups | Low (zero code changes) |
| **B. Hybrid Vercel + Persistent Backend** | Deploy the Vite SPA (`dist/`) to Vercel; use `vercel.json` rewrites to proxy `/api/*` to a persistent GateWay backend hosted via Topology A. Keep `GARMIN_PERSONAL_API_KEY` only on the backend host. | Full SQLite WAL + raw archives + backups | Low (`vercel.json` only) |
| **C. Pure Vercel Serverless Migration** | Swap `SqliteStore` to Turso/libSQL or hosted Postgres (Neon/Supabase); swap disk archives/backups to Vercel Blob / R2 / S3; wrap API handlers as Vercel Functions; schedule daily sync via Vercel Cron with `CRON_SECRET`; omit loopback mock server in prod. | Managed cloud DB + object storage | High (storage refactor) |

> **Exposure Hardening:** Because GateWay is single-user without built-in login auth, always place any publicly reachable backend behind network/proxy authentication (Tailscale, Cloudflare Access, VPN, or reverse-proxy auth) before exposing `/api/telemetry` or `/api/sync/run`.

---

## 12. Security Boundaries Checklist

- **Credential Isolation:** Secrets exist strictly in server `process.env` (or OS keychain locally). Never prefixed with `VITE_`, never entered in browser forms, never logged.
- **SSRF & Verb Guard:** Live outbound requests validate `url.protocol === 'https:'` and exact membership in `REGION_HOSTS` (`personal.connectapi.garmin.com` / `personal.connectapi.garmin.cn`), permitting only `GET` for data fetches. `validateLoopbackUrl()` permits HTTP overrides *exclusively* for `http://127.0.0.1:<port>` mock testing.
- **SQL & Path Safety:** 100% parameterized prepared statements; all archive, quarantine, and backup targets validated via `path.resolve()` + trailing `path.sep` check. Quarantine files are saved under server-generated `<sha256-prefix>.<ext>` filenames rather than user-supplied names.
- **Export & Input Safety:** CSV export neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) while preserving signed numbers. Journal tags are checked against an explicit allowlist, scores validated to integers `1–5`, dates matched against `/^\d{4}-\d{2}-\d{2}$/`, quarantine statuses restricted to `staged | approved_archive | rejected`, and athlete targets clamped to physiological bounds.
- **Safe Headers & Body Limits:** Express disables `x-powered-by`, enforces a global `64kb` JSON body limit (`32kb` on the mock server) with a route-specific `8mb` parser scoped exclusively to `POST /api/quarantine/import` (decoded payload capped at `5 MB`), and uses no wildcard CORS.

---

## 13. Gated Delivery Milestones

1. **Milestone 1 — Auth Vault & Live OpenAPI Spike:** Confirm `[VERIFY IN SWAGGER/DOCS]` paths, key exchange, expiry alerts, and zero secret leaks.
2. **Milestone 2 — Immutable Raw Archiver & Backfill Engine:** Idempotent chunked backfill, SHA-256 dedupe, `404` tombstones, `429` resilience.
3. **Milestone 3 — Incremental Scheduler & Python `.FIT` Worker:** Daily overlap sync, sequential `.FIT` downloads, zip-bomb-safe parsing, `device_info` cutovers.
4. **Milestone 4 — SQLite Normalization, Pure Analytics & Views:** WAL DDL, versioned `derived_metrics`, DST/sentinel accuracy, atomic `VACUUM INTO` backups.
5. **Milestone 5 — Calm jHeel Stillwater Analytics Dashboard:** 5-tab Live Dashboard with **Morning Fog** (default) / **Dusk Lake** swatch theme switcher, `Inter` typography, `16px` rounded cards, adaptive Recharts palettes, synced global ranges, journal markers, targets recompute, correlation explorer, load calendar, CSV/JSON export, and expiry banners.

Refer to `server/verifySuite.ts` and the **Sync & Ops** tab to execute the automated verification suite (`TC-01`–`TC-08`) covering these gates.
