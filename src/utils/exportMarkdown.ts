import {
  API_ENDPOINTS,
  HARD_API_GAPS,
  HTTP_ERROR_MATRIX,
  REGIONAL_SERVERS,
  SUPPLEMENTAL_MATRIX,
} from '../data/apiCatalog';
import { ANALYTICS_FEATURES } from '../data/analyticsCatalog';
import { KEY_EXPIRY_OPTIONS, ROTATION_RUNBOOK } from '../data/authLifecycle';
import { MILESTONES, TEST_MATRIX, TS_CONTRACTS_CODE } from '../data/contractsAndRoadmap';
import { MONOREPO_ASCII, WINDOWS_ERGONOMICS } from '../data/monorepoData';
import { ARCHIVE_LAYOUT, SQLITE_DDL, SYNC_POLICY_ROWS } from '../data/schemaAndPipeline';

export function buildBlueprintMarkdown(): string {
  const endpointRows = API_ENDPOINTS.map(
    (e) =>
      `| ${e.domain} | \`${e.method}\` | \`${e.path}\` | ${e.truthLayer} | ${e.windowCap} | ${e.safeChunkDays} | ${e.verifyFlag ? '[VERIFY IN SWAGGER/DOCS]' : 'Confirmed'} |`
  ).join('\n');

  const gapRows = HARD_API_GAPS.map(
    (g) => `| ${g.capability} | ${g.impact} | ${g.reason} | ${g.mitigation} |`
  ).join('\n');

  const errorRows = HTTP_ERROR_MATRIX.map(
    (err) => `| ${err.code} | ${err.retryable ? 'Yes' : 'No'} | ${err.meaning} | ${err.action} |`
  ).join('\n');

  const supplementalRows = SUPPLEMENTAL_MATRIX.map(
    (s) => `| ${s.source} | ${s.useWhen} | ${s.quarantineRule} | ${s.schemaDestination} | ${s.pollutionRisk} |`
  ).join('\n');

  const regionalRows = REGIONAL_SERVERS.map(
    (r) => `| ${r.region} | \`${r.webHost}\` | \`${r.apiHost}\` | ${r.termsNotes} | ${r.verifyStatus} |`
  ).join('\n');

  const analyticsRows = ANALYTICS_FEATURES.map(
    (a) =>
      `| ${a.domain} | ${a.title} | ${a.minWindow} | ${a.confidenceTier} | ${a.requiredSources.join('; ')} | ${a.formulaSummary} |`
  ).join('\n');

  const expiryRows = KEY_EXPIRY_OPTIONS.map(
    (o) => `| ${o.days} days | ${o.profile} | ${o.alertAt} | ${o.annualRotations}/yr |`
  ).join('\n');

  const runbookLines = ROTATION_RUNBOOK.map((r) => `${r.step}. **${r.title}** — ${r.detail}`).join('\n');

  const syncRows = SYNC_POLICY_ROWS.map((s) => `| ${s.stage} | ${s.rule} | ${s.guarantee} |`).join('\n');

  const winRows = WINDOWS_ERGONOMICS.map((w) => `| \`${w.item}\` | ${w.purpose} |`).join('\n');

  const milestoneBlocks = MILESTONES.map(
    (m) =>
      `### ${m.phase}: ${m.title} (${m.duration})\n**Deliverables:**\n${m.deliverables.map((d) => `- ${d}`).join('\n')}\n\n**Exit Gate:**\n${m.exitGate.map((g) => `- [ ] ${g}`).join('\n')}`
  ).join('\n\n');

  const testRows = TEST_MATRIX.map(
    (t) => `| ${t.id} | ${t.priority} | ${t.category} | ${t.scenario} | ${t.expectedBehavior} |`
  ).join('\n');

  return `# GateWay — Garmin Connect Personal API Architecture Blueprint

Generated: ${new Date().toISOString().slice(0, 10)}
Scope: Single-user personal telemetry analytics platform centered on \`personal.connectapi.garmin.com\` (read-only GET surface + \`.FIT\` archive downloads).

> Note: Unconfirmed exact field names, range caps, rate-limit thresholds, and China region parity are explicitly marked \`[VERIFY IN SWAGGER/DOCS]\` for verification against your account's OpenAPI snapshot.

---

## 1. Exhaustive API Capability & Gap Audit

### Regional Servers & Terms Compliance
| Region | Web Host | API Host | Terms & Isolation | Status |
| :--- | :--- | :--- | :--- | :--- |
${regionalRows}

### Audited Endpoint Catalog (${API_ENDPOINTS.length} endpoints)
| Domain | Method | Path | Truth Layer | Query Window Cap | Safe Chunk | Verification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
${endpointRows}

### Hard API Gaps
| Capability | Impact | Reason | Mitigation |
| :--- | :--- | :--- | :--- |
${gapRows}

### HTTP Error Class Matrix
| Status | Retryable | Meaning | Recommended Handling |
| :--- | :--- | :--- | :--- |
${errorRows}

### Supplemental Source Decision Matrix
| Source | Use When | Quarantine Rule | Destination | Pollution Risk |
| :--- | :--- | :--- | :--- | :--- |
${supplementalRows}

---

## 2. User-Value & Analytics Catalog

| Domain | Feature | Min History Window | Confidence | Required Sources | Formula Summary |
| :--- | :--- | :--- | :--- | :--- | :--- |
${analyticsRows}

---

## 3. Professional Monorepo Folder Structure

\`\`\`text
${MONOREPO_ASCII}
\`\`\`

### Dependency Direction Rules
- \`packages/contracts\` has zero internal dependencies and is safe for web, api, cli, and pure math engines.
- \`packages/analytics-core\` imports only \`packages/contracts\` (100% pure, DB-agnostic, deterministic).
- \`apps/web\` may never import \`packages/garmin-client\`, \`packages/auth-vault\`, or \`packages/db\`.
- \`workers/fit-parser\` runs as an isolated Python 3.12+ sidecar; it reads \`data/raw/\` read-only and never mutates raw archives.

### Windows & VS Code Ergonomics
| File / Rule | Purpose |
| :--- | :--- |
${winRows}

---

## 4. Auth, Token Lifecycle & Rate-Limit Engineering

- **API Key TTL Options:** 30 / 90 / 180 / 365 days (one-time display at generation).
- **Bearer JWT TTL:** <= 24 hours; **no refresh tokens supported**.
- **Proactive Refresh:** Exchange key when \`now >= jwt.exp - 300s\` behind a single-flight mutex.
- **401 Handling:** Single-flight clear + re-exchange + 1 retry max. If \`/token\` returns 401, mark key revoked and stop.
- **429 Backoff:** Honor \`Retry-After\` header if present; else full-jitter exponential backoff \`random(0, min(120s, 2s * 2^attempt))\`, max 5 attempts, drop concurrency to 1.

### Key Expiration Policy Matrix
| Key TTL | Recommended Profile | Alert Thresholds | Rotations/Year |
| :--- | :--- | :--- | :--- |
${expiryRows}

### Zero-Downtime Key Rotation Runbook
${runbookLines}

---

## 5. Ingestion Pipeline, Archival & SQLite Schema

### Immutable Local Archive Layout
\`\`\`text
${ARCHIVE_LAYOUT}
\`\`\`

### Sync, Chunking & Backup Policy
| Stage | Rule | Guarantee |
| :--- | :--- | :--- |
${syncRows}

### Normalized SQLite DDL (\`0001_init.sql\`)
\`\`\`sql
${SQLITE_DDL}
\`\`\`

---

## 6. Reference Contracts, Build Phases & Test Strategy

### TypeScript Domain & Client Contracts
\`\`\`typescript
${TS_CONTRACTS_CODE}
\`\`\`

### 5 Gated Build Milestones

${milestoneBlocks}

### Verification Test Matrix
| ID | Priority | Category | Scenario | Expected Behavior |
| :--- | :--- | :--- | :--- | :--- |
${testRows}
`;
}

export function triggerFileDownload(filename: string, content: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
