# GateWay

**GateWay** is a single-user personal telemetry analytics dashboard and architecture blueprint built around the official **Garmin Connect Personal API** (`personal.connectapi.garmin.com`).

It combines:
1. A **5-tab Live Dashboard** (`Overview`, `Recovery`, `Load & Activities`, `Correlations & Journal`, and `Sync & Ops`) with the **jHeel Stillwater** theme switcher (**Morning Fog** light default + **Dusk Lake** dark, `Inter` typography, `16px` rounded cards, soft shadows, and adaptive Recharts palettes), a synced global `14d / 28d / 90d / 180d / Custom` date range picker, Morning Readiness Brief, Weekly Summary, Training Readiness score, Overview Garmin HRV trends & stability (`HrvTrendsChart`), Recovery HRV baseline band & z-score deep dive (`HrvBaselineChart`), Strain vs. Recovery breakdown modal, Sleep architecture & 7-day debt, Weight EWMA vs. goal, PMC load, **ACWR injury-risk corridor**, **HR Zone Distribution & Polarized 80/20 split**, interactive **Race Taper Planner & peak form projection**, monthly Training Load Calendar with activity comparison, multi-metric Correlation Explorer, **Journal Tag Impact Report**, persistent SQLite daily journal with **click-any-chart-day quick logging** and event markers, customizable athlete profile targets, threshold alerts, **local CSV/FIT/ZIP quarantine staging**, and CSV/JSON export.
2. **Six Architecture Blueprint views** covering the Garmin Connect Personal API capability audit, analytics catalog, target monorepo layout, auth & rate-limit state machine, canonical SQLite DDL, and TypeScript contracts & roadmap (with one-click Markdown blueprint export).
3. A **Node.js 22+ full-stack backend** (`server.ts`) backed by native **`node:sqlite` in WAL mode**, content-addressed raw payload & quarantine file archiving, pure physiological analytics engines, a server-side read-only Garmin client, atomic `VACUUM INTO` backups, an embedded **local Express mock Garmin server**, and an executable verification suite (`TC-01`–`TC-08`).
4. Ready-to-use **Windows PowerShell automation** (`scripts/`), a **standalone mock server runner** (`scripts/start-mock-garmin.ts`), and a **Python 3.12+ `.FIT` archive parser worker** (`workers/fit-parser/parse_fit.py`).

---

## Requirements

- **Node.js 22+** (required for built-in `node:sqlite`)
- **npm** (or Bun)
- Optional for `.FIT` binary decoding: **Python 3.12+** with `fitdecode` (`pip install fitdecode`)
- Optional for live syncing: a **Garmin Connect Personal API Key** generated in Garmin Connect Web (*Profile & Account → Settings → Personal API Key*)

---

## First Initialization Guide (Start From Scratch)

Follow these steps once to bootstrap a fresh clone and verify everything works end to end.

### Step 1: Verify Node.js version & install dependencies

```bash
node -v        # Must be v22.x or newer (for node:sqlite)
npm install
```

### Step 2: Create your local `.env` file

Copy `.env.example` to `.env` (never commit `.env` to Git):

```bash
# macOS / Linux / Git Bash
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

For your first run **without** a Garmin API key, you can leave `GARMIN_PERSONAL_API_KEY=` blank and keep the defaults:

```env
DATA_DIR=./data
MOCK_GARMIN_PORT=3099
GARMIN_REGION=global
GARMIN_KEY_TTL_DAYS=90
```

### Step 3: Start the app

```bash
npm run dev
```

You should see:

```text
GateWay server listening on http://0.0.0.0:3000 (WAL: wal)
```

On first boot, `server.ts` automatically creates:
- `./data/db/gateway.sqlite` in **WAL** mode with all canonical, archive, control-plane, journal, athlete target, and `quarantine_imports` tables (`CREATE TABLE IF NOT EXISTS`).
- Default `athlete_targets` (`7.5h` sleep goal, `7.0h` / `45 km` weekly targets, `70.5 kg` weight goal, `188 bpm` max HR).
- Non-secret `auth_metadata` state (showing `Awaiting Secret` if `GARMIN_PERSONAL_API_KEY` is unset).

Confirm the backend is healthy:

```bash
curl http://localhost:3000/api/health
# {"ok":true,"walMode":"wal"}
```

### Step 4: Load initial telemetry

Open `http://localhost:3000` in your browser:

