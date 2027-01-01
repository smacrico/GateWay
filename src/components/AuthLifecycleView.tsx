import { useMemo, useState } from 'react';
import {
  AUTH_STATES,
  KEY_EXPIRY_OPTIONS,
  ROTATION_RUNBOOK,
  computeBackoffSchedule,
} from '../data/authLifecycle';

export function AuthLifecycleView() {
  const [activeStateId, setActiveStateId] = useState<string>('token_active');
  const [baseMs, setBaseMs] = useState<number>(2000);
  const [capMs, setCapMs] = useState<number>(120000);
  const [retryAfterSec, setRetryAfterSec] = useState<number>(0);

  const activeState = AUTH_STATES.find((s) => s.id === activeStateId) ?? AUTH_STATES[0];

  const schedule = useMemo(
    () => computeBackoffSchedule(baseMs, capMs, 5, retryAfterSec > 0 ? retryAfterSec : null),
    [baseMs, capMs, retryAfterSec]
  );

  const maxScheduleSec = Math.max(...schedule.map((r) => r.rawCapSec), 10);

  const toneText = (tone: string) => {
    if (tone === 'nominal') return 'text-emerald-700 dark:text-emerald-400';
    if (tone === 'warn') return 'text-amber-700 dark:text-amber-400';
    if (tone === 'error') return 'text-rose-700 dark:text-rose-400';
    return 'text-slate-600 dark:text-slate-300';
  };

  return (
    <div className="space-y-8">
      <header className="space-y-2 max-w-3xl">
        <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
          04. Auth, token lifecycle & rate-limit engineering
        </p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Token State Machine, 429 Backoff & Rotation
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          The Personal API issues JWT bearer tokens lasting up to 24 hours with <strong className="font-semibold text-slate-800 dark:text-slate-200">no refresh token</strong>. Click any state below to step through transitions, single-flight locking, and retry guardrails.
        </p>
      </header>

      {/* Interactive State Machine */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
          {AUTH_STATES.map((st) => {
            const isActive = st.id === activeState.id;
            const isNext = activeState.nextStates.includes(st.id);
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setActiveStateId(st.id)}
                className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                  isActive
                    ? 'border-teal-600 dark:border-teal-400 bg-teal-50/70 dark:bg-teal-950/35'
                    : isNext
                    ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111A26] hover:border-teal-500/60'
                    : 'border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-[#111A26]/70 opacity-80 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className={toneText(st.tone)}>
                    {st.tone === 'nominal'
                      ? 'Active'
                      : st.tone === 'warn'
                      ? 'Caution'
                      : st.tone === 'error'
                      ? 'Fault'
                      : 'Transition'}
                  </span>
                  {isNext && <span className="font-mono text-teal-700 dark:text-teal-400">next →</span>}
                </div>
                <div className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {st.label}
                </div>
              </button>
            );
          })}
        </div>

        <aside className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-5 space-y-4">
          <div className="space-y-1 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">state: {activeState.id}</div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {activeState.label}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
              {activeState.summary}
            </p>
          </div>

          <div className="text-xs space-y-1">
            <div className="text-slate-500 dark:text-slate-400">Entry Trigger</div>
            <div className="font-mono text-[11px] text-teal-700 dark:text-teal-400">
              {activeState.trigger}
            </div>
          </div>

          <div className="text-xs space-y-1.5">
            <div className="text-slate-500 dark:text-slate-400">Engineering Guardrails</div>
            <ul className="list-disc list-inside space-y-1 text-slate-700 dark:text-slate-300 leading-relaxed">
              {activeState.guardRails.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="text-xs text-slate-500 dark:text-slate-400">Step to Valid Next State</div>
            <div className="flex flex-wrap gap-2">
              {activeState.nextStates.map((nextId) => {
                const target = AUTH_STATES.find((s) => s.id === nextId);
                if (!target) return null;
                return (
                  <button
                    key={nextId}
                    type="button"
                    onClick={() => setActiveStateId(nextId)}
                    className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 hover:border-teal-600 dark:hover:border-teal-400 transition-colors cursor-pointer"
                  >
                    {target.label} →
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </section>

      {/* Interactive 429 Backoff + Full Jitter Calculator */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              429 Exponential Backoff + Full Jitter Calculator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
              sleep = Retry-After ?? random(0, min(capMs, baseMs × 2^(attempt−1)))
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-slate-500 dark:text-slate-400">Base Delay (ms)</span>
              <input
                type="number"
                min={500}
                max={10000}
                step={500}
                value={baseMs}
                onChange={(e) => setBaseMs(Math.max(500, Number(e.target.value) || 2000))}
                className="w-28 px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500 dark:text-slate-400">Cap (ms)</span>
              <input
                type="number"
                min={10000}
                max={300000}
                step={10000}
                value={capMs}
                onChange={(e) => setCapMs(Math.max(10000, Number(e.target.value) || 120000))}
                className="w-28 px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-500 dark:text-slate-400">Retry-After (s, 0=absent)</span>
              <input
                type="number"
                min={0}
                max={120}
                value={retryAfterSec}
                onChange={(e) => setRetryAfterSec(Math.max(0, Number(e.target.value) || 0))}
                className="w-28 px-2.5 py-1.5 font-mono tabular-nums rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        </div>

        <div className="space-y-3">
          {schedule.map((row) => {
            const capPct = Math.round((row.rawCapSec / maxScheduleSec) * 100);
            const samplePct = Math.round((row.sampleSec / maxScheduleSec) * 100);
            return (
              <div key={row.attempt} className="grid grid-cols-[88px_1fr_140px] items-center gap-3 text-xs">
                <span className="font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                  Attempt {row.attempt}
                </span>
                <div className="h-3 rounded-sm bg-slate-100 dark:bg-slate-800 relative overflow-hidden">
                  <div
                    className="absolute inset-y-0 left-0 bg-slate-300/70 dark:bg-slate-700/70 rounded-sm"
                    style={{ width: `${capPct}%` }}
                  />
                  <div
                    className={`absolute inset-y-0 left-0 rounded-sm ${
                      row.source === 'Retry-After'
                        ? 'bg-amber-600 dark:bg-amber-500'
                        : 'bg-teal-600 dark:bg-teal-500'
                    }`}
                    style={{ width: `${samplePct}%` }}
                  />
                </div>
                <span className="font-mono tabular-nums text-right text-slate-600 dark:text-slate-400">
                  {row.sampleSec}s / cap {row.rawCapSec}s
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Light bar = exponential ceiling · Colored bar = illustrative applied sleep ({retryAfterSec > 0 ? 'Retry-After override active on attempt 1' : 'full jitter sample'}).
        </p>
      </section>

      {/* Expiry Options + Rotation Runbook */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Selectable API Key Expirations
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">TTL</th>
                <th className="py-2.5 px-3 font-medium">Recommended Use</th>
                <th className="py-2.5 px-4 font-medium text-right">Alerts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {KEY_EXPIRY_OPTIONS.map((opt) => (
                <tr key={opt.days}>
                  <td className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {opt.days}d
                  </td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                    {opt.profile}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {opt.alertAt}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Zero-Downtime Key Rotation Runbook
          </h2>
          <ol className="space-y-3">
            {ROTATION_RUNBOOK.map((item) => (
              <li
                key={item.step}
                className="grid grid-cols-[28px_1fr] gap-2.5 pb-3 border-b last:border-b-0 last:pb-0 border-slate-100 dark:border-slate-800/80"
              >
                <span className="font-mono text-xs tabular-nums text-teal-700 dark:text-teal-400 pt-0.5">
                  {item.step}.
                </span>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                    {item.detail}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}
