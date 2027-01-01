import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PmcPoint } from './PerformanceManagementChart';
import type { JournalEntry } from '../utils/journalMeta';
import { formatJournalTagLabel } from '../utils/journalMeta';

export interface ActivityListItem {
  activity_id: number;
  start_time_local: string;
  sport_type: string;
  name: string | null;
  distance_m: number | null;
  duration_sec: number | null;
  avg_hr_bpm: number | null;
  max_hr_bpm?: number | null;
  elevation_gain_m?: number | null;
  calories_kcal?: number | null;
  aerobic_te?: number | null;
  anaerobic_te?: number | null;
  has_fit_archive: number;
  source_origin: string | null;
}

interface TrainingLoadCalendarProps {
  activities: ActivityListItem[];
  pmc: PmcPoint[];
  journalByDate: Map<string, JournalEntry>;
  onSelectActivity: (id: number) => void;
  onSelectDate?: (date: string) => void;
  focusEndDate?: string;
}

interface DetailLite {
  decouplingPct: number | null;
  lapsCount: number;
}

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatPace(distanceM: number | null, durationSec: number | null, sport: string): string {
  if (!distanceM || !durationSec || distanceM <= 0 || durationSec <= 0) return '—';
  const km = distanceM / 1000;
  if (sport.toLowerCase().includes('cycl') || sport.toLowerCase().includes('bike')) {
    return `${(km / (durationSec / 3600)).toFixed(1)} km/h`;
  }
  const secPerKm = durationSec / km;
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return `${m}:${String(s).padStart(2, '0')} /km`;
}

