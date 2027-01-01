import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { HrvPoint } from './HrvBaselineChart';
import type { SleepPoint } from './SleepArchitectureChart';
import type { TrainingReadinessPoint } from './TrainingReadinessWidget';
import type { RestingHrPoint } from '../utils/thresholdAlerts';
import type { JournalEntry } from '../utils/journalMeta';
import { JOURNAL_TAGS } from '../utils/journalMeta';
import { useChartTheme } from './useChartTheme';

interface JournalTagImpactReportProps {
  hrv: HrvPoint[];
  sleep: SleepPoint[];
  rhr: RestingHrPoint[];
  trainingReadiness: TrainingReadinessPoint[];
  journal: JournalEntry[];
  rangeStartDate: string;
  rangeEndDate: string;
}

type ImpactMetricKey = 'hrv' | 'sleepHrs' | 'sleepScore' | 'rhr' | 'readiness';

const METRIC_META: Record<
  ImpactMetricKey,
  { label: string; unit: string; higherIsBetter: boolean; digits: number }
> = {
  hrv: { label: 'HRV (RMSSD)', unit: 'ms', higherIsBetter: true, digits: 1 },
  sleepHrs: { label: 'Sleep Duration', unit: 'h', higherIsBetter: true, digits: 2 },
  sleepScore: { label: 'Sleep Score', unit: 'pts', higherIsBetter: true, digits: 1 },
  rhr: { label: 'Resting HR', unit: 'bpm', higherIsBetter: false, digits: 1 },
  readiness: { label: 'Readiness', unit: 'pts', higherIsBetter: true, digits: 1 },
};

function nextDayIso(iso: string): string {
  const parts = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1));
  return dt.toISOString().slice(0, 10);
}

