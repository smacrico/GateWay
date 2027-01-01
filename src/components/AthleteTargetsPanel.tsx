import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import type { AthleteTargets } from '../utils/journalMeta';

interface AthleteTargetsPanelProps {
  targets: AthleteTargets;
  onSaved: (updated: AthleteTargets) => void;
}

export function AthleteTargetsPanel({ targets, onSaved }: AthleteTargetsPanelProps) {
  const [sleepGoal, setSleepGoal] = useState(targets.sleep_goal_hrs);
  const [weeklyHrs, setWeeklyHrs] = useState(targets.weekly_hours_target);
  const [weeklyKm, setWeeklyKm] = useState(targets.weekly_distance_km_target);
  const [weightGoal, setWeightGoal] = useState(targets.weight_goal_kg);
  const [maxHr, setMaxHr] = useState(targets.max_hr_bpm);
  const [rhrBase, setRhrBase] = useState<string>(
    targets.resting_hr_baseline_bpm !== null ? String(targets.resting_hr_baseline_bpm) : ''
  );
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setSleepGoal(targets.sleep_goal_hrs);
    setWeeklyHrs(targets.weekly_hours_target);
    setWeeklyKm(targets.weekly_distance_km_target);
    setWeightGoal(targets.weight_goal_kg);
    setMaxHr(targets.max_hr_bpm);
    setRhrBase(targets.resting_hr_baseline_bpm !== null ? String(targets.resting_hr_baseline_bpm) : '');
  }, [targets]);

  const handleSave = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const resp = await fetch('/api/targets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sleep_goal_hrs: sleepGoal,
          weekly_hours_target: weeklyHrs,
          weekly_distance_km_target: weeklyKm,
          weight_goal_kg: weightGoal,
          max_hr_bpm: maxHr,
          resting_hr_baseline_bpm: rhrBase.trim() === '' ? null : Number(rhrBase),
        }),
      });
      if (!resp.ok) {
        setMsg('Failed to save athlete targets.');
        return;
      }
      const data = (await resp.json()) as { targets: AthleteTargets; metricsWritten: number };
      onSaved(data.targets);
      setMsg(`Saved targets & recomputed ${data.metricsWritten} derived rows (sleep debt updated).`);
    } catch {
      setMsg('Network error saving targets.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Athlete Profile &amp; Targets
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Persisted in SQLite (<span className="font-mono">athlete_targets</span>). Updating your nightly sleep goal automatically recomputes 7-day rolling sleep debt and Readiness scores.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
        <label className="space-y-1">
          <span className="text-slate-600 dark:text-slate-300">Nightly Sleep Goal (hrs)</span>
          <input
            type="number"
            min={5}
            max={11}
            step={0.25}
            value={sleepGoal}
            onChange={(e) => setSleepGoal(Number(e.target.value) || 7.5)}
            className="w-full px-3 py-2 font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
          />
        </label>

        <label className="space-y-1">
          <span className="text-slate-600 dark:text-slate-300">Weekly Volume Goal (hrs)</span>
          <input
            type="number"
            min={0.5}
            max={40}
            step={0.5}
            value={weeklyHrs}
            onChange={(e) => setWeeklyHrs(Number(e.target.value) || 7)}
            className="w-full px-3 py-2 font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
          />
        </label>

        <label className="space-y-1">
          <span className="text-slate-600 dark:text-slate-300">Weekly Distance Goal (km)</span>
          <input
            type="number"
            min={1}
            max={500}
            step={1}
            value={weeklyKm}
            onChange={(e) => setWeeklyKm(Number(e.target.value) || 45)}
            className="w-full px-3 py-2 font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
          />
        </label>

        <label className="space-y-1">
          <span className="text-slate-600 dark:text-slate-300">Target Weight (kg)</span>
          <input
            type="number"
            min={30}
            max={200}
            step={0.5}
            value={weightGoal}
            onChange={(e) => setWeightGoal(Number(e.target.value) || 70.5)}
            className="w-full px-3 py-2 font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
          />
        </label>

        <label className="space-y-1">
          <span className="text-slate-600 dark:text-slate-300">Max Heart Rate (bpm)</span>
          <input
            type="number"
            min={130}
            max={225}
            step={1}
            value={maxHr}
            onChange={(e) => setMaxHr(Number(e.target.value) || 188)}
            className="w-full px-3 py-2 font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
          />
        </label>

        <label className="space-y-1">
          <span className="text-slate-600 dark:text-slate-300">Resting HR Baseline Override (optional)</span>
          <input
            type="number"
            min={30}
            max={110}
            step={0.5}
            placeholder="Auto 28d mean"
            value={rhrBase}
            onChange={(e) => setRhrBase(e.target.value)}
            className="w-full px-3 py-2 font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving & Recomputing…' : 'Save Targets'}</span>
        </button>
        {msg && <span className="text-xs text-teal-700 dark:text-teal-400">{msg}</span>}
      </div>
    </section>
  );
}