export function TrainingLoadCalendar({
  activities,
  pmc,
  journalByDate,
  onSelectActivity,
  onSelectDate,
  focusEndDate,
}: TrainingLoadCalendarProps) {
  const latestMonthIso = useMemo(() => {
    if (focusEndDate && /^\d{4}-\d{2}-\d{2}$/.test(focusEndDate)) {
      return focusEndDate.slice(0, 7);
    }
    const dates = [
      ...pmc.map((p) => p.date),
      ...activities.map((a) => a.start_time_local.slice(0, 10)),
    ].sort();
    return dates.length > 0 ? dates[dates.length - 1].slice(0, 7) : new Date().toISOString().slice(0, 7);
  }, [pmc, activities, focusEndDate]);

  const [monthIso, setMonthIso] = useState<string>(latestMonthIso);
  const [compareA, setCompareA] = useState<number | null>(null);
  const [compareB, setCompareB] = useState<number | null>(null);
  const [detailA, setDetailA] = useState<DetailLite | null>(null);
  const [detailB, setDetailB] = useState<DetailLite | null>(null);

  useEffect(() => {
    setMonthIso(latestMonthIso);
  }, [latestMonthIso]);

  useEffect(() => {
    if (activities.length >= 1 && compareA === null) {
      setCompareA(activities[0].activity_id);
    }
    if (activities.length >= 2 && compareB === null) {
      setCompareB(activities[1].activity_id);
    }
  }, [activities, compareA, compareB]);

  useEffect(() => {
    if (compareA === null) {
      setDetailA(null);
      return;
    }
    let active = true;
    fetch(`/api/activities/${compareA}/detail`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { decouplingPct?: number | null; laps?: unknown[] } | null) => {
        if (!active || !d) return;
        setDetailA({
          decouplingPct: d.decouplingPct ?? null,
          lapsCount: Array.isArray(d.laps) ? d.laps.length : 0,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [compareA]);

  useEffect(() => {
    if (compareB === null) {
      setDetailB(null);
      return;
    }
    let active = true;
    fetch(`/api/activities/${compareB}/detail`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { decouplingPct?: number | null; laps?: unknown[] } | null) => {
        if (!active || !d) return;
        setDetailB({
          decouplingPct: d.decouplingPct ?? null,
          lapsCount: Array.isArray(d.laps) ? d.laps.length : 0,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [compareB]);

  const actsByDate = useMemo(() => {
    const map = new Map<string, ActivityListItem[]>();
    for (const a of activities) {
      const d = a.start_time_local.slice(0, 10);
      const list = map.get(d) ?? [];
      list.push(a);
      map.set(d, list);
    }
    return map;
  }, [activities]);

  const loadByDate = useMemo(() => new Map(pmc.map((p) => [p.date, p.load])), [pmc]);

  const shiftMonth = (delta: number) => {
    const [y, m] = monthIso.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonthIso(d.toISOString().slice(0, 7));
  };

  const { cells, monthLabel, monthTss, monthHours } = useMemo(() => {
    const [y, m] = monthIso.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const startWeekday = (first.getUTCDay() + 6) % 7; // Mon=0
    const label = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const grid: Array<string | null> = [];
    for (let i = 0; i < startWeekday; i++) grid.push(null);
    let tssSum = 0;
    let secSum = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${monthIso}-${String(day).padStart(2, '0')}`;
      grid.push(iso);
      tssSum += loadByDate.get(iso) ?? 0;
      const dayActs = actsByDate.get(iso) ?? [];
      secSum += dayActs.reduce((s, a) => s + (a.duration_sec ?? 0), 0);
    }
    return { cells: grid, monthLabel: label, monthTss: tssSum, monthHours: secSum / 3600 };
  }, [monthIso, loadByDate, actsByDate]);

  const loadBg = (tss: number): string => {
    if (tss <= 0) return 'bg-slate-50/70 dark:bg-[#0B111A]/60';
    if (tss < 35) return 'bg-teal-500/12 dark:bg-teal-500/15';
    if (tss < 70) return 'bg-teal-500/25 dark:bg-teal-500/28';
    if (tss < 110) return 'bg-amber-500/25 dark:bg-amber-500/25';
    return 'bg-rose-500/25 dark:bg-rose-500/28';
  };

  const actA = activities.find((a) => a.activity_id === compareA) ?? null;
  const actB = activities.find((a) => a.activity_id === compareB) ?? null;

  const compareRows: Array<{ label: string; a: string; b: string }> =
    actA && actB
      ? [
          { label: 'Date', a: actA.start_time_local.slice(0, 10), b: actB.start_time_local.slice(0, 10) },
          { label: 'Sport', a: actA.sport_type, b: actB.sport_type },
          { label: 'Distance', a: actA.distance_m ? `${(actA.distance_m / 1000).toFixed(2)} km` : '—', b: actB.distance_m ? `${(actB.distance_m / 1000).toFixed(2)} km` : '—' },
          { label: 'Duration', a: formatDuration(actA.duration_sec), b: formatDuration(actB.duration_sec) },
          { label: 'Avg Pace / Speed', a: formatPace(actA.distance_m, actA.duration_sec, actA.sport_type), b: formatPace(actB.distance_m, actB.duration_sec, actB.sport_type) },
          { label: 'Avg / Max HR', a: `${actA.avg_hr_bpm ?? '—'} / ${actA.max_hr_bpm ?? '—'} bpm`, b: `${actB.avg_hr_bpm ?? '—'} / ${actB.max_hr_bpm ?? '—'} bpm` },
          { label: 'Elevation Gain', a: actA.elevation_gain_m != null ? `${Math.round(actA.elevation_gain_m)} m` : '—', b: actB.elevation_gain_m != null ? `${Math.round(actB.elevation_gain_m)} m` : '—' },
          { label: 'Aerobic / Anaer. TE', a: `${actA.aerobic_te?.toFixed(1) ?? '—'} / ${actA.anaerobic_te?.toFixed(1) ?? '—'}`, b: `${actB.aerobic_te?.toFixed(1) ?? '—'} / ${actB.anaerobic_te?.toFixed(1) ?? '—'}` },
          { label: 'Pa:Hr Decoupling', a: detailA?.decouplingPct != null ? `${detailA.decouplingPct.toFixed(1)}% (${detailA.lapsCount} laps)` : '—', b: detailB?.decouplingPct != null ? `${detailB.decouplingPct.toFixed(1)}% (${detailB.lapsCount} laps)` : '—' },
        ]
      : [];

  return (
    <div className="space-y-5">
      {/* Monthly Training Load Calendar */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Training Load Calendar
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              {monthLabel} · {Math.round(monthTss)} TSS · {monthHours.toFixed(1)} hrs total
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="text-center font-medium py-1">
              {d}
            </div>
          ))}
          {cells.map((iso, idx) => {
            if (!iso) return <div key={`empty-${idx}`} className="h-16 sm:h-20" />;
            const tss = loadByDate.get(iso) ?? 0;
            const dayActs = actsByDate.get(iso) ?? [];
            const entry = journalByDate.get(iso);
            const dayNum = Number(iso.slice(8, 10));
            return (
              <div
                key={iso}
                onClick={() => onSelectDate?.(iso)}
                className={`h-16 sm:h-20 rounded-md border border-slate-200/80 dark:border-slate-800/80 p-1.5 flex flex-col justify-between overflow-hidden ${loadBg(tss)} ${
                  onSelectDate ? 'cursor-pointer hover:border-teal-500/60 transition-colors' : ''
                }`}
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className="font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                    {dayNum}
                  </span>
                  {tss > 0 && (
                    <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300 tabular-nums">
                      {Math.round(tss)}
                    </span>
                  )}
                </div>
                <div className="space-y-0.5 overflow-hidden">
                  {dayActs.slice(0, 2).map((a) => (
                    <button
                      key={a.activity_id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectActivity(a.activity_id);
                      }}
                      className="block w-full text-left truncate text-[10px] font-medium text-teal-800 dark:text-teal-300 hover:underline cursor-pointer"
                    >
                      {a.name ?? a.sport_type}
                    </button>
                  ))}
                  {entry && entry.tags.length > 0 && (
                    <div className="text-[9px] text-amber-700 dark:text-amber-400 truncate">
                      {entry.tags.slice(0, 2).map(formatJournalTagLabel).join(' · ')}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-xs bg-teal-500/15 border border-slate-200 dark:border-slate-700" />Light (&lt;35 TSS)</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-xs bg-teal-500/30 border border-slate-200 dark:border-slate-700" />Moderate (35–69)</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-xs bg-amber-500/28 border border-slate-200 dark:border-slate-700" />Hard (70–109)</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-xs bg-rose-500/28 border border-slate-200 dark:border-slate-700" />Peak (110+)</span>
        </div>
      </section>

      {/* Side-by-Side Activity Comparison */}
      {activities.length >= 2 && (
        <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Side-by-Side Activity Comparison
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Compare pace, heart rate, training effect, and lap aerobic decoupling between any two workouts.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full md:w-auto">
              <select
                aria-label="Select first activity to compare"
                value={compareA ?? ''}
                onChange={(e) => setCompareA(Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100 max-w-[260px]"
              >
                {activities.map((a) => (
                  <option key={a.activity_id} value={a.activity_id}>
                    {a.start_time_local.slice(0, 10)} · {a.name ?? a.sport_type}
                  </option>
                ))}
              </select>
              <select
                aria-label="Select second activity to compare"
                value={compareB ?? ''}
                onChange={(e) => setCompareB(Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100 max-w-[260px]"
              >
                {activities.map((a) => (
                  <option key={a.activity_id} value={a.activity_id}>
                    {a.start_time_local.slice(0, 10)} · {a.name ?? a.sport_type}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Metric</th>
                  <th className="py-2.5 px-4 font-medium text-right text-teal-700 dark:text-teal-400">
                    {actA?.name ?? 'Activity A'}
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right text-sky-700 dark:text-sky-400">
                    {actB?.name ?? 'Activity B'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {compareRows.map((row) => (
                  <tr key={row.label}>
                    <td className="py-2 px-4 text-slate-600 dark:text-slate-400">{row.label}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {row.a}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {row.b}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
