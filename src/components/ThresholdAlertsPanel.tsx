import { useEffect, useMemo, useState } from 'react';
import { Bell, HeartPulse, Moon, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { SleepPoint } from './SleepArchitectureChart';
import {
  DEFAULT_THRESHOLD_SETTINGS,
  evaluateThresholdAlerts,
  loadThresholdSettings,
  saveThresholdSettings,
} from '../utils/thresholdAlerts';
import type { RestingHrPoint, ThresholdSettings } from '../utils/thresholdAlerts';

interface ThresholdAlertsPanelProps {
  rhr: RestingHrPoint[];
  sleep: SleepPoint[];
}

export function ThresholdAlertsPanel({ rhr, sleep }: ThresholdAlertsPanelProps) {
  const [settings, setSettings] = useState<ThresholdSettings>(() => loadThresholdSettings());
  const [open, setOpen] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    saveThresholdSettings(settings);
  }, [settings]);

  const allAlerts = useMemo(
    () => evaluateThresholdAlerts(rhr, sleep, settings),
    [rhr, sleep, settings]
  );

  const activeAlerts = useMemo(
    () => allAlerts.filter((a) => !dismissedIds[a.id]),
    [allAlerts, dismissedIds]
  );

  const dismissedCount = allAlerts.length - activeAlerts.length;
  const criticalCount = activeAlerts.filter((a) => a.severity === 'critical').length;
  const visibleAlerts = showAll ? activeAlerts : activeAlerts.slice(0, 4);

  const latestRhr = rhr.length > 0 ? rhr[rhr.length - 1] : null;
  const latestSleep = sleep.length > 0 ? sleep[sleep.length - 1] : null;
  const hasData = rhr.length > 0 || sleep.length > 0;

  const update = <K extends keyof ThresholdSettings>(key: K, value: ThresholdSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleReset = () => {
    setSettings(DEFAULT_THRESHOLD_SETTINGS);
    setDismissedIds({});
  };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg overflow-hidden">
      {/* Header Bar */}
      <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Bell
            className={`w-4 h-4 shrink-0 ${
              criticalCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : activeAlerts.length > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Threshold Notifications
              </span>
              {!hasData ? (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Waiting for synced resting HR or sleep data
                </span>
              ) : activeAlerts.length > 0 ? (
                <span
                  className={`text-xs font-mono tabular-nums font-medium ${
                    criticalCount > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {activeAlerts.length} warning{activeAlerts.length === 1 ? '' : 's'} in last{' '}
                  {settings.lookbackDays === 1 ? 'day' : `${settings.lookbackDays}d`}
                </span>
              ) : (
                <span className="text-xs text-emerald-700 dark:text-emerald-400">
                  All monitored thresholds nominal (
                  {settings.lookbackDays === 1 ? 'latest day' : `last ${settings.lookbackDays}d`})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {dismissedCount > 0 && (
            <button
              type="button"
              onClick={() => setDismissedIds({})}
              className="text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Restore {dismissedCount}
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{open ? 'Hide Settings' : 'Alert Thresholds'}</span>
          </button>
        </div>
      </div>

      {/* Active Alerts List */}
      {activeAlerts.length > 0 && (
        <div className="border-t border-slate-100 dark:border-slate-800/80 divide-y divide-slate-100 dark:divide-slate-800/70">
          {visibleAlerts.map((alert) => {
            const isCritical = alert.severity === 'critical';
            const isRhr = alert.kind === 'rhr_spike' || alert.kind === 'rhr_ceiling';
            return (
              <div
                key={alert.id}
                className={`px-5 py-3 flex items-start justify-between gap-4 border-l-2 ${
                  isCritical
                    ? 'border-l-rose-500 bg-rose-50/40 dark:bg-rose-950/15'
                    : 'border-l-amber-500 bg-amber-50/40 dark:bg-amber-950/15'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {isRhr ? (
                    <HeartPulse
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        isCritical
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    />
                  ) : (
                    <Moon
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        isCritical
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {alert.title}
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {alert.date}
                      </span>
                      <span
                        className={`font-mono font-medium tabular-nums ${
                          isCritical
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {alert.metricLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {alert.guidance}{' '}
                      <span className="font-mono text-slate-500 dark:text-slate-500">
                        ({alert.thresholdLabel})
                      </span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDismissedIds((prev) => ({ ...prev, [alert.id]: true }))}
                  aria-label={`Dismiss ${alert.title} for ${alert.date}`}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}

          {activeAlerts.length > 4 && (
            <div className="px-5 py-2 bg-slate-50/50 dark:bg-[#0B111A]/30 flex justify-between items-center text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Showing {visibleAlerts.length} of {activeAlerts.length} alerts
              </span>
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                {showAll ? 'Show fewer' : `Show all ${activeAlerts.length}`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Customizable Settings Panel */}
      {open && (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B111A]/40 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Evaluation Window:</span>
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-lg">
                {([1, 3, 7] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => update('lookbackDays', d)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md tabular-nums cursor-pointer transition-colors ${
                      settings.lookbackDays === d
                        ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {d === 1 ? 'Latest day' : `Last ${d}d`}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Resting HR Spike Settings */}
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-md p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <HeartPulse className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Resting Heart Rate Spikes
                  </h3>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.rhrEnabled}
                    onChange={(e) => update('rhrEnabled', e.target.checked)}
                    className="accent-teal-600"
                  />
                  <span>{settings.rhrEnabled ? 'Enabled' : 'Paused'}</span>
                </label>
              </div>

              <div
                className={`space-y-4 ${settings.rhrEnabled ? '' : 'opacity-50 pointer-events-none'}`}
              >
                <label className="block space-y-1.5">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">
                      Spike above 28d baseline
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      +{settings.rhrSpikeDeltaBpm} bpm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={15}
                    step={1}
                    value={settings.rhrSpikeDeltaBpm}
                    onChange={(e) => update('rhrSpikeDeltaBpm', Number(e.target.value))}
                    className="w-full accent-teal-600 cursor-pointer"
                  />
                </label>

                <label className="block space-y-1.5">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">Absolute RHR ceiling</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {settings.rhrAbsoluteMaxBpm} bpm
                    </span>
                  </div>
                  <input
                    type="range"
                    min={45}
                    max={110}
                    step={1}
                    value={settings.rhrAbsoluteMaxBpm}
                    onChange={(e) => update('rhrAbsoluteMaxBpm', Number(e.target.value))}
                    className="w-full accent-teal-600 cursor-pointer"
                  />
                </label>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {latestRhr
                  ? `Latest: ${latestRhr.restingHrBpm} bpm · 28d baseline: ${
                      latestRhr.baseline28dBpm !== null
                        ? `${latestRhr.baseline28dBpm.toFixed(1)} bpm`
                        : 'warming up'
                    }${
                      latestRhr.baseline28dBpm !== null
                        ? ` · spike at >= ${(
                            latestRhr.baseline28dBpm + settings.rhrSpikeDeltaBpm
                          ).toFixed(1)}`
                        : ''
                    }`
                  : 'No resting HR readings synced yet.'}
              </div>
            </div>

            {/* Sleep Deficit Settings */}
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-md p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Moon className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Sleep Deficit Warnings
                  </h3>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={settings.sleepEnabled}
                    onChange={(e) => update('sleepEnabled', e.target.checked)}
                    className="accent-teal-600"
                  />
                  <span>{settings.sleepEnabled ? 'Enabled' : 'Paused'}</span>
                </label>
              </div>

              <div
                className={`space-y-4 ${settings.sleepEnabled ? '' : 'opacity-50 pointer-events-none'}`}
              >
                <label className="block space-y-1.5">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">
                      Minimum single-night sleep
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {settings.minSleepNightHrs.toFixed(1)} h
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={9}
                    step={0.5}
                    value={settings.minSleepNightHrs}
                    onChange={(e) => update('minSleepNightHrs', Number(e.target.value))}
                    className="w-full accent-teal-600 cursor-pointer"
                  />
                </label>

                <label className="block space-y-1.5">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">
                      Max 7-day rolling sleep debt
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {settings.maxSleepDebt7dHrs.toFixed(1)} h
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={15}
                    step={0.5}
                    value={settings.maxSleepDebt7dHrs}
                    onChange={(e) => update('maxSleepDebt7dHrs', Number(e.target.value))}
                    className="w-full accent-teal-600 cursor-pointer"
                  />
                </label>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {latestSleep
                  ? `Latest: ${
                      latestSleep.durationHrs !== null
                        ? `${latestSleep.durationHrs.toFixed(1)}h`
                        : '—'
                    } · 7d debt: ${
                      latestSleep.debt7dHrs !== null ? `${latestSleep.debt7dHrs.toFixed(1)}h` : '—'
                    }`
                  : 'No sleep nights synced yet.'}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Thresholds are saved locally in your browser and re-evaluate immediately against synced
            resting HR and sleep telemetry.
          </p>
        </div>
      )}
    </section>
  );
}
