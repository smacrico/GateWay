import { ArrowRight, ShieldCheck, Database, GitBranch, KeyRound, Layers, CheckSquare } from 'lucide-react';
import { API_ENDPOINTS, HARD_API_GAPS, REGIONAL_SERVERS } from '../data/apiCatalog';
import { ANALYTICS_FEATURES } from '../data/analyticsCatalog';
import { SQLITE_TABLES } from '../data/schemaAndPipeline';

export type NavSectionId =
  | 'overview'
  | 'workbench'
  | 'api-audit'
  | 'analytics'
  | 'monorepo'
  | 'auth'
  | 'schema'
  | 'contracts';

interface OverviewViewProps {
  onNavigate: (section: NavSectionId) => void;
}

export function OverviewView({ onNavigate }: OverviewViewProps) {
  const verifyCount = API_ENDPOINTS.filter((e) => e.verifyFlag).length;
  const nativeCount = API_ENDPOINTS.filter((e) => e.truthLayer === 'Native JSON').length;
  const fitCount = API_ENDPOINTS.filter((e) => e.truthLayer === 'FIT Unlockable').length;

  const domainCounts = Array.from(
    API_ENDPOINTS.reduce((acc, ep) => {
      acc.set(ep.domain, (acc.get(ep.domain) ?? 0) + 1);
      return acc;
    }, new Map<string, number>())
  ).sort((a, b) => b[1] - a[1]);

  const maxCount = Math.max(...domainCounts.map(([, c]) => c), 1);

  const sectionCards: {
    id: NavSectionId;
    index: string;
    title: string;
    desc: string;
    meta: string;
    icon: typeof Database;
  }[] = [
    {
      id: 'api-audit',
      index: '01',
      title: 'API Capability & Gap Audit',
      desc: 'Full endpoint surface, query-window caps, HTTP error classes, .FIT unlocks, hard gaps, and quarantine matrix.',
      meta: `${API_ENDPOINTS.length} endpoints · ${verifyCount} flagged to verify`,
      icon: Layers,
    },
    {
      id: 'analytics',
      index: '02',
      title: 'User Value & Analytics Catalog',
      desc: 'Maps raw JSON and .FIT streams to HRV z-scores, sleep debt, PMC (CTL/ATL/TSB), decoupling, and data quality.',
      meta: `${ANALYTICS_FEATURES.length} models · interactive formula preview`,
      icon: ShieldCheck,
    },
    {
      id: 'monorepo',
      index: '03',
      title: 'Monorepo Folder Structure',
      desc: 'Clean single-user workspace with strict acyclic imports, Python 3.12+ FIT worker, and Windows/VS Code ergonomics.',
      meta: 'apps · packages · workers · schemas',
      icon: GitBranch,
    },
    {
      id: 'auth',
      index: '04',
      title: 'Auth, Token & Rate-Limit Engine',
      desc: 'Interactive state machine for 24h JWT TTL, single-flight 401 refresh, 429 jitter backoff, and zero-downtime rotation.',
      meta: '30/90/180/365d keys · no refresh token',
      icon: KeyRound,
    },
    {
      id: 'schema',
      index: '05',
      title: 'Sync Engine & SQLite Schema',
      desc: 'Idempotent chunked backfill, SHA-256 archival, 404 tombstones, normalized WAL DDL, and atomic backup policy.',
      meta: `${SQLITE_TABLES.length} tables · 1 analytical view`,
      icon: Database,
    },
    {
      id: 'contracts',
      index: '06',
      title: 'Contracts, Milestones & Tests',
      desc: 'TypeScript DTOs, client boundary interfaces, 5 gated implementation phases, and P0/P1 verification test cases.',
      meta: '5 gated milestones · 8 test vectors',
      icon: CheckSquare,
    },
  ];

  return (
    <div className="space-y-10">
      {/* Header Lead */}
      <section className="max-w-3xl space-y-3">
        <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
          Single-user architecture blueprint · personal.connectapi.garmin.com
        </p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
          Garmin Connect Personal API Audit & Analytics Platform
        </h1>
        <p className="text-[15px] leading-relaxed text-slate-600 dark:text-slate-300 max-w-[68ch]">
          An implementation-ready architectural specification separating verified Personal API capabilities, lossless{' '}
          <span className="font-mono text-[13px] text-slate-800 dark:text-slate-200">.FIT</span> archive unlocks, and hard read-only tier limits. Every unconfirmed endpoint detail, window cap, or regional quirk is explicitly tagged for OpenAPI verification.
        </p>
      </section>

      {/* Quiet Flat KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Audited Endpoints</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {API_ENDPOINTS.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {nativeCount} JSON · {fitCount} FIT binary · 1 auth
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Bearer Token TTL</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            24h max
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            No refresh token · key re-exchange
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">SQLite Schema</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {SQLITE_TABLES.length} tables
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            WAL mode · isolated derived layer
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Swagger Check Items</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
            {verifyCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Tagged to verify in Milestone 1
          </div>
        </div>
      </section>

      {/* Two-column architectural split: Domain surface + Core principles */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6">
          <div className="flex items-baseline justify-between gap-4 mb-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Endpoint Coverage by Domain
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {HARD_API_GAPS.length} documented hard gaps
            </span>
          </div>
          <div className="space-y-3.5">
            {domainCounts.map(([domain, count]) => {
              const pct = Math.round((count / maxCount) * 100);
              return (
                <div key={domain} className="grid grid-cols-[175px_1fr_36px] items-center gap-3 text-sm">
                  <span className="text-slate-700 dark:text-slate-300 truncate">{domain}</span>
                  <div className="h-2 rounded-sm bg-slate-100 dark:bg-slate-800/80 overflow-hidden">
                    <div
                      className="h-full bg-teal-600 dark:bg-teal-500 rounded-sm transition-transform origin-left"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs tabular-nums text-right text-slate-600 dark:text-slate-400">
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Core Platform Invariants
            </h2>
            <dl className="space-y-3.5 text-sm">
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <dt className="font-medium text-slate-900 dark:text-slate-100">Read-Only Source Authority</dt>
                <dd className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Garmin Connect remains the write authority. The local client enforces GET-only calls (plus POST token exchange).
                </dd>
              </div>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <dt className="font-medium text-slate-900 dark:text-slate-100">Immutable Raw First</dt>
                <dd className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Every JSON response and .ZIP/.FIT binary lands content-addressed on disk before parsing, enabling lossless recomputation.
                </dd>
              </div>
              <div className="pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <dt className="font-medium text-slate-900 dark:text-slate-100">Zero Secret Leakage</dt>
                <dd className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  API keys stay inside Windows Credential Manager / OS keychain. Browser UI never touches keys, JWTs, or SQLite.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-900 dark:text-slate-100">Isolated Analytics Layer</dt>
                <dd className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Pure TS engines write versioned outputs to <span className="font-mono text-xs">derived_metrics</span> without mutating canonical telemetry.
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Regional Host Matrix */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Regional Server & Terms Scope
        </h2>
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Region</th>
                <th className="py-3 px-4 font-medium">Web Portal</th>
                <th className="py-3 px-4 font-medium">Personal API Host</th>
                <th className="py-3 px-4 font-medium">Compliance & Isolation</th>
                <th className="py-3 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {REGIONAL_SERVERS.map((r) => (
                <tr key={r.region} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">{r.region}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">{r.webHost}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">{r.apiHost}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-400 min-w-[260px]">{r.termsNotes}</td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">
                    <span className={r.verifyStatus.includes('VERIFY') ? 'text-amber-700 dark:text-amber-400 font-medium' : 'text-emerald-700 dark:text-emerald-400 font-medium'}>
                      {r.verifyStatus}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section Directory */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Architecture Sections
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sectionCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onNavigate(card.id)}
                className="group text-left border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] hover:border-teal-600/60 dark:hover:border-teal-500/60 rounded-lg p-5 transition-colors flex flex-col justify-between gap-4 cursor-pointer"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">{card.index}. Section</span>
                    <Icon className="w-4 h-4 text-slate-400 group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors" />
                  </div>
                  <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                    {card.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {card.desc}
                  </p>
                </div>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800/80">
                  <span className="text-slate-500 dark:text-slate-400">{card.meta}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