function mean(vals: number[]): number | null {
  if (vals.length === 0) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

export function JournalTagImpactReport({
  hrv,
  sleep,
  rhr,
  trainingReadiness,
  journal,
  rangeStartDate,
  rangeEndDate,
}: JournalTagImpactReportProps) {
  const { isDark, animate } = useChartTheme();
  const [scope, setScope] = useState<'all' | 'range'>('all');
  const [lag, setLag] = useState<0 | 1>(1);
  const [metric, setMetric] = useState<ImpactMetricKey>('hrv');

  const report = useMemo(() => {
    const hrvByDate = new Map(hrv.map((h) => [h.date, h.nightlyMs]));
    const sleepByDate = new Map(sleep.map((s) => [s.date, s]));
    const rhrByDate = new Map(rhr.map((r) => [r.date, r.restingHrBpm]));
    const readyByDate = new Map(trainingReadiness.map((t) => [t.date, t.score]));

    const allDates = Array.from(
      new Set([
        ...hrv.map((h) => h.date),
        ...sleep.map((s) => s.date),
        ...rhr.map((r) => r.date),
        ...trainingReadiness.map((t) => t.date),
      ])
    )
      .filter((d) => scope === 'all' || (d >= rangeStartDate && d <= rangeEndDate))
      .sort();

    const journalByDate = new Map(journal.map((j) => [j.calendar_date, j]));

    const readMetricAt = (date: string, key: ImpactMetricKey): number | null => {
      if (key === 'hrv') {
        const v = hrvByDate.get(date);
        return v !== null && v !== undefined && Number.isFinite(v) ? v : null;
      }
      if (key === 'sleepHrs') {
        const v = sleepByDate.get(date)?.durationHrs;
        return v !== null && v !== undefined && Number.isFinite(v) ? v : null;
      }
      if (key === 'sleepScore') {
        const v = sleepByDate.get(date)?.sleepScore;
        return v !== null && v !== undefined && Number.isFinite(v) ? v : null;
      }
      if (key === 'rhr') {
        const v = rhrByDate.get(date);
        return v !== null && v !== undefined && Number.isFinite(v) ? v : null;
      }
      const v = readyByDate.get(date);
      return v !== null && v !== undefined && Number.isFinite(v) ? v : null;
    };

    const baselineSamples: Record<ImpactMetricKey, number[]> = {
      hrv: [],
      sleepHrs: [],
      sleepScore: [],
      rhr: [],
      readiness: [],
    };
    const tagSamples = new Map<string, Record<ImpactMetricKey, number[]>>();
    for (const tag of JOURNAL_TAGS) {
      tagSamples.set(tag.id, {
        hrv: [],
        sleepHrs: [],
        sleepScore: [],
        rhr: [],
        readiness: [],
      });
    }

    const keys: ImpactMetricKey[] = ['hrv', 'sleepHrs', 'sleepScore', 'rhr', 'readiness'];
    const tagCounts = new Map<string, number>();

    for (const d of allDates) {
      const targetDate = lag === 1 ? nextDayIso(d) : d;
      const entry = journalByDate.get(d);
      const tags = entry?.tags ?? [];
      if (tags.length === 0) {
        for (const k of keys) {
          const v = readMetricAt(targetDate, k);
          if (v !== null) baselineSamples[k].push(v);
        }
      } else {
        for (const t of tags) {
          const bucket = tagSamples.get(t);
          if (!bucket) continue;
          tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
          for (const k of keys) {
            const v = readMetricAt(targetDate, k);
            if (v !== null) bucket[k].push(v);
          }
        }
      }
    }

    const baselines: Record<ImpactMetricKey, number | null> = {
      hrv: mean(baselineSamples.hrv),
      sleepHrs: mean(baselineSamples.sleepHrs),
      sleepScore: mean(baselineSamples.sleepScore),
      rhr: mean(baselineSamples.rhr),
      readiness: mean(baselineSamples.readiness),
    };

    const rows = JOURNAL_TAGS.map((tag) => {
      const bucket = tagSamples.get(tag.id)!;
      const n = tagCounts.get(tag.id) ?? 0;
      const deltaOf = (k: ImpactMetricKey): number | null => {
        const m = mean(bucket[k]);
        const b = baselines[k];
        if (m === null || b === null) return null;
        return Number((m - b).toFixed(METRIC_META[k].digits));
      };
      return {
        id: tag.id,
        label: tag.label,
        n,
        deltas: {
          hrv: deltaOf('hrv'),
          sleepHrs: deltaOf('sleepHrs'),
          sleepScore: deltaOf('sleepScore'),
          rhr: deltaOf('rhr'),
          readiness: deltaOf('readiness'),
        },
        selectedDelta: deltaOf(metric) ?? 0,
        hasSelected: deltaOf(metric) !== null,
        selectedCount: bucket[metric].length,
      };
    }).filter((r) => r.n > 0);

    rows.sort((a, b) => Math.abs(b.selectedDelta) - Math.abs(a.selectedDelta));

    return {
      rows,
      baselines,
      baselineCount: baselineSamples[metric].length,
      totalDates: allDates.length,
    };
  }, [hrv, sleep, rhr, trainingReadiness, journal, scope, rangeStartDate, rangeEndDate, lag, metric]);

  const meta = METRIC_META[metric];
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const posColor = isDark ? '#34D399' : '#059669';
  const negColor = isDark ? '#FB7185' : '#E11D48';

  const formatDelta = (val: number | null, key: ImpactMetricKey): string => {
    if (val === null) return '—';
    const d = METRIC_META[key].digits;
    return `${val > 0 ? '+' : ''}${val.toFixed(d)}`;
  };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Journal Tag Impact Report
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Compares mean telemetry on tagged days versus untagged baseline days. Observational deltas only — treat tags with <span className="font-mono">n &lt; 3</span> as anecdotal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            <button
              type="button"
              onClick={() => setLag(1)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                lag === 1
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Next-Day (+1d)
            </button>
            <button
              type="button"
              onClick={() => setLag(0)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                lag === 0
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Same-Day (0d)
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                scope === 'all'
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              All History
            </button>
            <button
              type="button"
              onClick={() => setScope('range')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                scope === 'range'
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Selected Range
            </button>
          </div>
        </div>
      </div>

      {/* Metric Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(METRIC_META) as ImpactMetricKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setMetric(key)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                metric === key
                  ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {METRIC_META[key].label}
            </button>
          ))}
        </div>
        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          Untagged baseline: {report.baselines[metric] !== null ? `${report.baselines[metric]!.toFixed(meta.digits)} ${meta.unit}` : '—'} (n={report.baselineCount})
        </div>
      </div>

      {report.rows.length === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          No tagged journal entries fall in this scope yet. Click any day on a chart or log tags below to quantify how alcohol, travel, illness, or caffeine correlate with your recovery.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Diverging Bar Chart */}
          <div className="xl:col-span-5 h-[250px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={report.rows.filter((r) => r.hasSelected)}
                layout="vertical"
                margin={{ top: 6, right: 18, left: 10, bottom: 4 }}
              >
                <CartesianGrid stroke={gridColor} strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}`}
                  tick={{ fontSize: 11, fill: axisColor }}
                  tickLine={false}
                  axisLine={{ stroke: gridColor }}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  tick={{ fontSize: 11, fill: axisColor }}
                  tickLine={false}
                  axisLine={false}
                  width={92}
                />
                <ReferenceLine x={0} stroke={axisColor} strokeOpacity={0.7} />
                <Tooltip
                  formatter={(val: unknown, _name, item) => {
                    const row = item?.payload as { selectedCount?: number } | undefined;
                    return [`${Number(val) > 0 ? '+' : ''}${Number(val).toFixed(meta.digits)} ${meta.unit} (n=${row?.selectedCount ?? 0})`, meta.label];
                  }}
                  contentStyle={{
                    fontSize: '11px',
                    backgroundColor: isDark ? '#0E1621' : '#FFFFFF',
                    borderColor: isDark ? '#334155' : '#E2E8F0',
                    borderRadius: '6px',
                  }}
                />
                <Bar dataKey="selectedDelta" radius={[3, 3, 3, 3]} maxBarSize={22} isAnimationActive={animate}>
                  {report.rows
                    .filter((r) => r.hasSelected)
                    .map((r) => {
                      const favorable = meta.higherIsBetter
                        ? r.selectedDelta >= 0
                        : r.selectedDelta <= 0;
                      return (
                        <Cell
                          key={r.id}
                          fill={favorable ? posColor : negColor}
                          fillOpacity={r.selectedCount < 3 ? 0.5 : 0.85}
                        />
                      );
                    })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Full Multi-Metric Delta Table */}
          <div className="xl:col-span-7 overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1520] text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-3 font-medium">Tag</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">n</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">HRV (ms)</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">Sleep (h)</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">Score</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">RHR (bpm)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Ready</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                {report.rows.map((r) => {
                  const tone = (val: number | null, k: ImpactMetricKey) => {
                    if (val === null || val === 0) return 'text-slate-400 dark:text-slate-500';
                    const good = METRIC_META[k].higherIsBetter ? val > 0 : val < 0;
                    return good
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400';
                  };
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="py-2 px-3 font-sans font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {r.label}
                        {r.n < 3 && (
                          <span className="ml-1.5 text-[10px] font-normal text-amber-700 dark:text-amber-400">
                            low n
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-500 dark:text-slate-400">{r.n}</td>
                      <td className={`py-2 px-2.5 text-right ${tone(r.deltas.hrv, 'hrv')}`}>
                        {formatDelta(r.deltas.hrv, 'hrv')}
                      </td>
                      <td className={`py-2 px-2.5 text-right ${tone(r.deltas.sleepHrs, 'sleepHrs')}`}>
                        {formatDelta(r.deltas.sleepHrs, 'sleepHrs')}
                      </td>
                      <td className={`py-2 px-2.5 text-right ${tone(r.deltas.sleepScore, 'sleepScore')}`}>
                        {formatDelta(r.deltas.sleepScore, 'sleepScore')}
                      </td>
                      <td className={`py-2 px-2.5 text-right ${tone(r.deltas.rhr, 'rhr')}`}>
                        {formatDelta(r.deltas.rhr, 'rhr')}
                      </td>
                      <td className={`py-2 px-3 text-right ${tone(r.deltas.readiness, 'readiness')}`}>
                        {formatDelta(r.deltas.readiness, 'readiness')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