- **Option A — Try immediately with simulated history (recommended first check):**
  1. On **Live Dashboard → Overview**, click **Backfill 90d** or **Backfill 180d** in the Morning Readiness Brief (or go to **Sync & Ops → Local Express Mock Garmin Server** and click **Backfill 90d** / **Backfill 180d**).
  2. Loading **90d+** unlocks full calibrated baselines: **42-day PMC** (`CTL`/`ATL`/`TSB`), **28-day HRV mean ± 1 SD** corridor, **Strain vs. Recovery** breakdown, and **Training Readiness** trends.
  3. All simulated records are strictly tagged `source_origin = 'garmin_mock'` and never overwrite live Garmin records.

- **Option B — Connect your live Garmin Connect Personal API:**
  1. Generate a Personal API Key in Garmin Connect Web (*Profile & Account → Settings → Personal API Key*, selecting 30, 90, 180, or 365-day expiration).
  2. Paste it into your local `.env` as `GARMIN_PERSONAL_API_KEY=<your-key>` (and optionally set `GARMIN_REGION=cn` for China accounts and `GARMIN_KEY_EXPIRES_AT=<ISO-UTC>`).
  3. Restart `npm run dev`. Never prefix the key with `VITE_` and never paste it into the browser.
  4. Go to **Live Dashboard → Sync & Ops** and click **Run Live Sync (3d overlap)**.

### Step 5: Personalize targets, log your first journal entry & run checks

1. Open **Correlations & Journal → Athlete Profile Targets** and set your sleep goal, weekly hours/distance, weight goal, max HR, and optional resting HR baseline override. Saving immediately recomputes 7-day sleep debt across your history and updates HR zones (`Karvonen HRR` when resting HR baseline is set, `%HRmax` otherwise).
2. Add a daily journal entry from the journal panel or by **clicking any day directly on a chart or the Training Load Calendar** (`illness`, `travel`, `alcohol`, `sore_legs`, `late_meal`, `caffeine`, `high_stress`, `race_day`, mood/soreness 1–5, note). Entries appear as vertical event markers across charts, feed the **Journal Tag Impact Report**, and are **preserved** even if you click **Clear Mock**.
3. Open **Sync & Ops → Executable Verification Suite** and click **Run All 8 Tests** to confirm `8/8 passed`.
4. Click **Create WAL Backup** to generate your first atomic SQLite snapshot in `data/backups/`.

---

## Local Implementation Guide

### Environment Variables

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `GARMIN_PERSONAL_API_KEY` | For live sync | *(unset)* | Server-side only Garmin Personal API key. Never prefix with `VITE_`. |
| `GARMIN_REGION` | No | `global` | `global` (`personal.connectapi.garmin.com`) or `cn` (`personal.connectapi.garmin.cn`). |
| `GARMIN_KEY_TTL_DAYS` | No | `90` | Key expiration tier (`30`, `90`, `180`, or `365`). |
| `GARMIN_KEY_EXPIRES_AT` | No | *(unset)* | Optional ISO-8601 UTC expiry timestamp for pre-expiry alerts. |
| `DATA_DIR` | No | `./data` | Root directory for SQLite DB, gzipped raw archives, and backups (gitignored). |
| `PORT` | No | `3000` | HTTP port for the Express + Vite/static server. |
| `MOCK_GARMIN_PORT` | No | `3099` | Loopback port (`127.0.0.1`) for the local Express mock Garmin server. |

### Available Scripts

