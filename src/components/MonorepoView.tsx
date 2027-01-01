import { useState } from 'react';
import { Check, Copy, Folder, FileCode2 } from 'lucide-react';
import { MONOREPO_ASCII, MONOREPO_NODES, WINDOWS_ERGONOMICS } from '../data/monorepoData';

export function MonorepoView() {
  const [selectedId, setSelectedId] = useState<string>('pkg-analytics-core');
  const [copied, setCopied] = useState(false);

  const selected = MONOREPO_NODES.find((n) => n.id === selectedId) ?? MONOREPO_NODES[0];

  const handleCopyAscii = async () => {
    try {
      await navigator.clipboard.writeText(MONOREPO_ASCII);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="space-y-2 max-w-3xl">
        <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
          03. Monorepo folder structure
        </p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Workspace Architecture & Dependency Boundaries
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Clean pnpm monorepo designed from scratch with strict separation between the read-only browser UI, OS keychain auth vault, read-only Garmin client, pure analytics engines, and optional Python 3.12+ <span className="font-mono text-xs">.FIT</span> worker.
        </p>
      </header>

      {/* Interactive Tree + Boundary Inspector */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26] overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Interactive Directory Tree (select a node to inspect rules)
            </span>
            <button
              type="button"
              onClick={handleCopyAscii}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy ASCII'}</span>
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {MONOREPO_NODES.map((node) => {
              const active = node.id === selected.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setSelectedId(node.id)}
                  className={`w-full text-left flex items-center justify-between gap-3 py-2.5 pr-4 transition-colors cursor-pointer ${
                    active
                      ? 'bg-teal-50/75 dark:bg-teal-950/35 text-slate-900 dark:text-slate-100'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                  }`}
                  style={{ paddingLeft: `${16 + node.depth * 22}px` }}
                >
                  <span className="flex items-center gap-2 min-w-0 font-mono text-xs">
                    {node.kind === 'folder' ? (
                      <Folder className="w-3.5 h-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                    ) : (
                      <FileCode2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    )}
                    <span className="truncate">{node.name}</span>
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                    {node.zone}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <aside className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26] p-5 space-y-5 xl:sticky xl:top-20">
          <div className="pb-4 border-b border-slate-100 dark:border-slate-800 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">{selected.zone}</div>
            <h2 className="font-mono text-sm font-semibold text-teal-700 dark:text-teal-400 break-all">
              {selected.path}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
              {selected.responsibility}
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-medium text-emerald-700 dark:text-emerald-400">Allowed Dependencies</div>
            <ul className="space-y-1 font-mono text-[11px] text-slate-700 dark:text-slate-300 list-disc list-inside">
              {selected.allowedImports.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-2 text-xs">
            <div className="font-medium text-rose-700 dark:text-rose-400">Forbidden Imports / Actions</div>
            <ul className="space-y-1 text-slate-700 dark:text-slate-300 list-disc list-inside">
              {selected.forbiddenImports.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1">
            <div className="text-slate-500 dark:text-slate-400">Security Boundary</div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{selected.securityNotes}</p>
          </div>
        </aside>
      </section>

      {/* Acyclic Dependency Flow Diagram */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Strict Acyclic Dependency Direction
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Arrows denote permitted compile-time imports. Reverse edges are blocked by eslint-plugin-boundaries.
          </p>
        </div>
        <div className="overflow-x-auto">
          <svg
            viewBox="0 0 820 185"
            className="w-full min-w-[660px] h-auto"
            role="img"
            aria-label="Acyclic monorepo dependency direction diagram"
          >
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" className="fill-slate-400 dark:fill-slate-500" />
              </marker>
            </defs>

            {/* Layer 1: Apps */}
            <rect x="20" y="20" width="155" height="44" rx="6" className="fill-slate-50 dark:fill-[#0B111A] stroke-slate-300 dark:stroke-slate-700" />
            <text x="97" y="40" textAnchor="middle" fontSize="12" className="fill-slate-900 dark:fill-slate-100 font-mono font-semibold">apps/web</text>
            <text x="97" y="55" textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400">Read-only UI</text>

            <rect x="20" y="76" width="155" height="44" rx="6" className="fill-slate-50 dark:fill-[#0B111A] stroke-slate-300 dark:stroke-slate-700" />
            <text x="97" y="96" textAnchor="middle" fontSize="12" className="fill-slate-900 dark:fill-slate-100 font-mono font-semibold">apps/api</text>
            <text x="97" y="111" textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400">127.0.0.1 bridge</text>

            <rect x="20" y="132" width="155" height="44" rx="6" className="fill-slate-50 dark:fill-[#0B111A] stroke-slate-300 dark:stroke-slate-700" />
            <text x="97" y="152" textAnchor="middle" fontSize="12" className="fill-slate-900 dark:fill-slate-100 font-mono font-semibold">apps/cli</text>
            <text x="97" y="167" textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400">Scheduler / Backfill</text>

            {/* Layer 2: Services */}
            <rect x="255" y="20" width="175" height="44" rx="6" className="fill-teal-50/70 dark:fill-teal-950/30 stroke-teal-500/60" />
            <text x="342" y="40" textAnchor="middle" fontSize="12" className="fill-slate-900 dark:fill-slate-100 font-mono font-semibold">analytics-core</text>
            <text x="342" y="55" textAnchor="middle" fontSize="10" className="fill-teal-700 dark:fill-teal-400">Pure math (0 I/O)</text>

            <rect x="255" y="76" width="175" height="44" rx="6" className="fill-slate-50 dark:fill-[#0B111A] stroke-slate-300 dark:stroke-slate-700" />
            <text x="342" y="96" textAnchor="middle" fontSize="12" className="fill-slate-900 dark:fill-slate-100 font-mono font-semibold">packages/db</text>
            <text x="342" y="111" textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400">SQLite WAL + migrations</text>

            <rect x="255" y="132" width="175" height="44" rx="6" className="fill-slate-50 dark:fill-[#0B111A] stroke-slate-300 dark:stroke-slate-700" />
            <text x="342" y="152" textAnchor="middle" fontSize="12" className="fill-slate-900 dark:fill-slate-100 font-mono font-semibold">sync-engine</text>
            <text x="342" y="167" textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400">Chunking + Archival</text>

            {/* Layer 3: Clients */}
            <rect x="490" y="132" width="145" height="44" rx="6" className="fill-slate-50 dark:fill-[#0B111A] stroke-slate-300 dark:stroke-slate-700" />
            <text x="562" y="152" textAnchor="middle" fontSize="11.5" className="fill-slate-900 dark:fill-slate-100 font-mono font-semibold">garmin-client</text>
            <text x="562" y="167" textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400">GET + auth-vault</text>

            {/* Layer 4: Shared kernel */}
            <rect x="665" y="48" width="135" height="90" rx="6" className="fill-slate-100/80 dark:fill-slate-900 stroke-slate-400 dark:stroke-slate-600" />
            <text x="732" y="88" textAnchor="middle" fontSize="12" className="fill-slate-900 dark:fill-slate-100 font-mono font-semibold">contracts</text>
            <text x="732" y="106" textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400">TS DTOs + Zod</text>
            <text x="732" y="121" textAnchor="middle" fontSize="9.5" className="fill-slate-500 dark:fill-slate-400">0 internal deps</text>

            {/* Edges */}
            <line x1="175" y1="42" x2="251" y2="42" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.4" markerEnd="url(#arrow)" />
            <line x1="175" y1="98" x2="251" y2="98" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.4" markerEnd="url(#arrow)" />
            <line x1="175" y1="92" x2="251" y2="48" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.2" markerEnd="url(#arrow)" />
            <line x1="175" y1="154" x2="251" y2="154" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.4" markerEnd="url(#arrow)" />
            <line x1="175" y1="146" x2="251" y2="105" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.2" markerEnd="url(#arrow)" />
            <line x1="430" y1="154" x2="486" y2="154" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.4" markerEnd="url(#arrow)" />
            <line x1="342" y1="132" x2="342" y2="124" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.2" markerEnd="url(#arrow)" />
            <line x1="430" y1="42" x2="661" y2="75" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.2" markerEnd="url(#arrow)" />
            <line x1="430" y1="98" x2="661" y2="95" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.2" markerEnd="url(#arrow)" />
            <line x1="635" y1="154" x2="662" y2="120" className="stroke-slate-400 dark:stroke-slate-500" strokeWidth="1.2" markerEnd="url(#arrow)" />
          </svg>
        </div>
      </section>

      {/* Windows & VS Code Ergonomics */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Windows & VS Code Local Ergonomics
        </h2>
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Artifact / Rule</th>
                <th className="py-3 px-4 font-medium">Engineering Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {WINDOWS_ERGONOMICS.map((w) => (
                <tr key={w.item} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono text-xs text-teal-700 dark:text-teal-400 whitespace-nowrap">
                    {w.item}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {w.purpose}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
