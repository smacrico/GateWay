import { useEffect, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { MILESTONES, TEST_MATRIX, TS_CONTRACTS_CODE } from '../data/contractsAndRoadmap';
import { triggerFileDownload } from '../utils/exportMarkdown';

const STORAGE_KEY = 'gateway_milestone_gates_v1';

export function ContractsRoadmapView() {
  const [checkedGates, setCheckedGates] = useState<Record<string, boolean>>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [copiedTs, setCopiedTs] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(checkedGates));
    } catch {
      // Ignore storage quota errors
    }
  }, [checkedGates]);

  const totalGates = MILESTONES.reduce((sum, m) => sum + m.exitGate.length, 0);
  const doneGates = Object.values(checkedGates).filter(Boolean).length;

  const toggleGate = (key: string) => {
    setCheckedGates((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopyTs = async () => {
    try {
      await navigator.clipboard.writeText(TS_CONTRACTS_CODE);
      setCopiedTs(true);
      window.setTimeout(() => setCopiedTs(false), 1800);
    } catch {
      setCopiedTs(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="space-y-2 max-w-3xl">
        <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
          06. Reference contracts, build phases & test strategy
        </p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          TypeScript DTOs, Gated Milestones & Test Vectors
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Shared zero-dependency contracts isolate ingestion from analytics. Track build exit gates directly below — progress saves locally in your browser.
        </p>
      </header>

      {/* 5 Gated Milestones */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            5 Gated Build Milestones
          </h2>
          <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              Exit gates passed: {doneGates} / {totalGates}
            </span>
            {doneGates > 0 && (
              <button
                type="button"
                onClick={() => setCheckedGates({})}
                className="text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {MILESTONES.map((ms) => (
            <article
              key={ms.id}
              className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-5 space-y-4"
            >
              <div className="space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {ms.phase} · {ms.duration}
                </div>
                <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                  {ms.title}
                </h3>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="font-medium text-slate-700 dark:text-slate-300">Key Deliverables</div>
                <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc list-inside leading-relaxed">
                  {ms.deliverables.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs">
                <div className="font-medium text-teal-700 dark:text-teal-400">Exit Gate Checklist</div>
                <div className="space-y-1.5">
                  {ms.exitGate.map((g, idx) => {
                    const key = `${ms.id}-${idx}`;
                    const checked = Boolean(checkedGates[key]);
                    return (
                      <label
                        key={key}
                        className="flex items-start gap-2.5 text-slate-700 dark:text-slate-300 cursor-pointer select-none leading-relaxed"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleGate(key)}
                          className="mt-0.5 accent-teal-600 shrink-0"
                        />
                        <span className={checked ? 'line-through text-slate-400 dark:text-slate-500' : ''}>
                          {g}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Verification Test Matrix */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Verification Test Matrix
        </h2>
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">ID</th>
                <th className="py-3 px-3 font-medium">Priority</th>
                <th className="py-3 px-3 font-medium">Scenario</th>
                <th className="py-3 px-3 font-medium">Fault / Fixture Setup</th>
                <th className="py-3 px-4 font-medium">Expected Behavior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {TEST_MATRIX.map((tc) => (
                <tr key={tc.id} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {tc.id}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap font-medium">
                    <span className={tc.priority.startsWith('P0') ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'}>
                      {tc.priority}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-slate-900 dark:text-slate-100 min-w-[180px]">
                    <div className="font-medium">{tc.scenario}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{tc.category}</div>
                  </td>
                  <td className="py-3 px-3 text-slate-600 dark:text-slate-400 leading-relaxed min-w-[210px]">{tc.setup}</td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300 leading-relaxed min-w-[250px]">{tc.expectedBehavior}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* TypeScript Reference Contracts */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
              packages/contracts/src/index.ts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pure TypeScript DTOs and read-only Garmin client interface boundary.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyTs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {copiedTs ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedTs ? 'Copied TS' : 'Copy Contracts'}</span>
            </button>
            <button
              type="button"
              onClick={() => triggerFileDownload('contracts.ts', TS_CONTRACTS_CODE, 'text/typescript;charset=utf-8')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download .ts</span>
            </button>
          </div>
        </div>
        <pre className="p-4 text-[11.5px] leading-relaxed font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-[480px] bg-slate-50/70 dark:bg-[#0B111A]">
          {TS_CONTRACTS_CODE}
        </pre>
      </section>
    </div>
  );
}