| Command | Action |
| :--- | :--- |
| `npm run dev` | Starts `server.ts` via `tsx` with Express API routes and Vite middleware on `http://localhost:3000`. |
| `npm run mock:garmin` | Starts the standalone loopback Express mock Garmin server on `127.0.0.1:3099` (`MOCK_GARMIN_PORT`). |
| `npm run build` | Builds the React SPA (`dist/`) and bundles `server.ts` (`dist-server/server.mjs`) via `esbuild`. |
| `npm start` | Runs the production server bundle (`NODE_ENV=production node dist-server/server.mjs`). |
| `npm run lint` | Runs `tsc --noEmit` for strict TypeScript checking. |
| `npm run clean` | Removes `dist/` and `dist-server/`. |

### Production Build Locally

```bash
npm run lint
npm run build
npm start
```

Open `http://localhost:3000`. To run on a different port or data location:

```bash
PORT=4000 DATA_DIR=/var/lib/gateway npm start
```

### Live Dashboard Tabs

| Tab | Features |
| :--- | :--- |
| **Overview** | Threshold alert settings & warnings (RHR spikes / sleep deficit), Morning Readiness Brief, 7-day vs. prior 7-day Weekly Summary with target progress, Training Readiness score widget, Garmin HRV Trends & Stability (`Trend`, `Stability CV%`, `Patterns`), and compact daily journal quick-log. |
| **Recovery** | Full-width interactive HRV Baseline Band & z-Score deep dive (split/overlay view, Balanced vs. 28d rolling SD corridor, click-to-inspect day panel with quick `Log/Edit Journal` button), Strain vs. Recovery chart with detailed breakdown modal and journal button, Sleep architecture & 7-day debt, and Weight EWMA vs. goal. |
| **Load & Activities** | Performance Management Chart (`CTL`/`ATL`/`TSB`), **ACWR Injury-Risk Corridor** (`<0.8` underload, `0.8–1.3` sweet spot, `1.3–1.5` caution, `>1.5` spike danger), **HR Zone Distribution & Polarized 80/20 Split** (Z1–Z5 using Karvonen HRR or `%HRmax`), interactive **Race Taper Planner & Peak Form Projection** (`+5` to `+20` TSB corridor), monthly Training Load Calendar (click any day cell to log/edit journal notes), side-by-side activity comparison, and Recent Activities table with expandable lap splits & `Pa:Hr` aerobic decoupling. |
| **Correlations & Journal** | Multi-metric Pearson correlation heatmap (same-day / next-day lag toggle) + clickable scatter chart with linear trendline and journal-tagged dots, **Journal Tag Impact Report** (same-day / next-day deltas vs. untagged baseline days across HRV, sleep, RHR, and readiness with small-sample `n < 3` indicators), full Daily Journal manager, and Athlete Profile Targets panel. |
| **Sync & Ops** | Live API key & SQLite WAL status strip, embedded Mock Garmin Server controls (with fault injection & HTTP request log), Live Sync / Recompute Derived / Atomic WAL Backup triggers, `TC-01`–`TC-08` verification runner, `v_daily_readiness_overview` preview, sync run audit log, local snapshots list, and **Local CSV / FIT / ZIP Quarantine Staging** panel (drag-and-drop upload, header validation, SHA-256 deduplication, status triage, and disk cleanup). |

The top header bar includes a **swatch-dropdown Theme Switcher** toggling between **Morning Fog** (`jheel-light`, default) and **Dusk Lake** (`jheel-dark`), switching surface tokens, `Inter` body typography, `16px` card corners, soft shadows, and adaptive Recharts palettes (persisted in `localStorage`). The dashboard toolbar keeps the **global `14d | 28d | 90d | 180d | Custom` date range picker** synced across all dashboard charts (persisted in `localStorage`, with rolling baselines still calibrated against full history) and provides one-click **CSV / JSON export** for `readiness`, `training_readiness`, `strain_recovery`, `pmc`, `hrv`, `sleep`, `weight`, `activities`, and `journal`.

