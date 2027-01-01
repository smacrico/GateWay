import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import {
  ARCHIVE_LAYOUT,
  SQLITE_DDL,
  SQLITE_TABLES,
  SYNC_POLICY_ROWS,
} from '../data/schemaAndPipeline';
import { triggerFileDownload } from '../utils/exportMarkdown';

export function SchemaPipelineView() {
  const [groupFilter, setGroupFilter] = useState<string>('All');
  const [copiedSql, setCopiedSql] = useState(false);
  const [downloadedSql, setDownloadedSql] = useState(false);

  const tableCount = (SQLITE_DDL.match(/^CREATE TABLE\b/gm) ?? []).length;
  const indexCount = (SQLITE_DDL.match(/^CREATE INDEX\b/gm) ?? []).length;
  const viewCount = (SQLITE_DDL.match(/^CREATE VIEW\b/gm) ?? []).length;
  const lineCount = SQLITE_DDL.split('\n').length;

  const filteredTables = SQLITE_TABLES.filter(
    (t) => groupFilter === 'All' || t.group === groupFilter
  );

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SQLITE_DDL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      setCopiedSql(false);
    }
  };

  const handleDownloadSql = () => {
    triggerFileDownload('gateway_0001_init.sql', `${SQLITE_DDL}\n`, 'application/sql;charset=utf-8');
    setDownloadedSql(true);
    window.setTimeout(() => setDownloadedSql(false), 2000);
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
            05. Ingestion pipeline, archival & SQLite schema
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Idempotent Sync Engine & Normalized WAL DDL
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Content-addressed raw JSON and <span className="font-mono text-xs">.ZIP/.FIT</span> archives sit ahead of canonical SQLite tables, while versioned <span className="font-mono text-xs">derived_metrics</span> stay fully isolated and rebuildable.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadSql}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {downloadedSql ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
          <span>{downloadedSql ? 'Exported .sql' : 'Export SQL Schema'}</span>
        </button>
      </header>

      {/* Sync Policy Table */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Resumable Sync & Backup Policy
        </h2>
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Stage</th>
                <th className="py-3 px-4 font-medium">Implementation Rule</th>
                <th className="py-3 px-4 font-medium">Reliability Guarantee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {SYNC_POLICY_ROWS.map((row) => (
                <tr key={row.stage} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-medium text-xs text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.stage}</td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{row.rule}</td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed min-w-[210px]">{row.guarantee}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Archive Layout + Table Catalog Split */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
            Immutable Archive Layout (data/ gitignored)
          </div>
          <pre className="p-4 text-[11px] leading-relaxed font-mono text-slate-700 dark:text-slate-300 overflow-x-auto bg-slate-50/70 dark:bg-[#0B111A]">
            {ARCHIVE_LAYOUT}
          </pre>
        </div>

        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Table Catalog ({SQLITE_TABLES.length})
            </h2>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg">
              {['All', 'Control Plane', 'Immutable Archive', 'Canonical Telemetry', 'Derived Analytics'].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroupFilter(g)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    groupFilter === g
                      ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3.5 font-medium">Table</th>
                  <th className="py-2.5 px-3 font-medium">Layer</th>
                  <th className="py-2.5 px-3 font-medium">Dedupe Key</th>
                  <th className="py-2.5 px-3.5 font-medium">Retention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredTables.map((t) => (
                  <tr key={t.name} className="align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3.5">
                      <div className="font-mono font-medium text-teal-700 dark:text-teal-400">{t.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug max-w-[260px]">
                        {t.purpose}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">{t.group}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">{t.dedupeKey}</td>
                    <td className="py-2.5 px-3.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">{t.retention}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Complete SQLite DDL */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
              schemas/migrations/0001_init.sql
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Complete SQLite 3.45+ DDL: {tableCount} STRICT tables, {indexCount} indexes, {viewCount} view ({lineCount} lines).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopySql}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSql ? 'Copied SQL' : 'Copy DDL'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSql}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors cursor-pointer"
            >
              {downloadedSql ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
              <span>{downloadedSql ? 'Downloaded' : 'Download .sql'}</span>
            </button>
          </div>
        </div>
        <pre className="p-4 text-[11.5px] leading-relaxed font-mono text-slate-800 dark:text-slate-200 overflow-x-auto max-h-[520px] bg-slate-50/70 dark:bg-[#0B111A]">
          {SQLITE_DDL}
        </pre>
      </section>
    </div>
  );
}
