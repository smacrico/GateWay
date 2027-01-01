import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  API_ENDPOINTS,
  ApiEndpoint,
  EndpointDomain,
  HARD_API_GAPS,
  HTTP_ERROR_MATRIX,
  SUPPLEMENTAL_MATRIX,
  TruthLayer,
} from '../data/apiCatalog';

type SubTab = 'endpoints' | 'gaps' | 'errors' | 'supplemental';

const DOMAIN_OPTIONS: ('All' | EndpointDomain)[] = [
  'All',
  'Activities & FIT',
  'Sleep & Recovery',
  'HRV & Autonomic',
  'Cardiovascular & Metabolic',
  'Body Composition & Nutrition',
  'Profile & Zones',
  'Cycle Tracking',
  'Auth',
];

const LAYER_OPTIONS: ('All' | TruthLayer)[] = ['All', 'Native JSON', 'FIT Unlockable', 'Auth Control'];

export function ApiAuditView() {
  const [subTab, setSubTab] = useState<SubTab>('endpoints');
  const [domain, setDomain] = useState<'All' | EndpointDomain>('All');
  const [layer, setLayer] = useState<'All' | TruthLayer>('All');
  const [verifyOnly, setVerifyOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(API_ENDPOINTS[1].id);

  const filteredEndpoints = useMemo(() => {
    const q = query.trim().toLowerCase();
    return API_ENDPOINTS.filter((ep) => {
      if (domain !== 'All' && ep.domain !== domain) return false;
      if (layer !== 'All' && ep.truthLayer !== layer) return false;
      if (verifyOnly && !ep.verifyFlag) return false;
      if (!q) return true;
      return (
        ep.name.toLowerCase().includes(q) ||
        ep.path.toLowerCase().includes(q) ||
        ep.domain.toLowerCase().includes(q) ||
        ep.keyFields.some((f) => f.toLowerCase().includes(q))
      );
    });
  }, [domain, layer, verifyOnly, query]);

  const selected: ApiEndpoint | undefined =
    API_ENDPOINTS.find((e) => e.id === selectedId) ?? filteredEndpoints[0];

  return (
    <div className="space-y-6">
      <header className="space-y-2 max-w-3xl">
        <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
          01. API capability audit · personal.connectapi.garmin.com
        </p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Endpoint Surface, Window Caps & Gaps
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Audits native JSON truths, binary <span className="font-mono text-xs">.FIT</span> unlockable telemetry, sparse-day behavior, HTTP error handling, and quarantine rules for supplemental exports.
        </p>
      </header>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg w-fit">
        {(
          [
            ['endpoints', `Endpoints (${API_ENDPOINTS.length})`],
            ['gaps', `Hard Gaps (${HARD_API_GAPS.length})`],
            ['errors', 'HTTP Error Matrix'],
            ['supplemental', 'Supplemental Sources'],
          ] as [SubTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === id
                ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'endpoints' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
            <div className="relative w-full lg:max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search endpoint path, field, or domain..."
                className="w-full pl-9 pr-8 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <select
                value={domain}
                onChange={(e) => setDomain(e.target.value as 'All' | EndpointDomain)}
                aria-label="Filter by domain"
                className="px-3 py-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
              >
                {DOMAIN_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d === 'All' ? 'All Domains' : d}
                  </option>
                ))}
              </select>

              <select
                value={layer}
                onChange={(e) => setLayer(e.target.value as 'All' | TruthLayer)}
                aria-label="Filter by truth layer"
                className="px-3 py-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
              >
                {LAYER_OPTIONS.map((l) => (
                  <option key={l} value={l}>
                    {l === 'All' ? 'All Layers' : l}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] text-slate-700 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={verifyOnly}
                  onChange={(e) => setVerifyOnly(e.target.checked)}
                  className="accent-teal-600"
                />
                <span>Verify-flagged only</span>
              </label>
            </div>
          </div>

          {/* Table + Inspector Split */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7 overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3.5 font-medium">Endpoint</th>
                    <th className="py-2.5 px-3 font-medium">Layer</th>
                    <th className="py-2.5 px-3 font-medium">Safe Chunk</th>
                    <th className="py-2.5 px-3.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filteredEndpoints.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                        No endpoints match these filters.{' '}
                        <button
                          type="button"
                          onClick={() => {
                            setDomain('All');
                            setLayer('All');
                            setVerifyOnly(false);
                            setQuery('');
                          }}
                          className="text-teal-700 dark:text-teal-400 underline cursor-pointer"
                        >
                          Reset filters
                        </button>
                      </td>
                    </tr>
                  ) : (
                    filteredEndpoints.map((ep) => {
                      const active = selected?.id === ep.id;
                      return (
                        <tr
                          key={ep.id}
                          onClick={() => setSelectedId(ep.id)}
                          className={`cursor-pointer transition-colors ${
                            active
                              ? 'bg-teal-50/70 dark:bg-teal-950/35'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2.5 px-3.5 min-w-[230px]">
                            <div className="font-medium text-slate-900 dark:text-slate-100 text-[13px]">
                              {ep.name}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[330px]">
                              {ep.method} {ep.path}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {ep.truthLayer}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-400 max-w-[160px]">
                            {ep.safeChunkDays}
                          </td>
                          <td className="py-2.5 px-3.5 text-xs text-right whitespace-nowrap font-medium">
                            <span
                              className={
                                ep.verifyFlag
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {ep.verifyFlag ? 'Verify' : 'Confirmed'}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Detail Inspector */}
            {selected && (
              <aside className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26] p-5 space-y-5 xl:sticky xl:top-20">
                <div className="space-y-1.5 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {selected.domain} · {selected.truthLayer} · {selected.method}
                  </div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {selected.name}
                  </h2>
                  <p className="font-mono text-xs break-all text-teal-700 dark:text-teal-400">
                    {selected.path}
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 pt-1">
                    {selected.description}
                  </p>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Query Window Cap</dt>
                    <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">{selected.windowCap}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Pagination</dt>
                    <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">{selected.pagination}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500 dark:text-slate-400">Sparse / Null Semantics</dt>
                    <dd className="mt-0.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                      {selected.sparseSemantics}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500 dark:text-slate-400">Verification Note</dt>
                    <dd
                      className={`mt-0.5 leading-relaxed ${
                        selected.verifyFlag
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {selected.verifyNotes}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-1.5">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Key Native Payload Fields</div>
                  <div className="font-mono text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-[#0B111A] border border-slate-200 dark:border-slate-800 rounded-md p-3">
                    {selected.keyFields.join(', ')}
                  </div>
                </div>

                {selected.fitUnlocks && selected.fitUnlocks.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Unlocked via Original .FIT Binary
                    </div>
                    <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 list-disc list-inside">
                      {selected.fitUnlocks.map((u) => (
                        <li key={u}>{u}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Expected HTTP Errors: </span>
                  <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    {selected.errors.join(' · ')}
                  </span>
                </div>
              </aside>
            )}
          </div>
        </div>
      )}

      {subTab === 'gaps' && (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Hard Gap Capability</th>
                <th className="py-3 px-4 font-medium">Product Impact</th>
                <th className="py-3 px-4 font-medium">Why Absent</th>
                <th className="py-3 px-4 font-medium">Recommended Mitigation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {HARD_API_GAPS.map((gap) => (
                <tr key={gap.capability} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-slate-100 min-w-[200px]">{gap.capability}</td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed min-w-[220px]">{gap.impact}</td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed min-w-[220px]">{gap.reason}</td>
                  <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-200 leading-relaxed min-w-[220px]">{gap.mitigation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'errors' && (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">HTTP Status</th>
                <th className="py-3 px-4 font-medium">Retryable</th>
                <th className="py-3 px-4 font-medium">Meaning</th>
                <th className="py-3 px-4 font-medium">Engine Action</th>
                <th className="py-3 px-4 font-medium">Operational Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {HTTP_ERROR_MATRIX.map((row) => (
                <tr key={row.code} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3.5 px-4 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.code}</td>
                  <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                    <span className={row.retryable ? 'text-amber-700 dark:text-amber-400 font-medium' : 'text-slate-500 dark:text-slate-400'}>
                      {row.retryable ? 'Yes (bounded)' : 'No'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed min-w-[220px]">{row.meaning}</td>
                  <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-200 leading-relaxed min-w-[240px]">{row.action}</td>
                  <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400 leading-relaxed min-w-[200px]">{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'supplemental' && (
        <div className="space-y-3">
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl leading-relaxed">
            Canonical Personal API tables are never polluted directly by external files. Supplemental sources land in{' '}
            <span className="font-mono">data/quarantine/</span> or dedicated namespaced tables with explicit provenance tags.
          </p>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Supplemental Source</th>
                  <th className="py-3 px-4 font-medium">When To Use</th>
                  <th className="py-3 px-4 font-medium">Quarantine / Dedupe Rule</th>
                  <th className="py-3 px-4 font-medium">Schema Destination</th>
                  <th className="py-3 px-4 font-medium">Pollution Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {SUPPLEMENTAL_MATRIX.map((row) => (
                  <tr key={row.source} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 px-4 font-medium text-xs text-slate-900 dark:text-slate-100 min-w-[190px]">{row.source}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed min-w-[200px]">{row.useWhen}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed min-w-[230px]">{row.quarantineRule}</td>
                    <td className="py-3.5 px-4 font-mono text-[11px] text-teal-700 dark:text-teal-400 min-w-[180px]">{row.schemaDestination}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 min-w-[180px]">{row.pollutionRisk}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