### jHeel Stillwater Themes

GateWay ships with two low-halation **jHeel Stillwater** themes selectable from the swatch dropdown in the top bar (persisted under `localStorage["gateway_theme"]`, with legacy `"dark"`/`"light"` values migrated automatically):

| Theme | Attribute | Default | Canvas / Surface / Elevated | Accent & States (Still / Ripple / Choppy) |
| :--- | :--- | :--- | :--- | :--- |
| **Morning Fog** | `data-theme="jheel-light"` | Yes | `#EEF2F3` / `#F7F9FA` / `#E6ECEE` | `#3B7A91` · `#4A806A` / `#9E7F43` / `#A35E53` |
| **Dusk Lake** | `data-theme="jheel-dark"` | No | `#12181E` / `#1A232B` / `#232F3A` | `#6BA3BE` · `#74A892` / `#C7A972` / `#C48176` |

Both modes pair **`Inter`** body typography with **`JetBrains Mono`** tabular figures, **`16px`** rounded cards (`--radius-card`), **`10px`** inputs/controls (`--radius-input`), gentle shadows (`--shadow-soft` / `--shadow-tooltip`), muted journal markers, and theme-adaptive Recharts lines, bands, gridlines, axes, and tooltips (respecting `prefers-reduced-motion`).

### Local Express Mock Garmin Server

Bound strictly to `127.0.0.1:${MOCK_GARMIN_PORT}` (`server/mockGarminServer.ts`):
- **In-app control:** Start/stop, switch fault scenarios (`normal`, `rate_limit_429`, `auth_401`, `revoked_key`, `upstream_503`), run 7d/28d/90d/180d backfills, inspect the HTTP request log, and clear `garmin_mock` rows in **Sync & Ops**.
- **Standalone mode:** `npm run mock:garmin` exposes the simulated Garmin API at `http://127.0.0.1:3099` with control endpoints at `GET /__mock/state` and `POST /__mock/control`.
- **Provenance isolation:** Mock rows carry `source_origin = 'garmin_mock'` and skip disk payload archiving (`archiveToDisk: false`). `POST /api/db/clear-mock` deletes only `garmin_mock` rows and unreferenced payload entries, **preserving** your `journal_entries` and `athlete_targets`, then recomputes `derived_metrics`.

### Verification Suite (`TC-01`–`TC-08`)

Run from **Sync & Ops → Run All 8 Tests** or from the terminal:

```bash
npx tsx -e "import { runVerificationSuite } from './server/verifySuite.ts'; runVerificationSuite().then(r => { console.log(JSON.stringify(r, null, 2)); if (r.passedCount !== r.totalCount) process.exit(1); });"
```

Tests run against isolated mock HTTP transports and an in-memory SQLite instance (never touching your live Garmin key or local database):
- `TC-01` Expired JWT single-flight mutex (4 parallel callers trigger 1 `/token` exchange)
- `TC-02` Revoked Personal API key halts cleanly without retry loops
- `TC-03` HTTP `429` storm honors `Retry-After` and applies full-jitter exponential backoff
- `TC-04` Duplicate backfill produces `0` new archive rows (SHA-256 idempotency)
- `TC-05` Strips Garmin `-1` / `-2` stress sentinels and marks single-day HRV as `warm_up`
- `TC-06` Sleep duration uses UTC epoch delta across DST spring-forward boundaries
- `TC-07` Manual activity without `.FIT` returns a clean `404` tombstone envelope
- `TC-08` `ApiKey` and `Bearer` JWT secrets are redacted from error strings

### Windows Tooling & Python `.FIT` Worker

- **Key rotation (`scripts/rotate-key.ps1`)**: Prompts with `Read-Host -AsSecureString`, validates the new key against `POST /token` in memory before updating Windows Credential Manager, and prints a non-secret 8-character SHA-256 prefix.
- **Scheduled sync (`scripts/register-task.ps1`)**: Registers a daily Windows Task Scheduler job triggering incremental sync (`07:30` default).
- **`.FIT` parser (`workers/fit-parser/parse_fit.py`)**: Extracts `.ZIP`/`.FIT` archives with magic-byte validation, a 50 MB decompression guard, CRC checking, `device_info` cutover extraction, and JSONL output:
  ```bash
  pip install fitdecode
  python workers/fit-parser/parse_fit.py data/raw/fit/2026/12/<activity>.zip
  ```

---

## Vercel Deployment Guide

> **Important architectural constraint:** GateWay's current backend uses a persistent local **Express server** (`server.ts`), built-in **`node:sqlite` in WAL mode** written to `DATA_DIR/db/gateway.sqlite`, disk-based raw payload archives (`data/raw/`), atomic `VACUUM INTO` backups (`data/backups/`), and an optional loopback mock server (`127.0.0.1:3099`).
>
> **Vercel Serverless Functions have an ephemeral, read-only filesystem** (except temporary `/tmp`) and do not support a persistent SQLite WAL database file or long-running background server. Because of this, deploying the *entire* repo as-is to Vercel will **not** persist synced telemetry, journal entries, or athlete targets.

Choose one of the three supported deployment strategies below based on your goal.

### Option 1: Recommended — Persistent Container Host (Full App, Zero Code Changes)

For the full self-hosted GateWay experience (SQLite WAL + raw archives + backups + live Garmin sync), deploy `dist-server/server.mjs` to any Node 22+ host with a **persistent disk volume**:
- **Cloud Run**, **Fly.io**, **Railway**, **Render**, or a **local home server / VPS** (exposed privately via Tailscale or Cloudflare Tunnel).
- **Build command:** `npm run build`
- **Start command:** `npm start`
- **Persistent volume mount:** `/app/data` (set `DATA_DIR=/app/data`)
- **Env vars:** `NODE_ENV=production`, `PORT=3000` (or platform-injected), `DATA_DIR=/app/data`, `GARMIN_PERSONAL_API_KEY=<secret>`, `GARMIN_REGION=global`, `GARMIN_KEY_TTL_DAYS=90`.
- **Health check:** `GET /api/health` → `{"ok":true,"walMode":"wal"}`

### Option 2: Hybrid — Frontend on Vercel + Backend on Persistent Host

Keep the React UI hosted on Vercel's global CDN while proxying `/api/*` to your persistent GateWay backend (e.g., `https://gateway-api.yourdomain.com`):

1. Deploy the Node 22+ backend (`server.ts`) using **Option 1** and note its HTTPS origin (e.g., `https://gateway-api.example.com`).
2. Add a `vercel.json` at the repository root (replace the destination URL with your backend origin):
   ```json
   {
     "buildCommand": "npx vite build",
     "outputDirectory": "dist",
     "rewrites": [
       {
         "source": "/api/:path*",
         "destination": "https://gateway-api.example.com/api/:path*"
       },
       {
         "source": "/((?!api/).*)",
         "destination": "/index.html"
       }
     ]
   }
   ```
3. In **Vercel Project Settings**:
   - **Framework Preset:** `Vite`
   - **Install Command:** `npm install`
   - **Build Command:** `npx vite build` *(frontend only — skips bundling `server.ts`)*
   - **Output Directory:** `dist`
   - **Node.js Version:** `22.x`
   - **Environment Variables:** Do **not** add `GARMIN_PERSONAL_API_KEY` to Vercel in this hybrid mode—it stays exclusively on your persistent backend host.
4. Connect your Git repository in Vercel and deploy. Every frontend push deploys via Vercel while SQLite WAL, journal notes, backups, and Garmin secrets stay safely on your persistent host.

> **Security note for public hosting:** GateWay is designed as a single-user local platform with no built-in user login layer. If exposing the backend publicly (for Option 1 or Option 2), place it behind authentication (e.g., Cloudflare Access, Tailscale, reverse-proxy Basic Auth, or a private VPN) so your personal telemetry and `/api/sync/run` routes are not open to the internet.

### Option 3: Serverless-Only Migration to Pure Vercel

If you explicitly want zero external backend host and everything inside Vercel:
1. Replace `server/sqliteStore.ts` (`node:sqlite`) with a serverless-compatible persistent database (e.g., **Turso/libSQL**, **Neon Postgres**, or **Supabase Postgres**).
2. Replace local `data/raw/` and `data/backups/` disk writes in `server/syncEngine.ts` with object storage (**Vercel Blob**, **Cloudflare R2**, or **AWS S3**).
3. Wrap the Express routes in `server.ts` as Vercel Functions (`api/index.ts` or individual route handlers under `api/`).
4. Disable or omit the embedded loopback mock server (`server/mockGarminServer.ts`) in production serverless builds.
5. Add a **Vercel Cron** job in `vercel.json` to invoke an authenticated `/api/sync/run` endpoint daily (`GARMIN_PERSONAL_API_KEY` and a `CRON_SECRET` set as encrypted Vercel server environment variables).
6. Note that Vercel Hobby plans cap function execution duration, so large 90d/180d backfills should be chunked across multiple requests or run from your local CLI.

---

## HTTP API Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Returns server status and active SQLite journal mode (`wal`). |
| `GET` | `/api/status` | Non-secret auth metadata, SQLite table counts, watermarks, recent sync runs, and backup list. |
| `GET` | `/api/telemetry?days=180&pmcDays=180` | Returns `readiness`, `activities` (up to 200), `pmc`, `hrv`, `sleep`, `weight`, `strainRecovery`, `trainingReadiness`, `rhr`, `journal`, and `targets`. |
| `GET` | `/api/activities/:activityId/detail` | Returns activity metadata, lap splits, and computed `Pa:Hr` aerobic decoupling `%`. |
| `GET` | `/api/export/:dataset?format=csv\|json` | Downloads formula-safe CSV or JSON for `readiness`, `training_readiness`, `strain_recovery`, `pmc`, `hrv`, `sleep`, `weight`, `journal`, or `activities`. |
| `GET` | `/api/journal?days=365` | Lists daily journal entries (tags, note, mood/soreness 1–5). |
| `PUT` | `/api/journal/:date` | Upserts a journal entry (`YYYY-MM-DD`) with validated tag allowlist. |
| `DELETE` | `/api/journal/:date` | Deletes a journal entry by date. |
| `GET` | `/api/targets` | Reads custom athlete profile targets. |
| `PUT` | `/api/targets` | Updates athlete profile targets (clamped validation) and recomputes derived metrics (including sleep debt). |
| `GET` | `/api/quarantine` | Lists staged external `.csv`, `.fit`, and `.zip` imports from `quarantine_imports`. |
| `POST` | `/api/quarantine/import` | Accepts base64 or UTF-8 `.csv`/`.fit`/`.zip` payloads (route-specific `8mb` JSON body limit, `<= 5 MB` decoded file cap), verifies magic bytes/CSV headers, deduplicates via SHA-256, and writes atomically inside `data/quarantine/`. |
| `PATCH` | `/api/quarantine/:id` | Updates a staged file's status (`staged`, `approved_archive`, `rejected`) and optional notes. |
| `DELETE` | `/api/quarantine/:id` | Deletes a quarantine record and removes its hash-named file from `data/quarantine/`. |
| `GET` | `/api/mock/status` | Embedded mock server state, active fault mode, counters, and request log. |
| `POST` | `/api/mock/start` | Starts the embedded mock server on `127.0.0.1:${MOCK_GARMIN_PORT}`. |
| `POST` | `/api/mock/stop` | Stops the embedded mock server cleanly. |
| `POST` | `/api/mock/scenario` | Sets fault mode (`normal`, `rate_limit_429`, `auth_401`, `revoked_key`, `upstream_503`), `faultCount`, or clears logs. |
| `POST` | `/api/sync/run` | Runs `incremental` (3-day overlap) or `backfill` sync (`target: "live" \| "mock"`; live returns `409` if API key is unset). |
| `POST` | `/api/sync/recompute` | Rebuilds `derived_metrics` deterministically from canonical SQLite tables using current `athlete_targets`. |
| `POST` | `/api/db/clear-mock` | Deletes `garmin_mock` rows and unreferenced `raw_payloads` (preserving `journal_entries`, `athlete_targets`, and `quarantine_imports`), then recomputes derived metrics. |
| `POST` | `/api/db/backup` | Creates an atomic point-in-time SQLite snapshot via `VACUUM INTO` inside `data/backups/`. |
| `POST` | `/api/tests/run` | Executes `TC-01`–`TC-08` and returns pass/fail timings and evidence. |

---

## Repository Layout

```text
.
├── server.ts                         # Express entry point (API routes + Vite/static serving)
├── server/
│   ├── contracts.ts                  # Shared DTOs, region hosts, ISO date & chunk helpers
│   ├── analyticsCore.ts              # Pure engines: sentinel strip, HRV z-score, sleep debt, PMC, EWMA, strain/recovery, readiness
│   ├── authVault.ts                  # Server-side key vault, JWT exp decode, single-flight mutex, redaction
│   ├── garminClient.ts               # Read-only GET client, host allowlist, 401/429 guards, 404 tombstones
│   ├── sqliteStore.ts                # node:sqlite WAL store, parameterized repos, journal, targets, quarantine & backups
│   ├── syncEngine.ts                 # Chunked backfill, weight sync, SHA-256 archival dedupe, derived recompute
│   ├── mockGarminServer.ts           # Loopback-only (127.0.0.1) Express mock Garmin API & fault injector
│   └── verifySuite.ts                # Executable TC-01..TC-08 verification suite
├── schemas/migrations/0001_init.sql  # Canonical WAL-mode SQLite DDL & v_daily_readiness_overview view
├── scripts/
│   ├── start-mock-garmin.ts          # Standalone CLI runner for the mock Garmin server (`npm run mock:garmin`)
│   ├── rotate-key.ps1                # Zero-downtime Windows key validation & Credential Manager swap
│   └── register-task.ps1             # Windows Task Scheduler daily incremental sync registration
├── workers/fit-parser/parse_fit.py   # Python 3.12+ .ZIP/.FIT binary parser worker
├── src/
│   ├── index.css                     # jHeel Stillwater CSS tokens, Inter/JetBrains Mono fonts & shell skin
│   ├── App.tsx                       # jHeel Stillwater sidebar shell, theme state, breadcrumb bar & Markdown export
│   ├── components/
│   │   ├── LiveWorkbenchView.tsx     # 5-tab Live Dashboard shell & synced global date range
│   │   ├── GlobalDateRangePicker.tsx # 14d/28d/90d/180d presets + custom calendar range popover
│   │   ├── MorningReadinessBrief.tsx # Daily readiness narrative & quick backfill triggers
│   │   ├── WeeklySummaryCard.tsx     # 7d vs. prior 7d digest with athlete target progress bars
│   │   ├── TrainingReadinessWidget.tsx # Composite readiness score & history
│   │   ├── ThresholdAlertsPanel.tsx  # Customizable RHR spike & sleep deficit warnings
│   │   ├── HrvTrendsChart.tsx        # Overview Garmin HRV trends, rolling CV% stability & patterns
│   │   ├── HrvBaselineChart.tsx      # Recovery split/overlay HRV RMSSD corridor & z-score deep dive
│   │   ├── StrainRecoveryChart.tsx   # Daily strain vs. recovery balance chart
│   │   ├── StrainRecoveryBreakdownModal.tsx # Workout load, passive stress & sleep debt breakdown
│   │   ├── PerformanceManagementChart.tsx   # CTL / ATL / TSB chart with journal markers
│   │   ├── AcwrChart.tsx             # Acute:Chronic Workload Ratio injury-risk corridor
│   │   ├── HrZoneDistributionChart.tsx # Z1–Z5 HR distribution & polarized 80/20 split
│   │   ├── RaceTaperPlanner.tsx      # Interactive forward PMC taper & peak form simulator
│   │   ├── SleepArchitectureChart.tsx # Stages, dynamic target line, 7-day debt & journal markers
│   │   ├── WeightTrendChart.tsx      # Weight EWMA trend vs. goal override
│   │   ├── TrainingLoadCalendar.tsx  # Monthly TSS heatmap, quick journal click & side-by-side comparison
│   │   ├── ActivityDetailPanel.tsx   # Lap splits & Pa:Hr aerobic decoupling inspection
│   │   ├── CorrelationExplorer.tsx   # Pearson heatmap + lag toggle + clickable scatter trendline
│   │   ├── JournalTagImpactReport.tsx # Same-day / next-day tag impact deltas vs. baseline
│   │   ├── DailyJournalPanel.tsx     # Persistent SQLite journal editor (tags, mood, soreness, note)
│   │   ├── QuickJournalModal.tsx     # Accessible modal for click-to-edit day logging across charts
│   │   ├── AthleteTargetsPanel.tsx   # Sleep goal, weekly volume, weight goal & HR targets
│   │   ├── QuarantineImportPanel.tsx # Local CSV/FIT/ZIP quarantine staging UI in Sync & Ops
│   │   ├── ThemeSwitcher.tsx         # Swatch-dropdown jHeel Stillwater switcher (Morning Fog / Dusk Lake)
│   │   ├── useChartTheme.ts          # Shared jHeel Stillwater chart palette, theme hook & date helpers
│   │   └── *View.tsx                 # Architecture blueprint views (Overview, API Audit, Analytics, Monorepo, Auth, Schema, Contracts)
│   ├── data/                         # Blueprint datasets (API catalog, analytics, monorepo, auth, schema, contracts)
│   └── utils/
│       ├── dateRange.ts              # Global preset/custom range helpers, filtering & localStorage persistence
│       ├── journalMeta.ts            # Shared journal tags, marker colors, default athlete targets
│       ├── thresholdAlerts.ts        # RHR / sleep deficit alert evaluation helpers
│       └── exportMarkdown.ts         # One-click downloadable architecture blueprint (.md)
├── .env.example                      # Non-secret environment variable template
├── .gitignore                        # Blocks .env*, data/, *.fit, *.sqlite*, *.db, *.key
├── ARCHITECTURE.md                   # Detailed architecture, data lifecycle & deployment topologies
└── README.md                         # Setup, initialization, local & Vercel deployment guide
```

---

## Security & Secret Hygiene

- Raw API keys and bearer JWTs are **never** stored in Git, browser storage, client bundles, or logs.
- All outbound live Garmin requests are locked to the HTTPS regional host allowlist and restricted to `GET` (except the single `POST` token exchange route). The only allowed HTTP override is strictly validated to `http://127.0.0.1:<port>` for the local mock server.
- SQLite access uses 100% parameterized queries; raw archive, quarantine, and backup paths are validated to stay strictly inside `DATA_DIR` (`path.resolve()` + trailing `path.sep` check).
- Quarantine uploads enforce an explicit `.csv`/`.fit`/`.zip` allowlist, a `5 MB` decoded payload cap, filename sanitization with hash-named disk storage (`<sha256-prefix>.<ext>`), magic-byte/header inspection, and SHA-256 deduplication—isolated from canonical Garmin tables.
- CSV exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) while preserving signed numeric values.
- Canonical live records (`garmin_api`) remain strictly separated from mock records (`garmin_mock`) via `source_origin`. User-authored `journal_entries`, `athlete_targets`, and `quarantine_imports` are never wiped by `clearMockData()`.
- Automated verification tests (`TC-01`–`TC-08`) run inside isolated in-memory databases.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for full technical architecture, schema design, analytics formulas, and deployment topology tradeoffs.
