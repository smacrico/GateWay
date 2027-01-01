import { useMemo } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { PmcPoint } from './PerformanceManagementChart';
import { formatShortDate, useChartTheme } from './useChartTheme';
import type { JournalEntry } from '../utils/journalMeta';
import { formatJournalTagLabel, getJournalMarkerColor } from '../utils/journalMeta';

interface AcwrChartProps {
  data: PmcPoint[];
  journalByDate?: Map<string, JournalEntry>;
  onSelectDate?: (date: string) => void;
}

interface AcwrRow {
  date: string;
  acwr: number | null;
  ctl: number;
  atl: number;
  load: number;
  zone: 'detraining' | 'sweet_spot' | 'caution' | 'danger' | 'warmup';
  zoneLabel: string;
  journalEntry?: JournalEntry;
}

function classifyAcwr(value: number | null): { zone: AcwrRow['zone']; label: string; className: string } {
  if (value === null) {
    return {
      zone: 'warmup',
      label: 'Warm-up',
      className: 'text-slate-500 dark:text-slate-400',
    };
  }
  if (value < 0.8) {
    return {
      zone: 'detraining',
      label: 'Underload (<0.8)',
      className: 'text-sky-700 dark:text-sky-400',
    };
  }
  if (value <= 1.3) {
    return {
      zone: 'sweet_spot',
      label: 'Sweet Spot (0.8–1.3)',
      className: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (value <= 1.5) {
    return {
      zone: 'caution',
      label: 'Caution (1.3–1.5)',
      className: 'text-amber-700 dark:text-amber-400',
    };
  }
  return {
    zone: 'danger',
    label: 'Spike Risk (>1.5)',
    className: 'text-rose-700 dark:text-rose-400',
  };
}

export function AcwrChart({ data, journalByDate, onSelectDate }: AcwrChartProps) {
  const { isDark, animate } = useChartTheme();

  const rows = useMemo<AcwrRow[]>(() => {
    return data.map((pt) => {
      // Guard against division explosion during initial CTL warm-up
      const acwr = pt.ctl >= 5 ? Number((pt.atl / pt.ctl).toFixed(2)) : null;
      const cls = classifyAcwr(acwr);
      return {
        date: pt.date,
        acwr,
        ctl: pt.ctl,
        atl: pt.atl,
        load: pt.load,
        zone: cls.zone,
        zoneLabel: cls.label,
        journalEntry: journalByDate?.get(pt.date),
      };
    });
  }, [data, journalByDate]);

  const stats = useMemo(() => {
    const valid = rows.filter((r) => r.acwr !== null) as Array<AcwrRow & { acwr: number }>;
    const latest = valid.length > 0 ? valid[valid.length - 1] : null;
    const peak =
      valid.length > 0
        ? valid.reduce((best, cur) => (cur.acwr > best.acwr ? cur : best), valid[0])
        : null;
    const sweetSpotCount = valid.filter((r) => r.zone === 'sweet_spot').length;
    const spikeCount = valid.filter((r) => r.zone === 'danger').length;
    const sweetSpotPct = valid.length > 0 ? Math.round((sweetSpotCount / valid.length) * 100) : null;
    const maxVal = valid.length > 0 ? Math.max(...valid.map((v) => v.acwr)) : 1.6;
    const yMax = Math.max(1.8, Math.min(2.6, Math.ceil((maxVal + 0.15) * 10) / 10));
    return {
      latest,
      latestCls: classifyAcwr(latest?.acwr ?? null),
      peak,
      sweetSpotPct,
      spikeCount,
      validCount: valid.length,
      yMax,
    };
  }, [rows]);

  const colors = isDark
    ? {
        grid: '#1E293B',
        axis: '#94A3B8',
        line: '#E2E8F0',
        sweetSpot: '#10B981',
        caution: '#F59E0B',
        danger: '#F43F5E',
        detrain: '#38BDF8',
        loadBar: '#334155',
      }
    : {
        grid: '#E2E8F0',
        axis: '#64748B',
        line: '#0F172A',
        sweetSpot: '#059669',
        caution: '#D97706',
        danger: '#E11D48',
        detrain: '#0284C7',
        loadBar: '#CBD5E1',
      };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            ACWR Injury-Risk Corridor
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Acute:Chronic Workload Ratio (<span className="font-mono">ATL / CTL</span>) guarding against sudden load spikes. Click any day on the chart to log or edit a journal note.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-sky-500/25 border border-sky-500/60" />
            &lt;0.8 Underload
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-emerald-500/25 border border-emerald-500/60" />
            0.8–1.3 Sweet Spot
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-amber-500/25 border border-amber-500/60" />
            1.3–1.5 Caution
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-rose-500/25 border border-rose-500/60" />
            &gt;1.5 Danger
          </span>
        </div>
      </div>

      {stats.validCount === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          ACWR requires a chronic load base (<span className="font-mono">CTL ≥ 5</span>). Sync more activity days or widen the date range to populate the corridor.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/40 dark:bg-[#0B111A]/40">
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Current ACWR</div>
              <div className={`mt-1 text-xl font-semibold font-mono tabular-nums ${stats.latestCls.className}`}>
                {stats.latest ? stats.latest.acwr.toFixed(2) : '—'}
              </div>
              <div className={`mt-0.5 text-[11px] font-medium ${stats.latestCls.className}`}>
                {stats.latestCls.label}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Time in Sweet Spot</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {stats.sweetSpotPct !== null ? `${stats.sweetSpotPct}%` : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                of {stats.validCount} calibrated days
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Peak Ratio in Range</div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {stats.peak ? stats.peak.acwr.toFixed(2) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {stats.peak ? stats.peak.date : '—'}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Spike Days (&gt;1.5)</div>
              <div
                className={`mt-1 text-xl font-semibold font-mono tabular-nums ${
                  stats.spikeCount > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {stats.spikeCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {stats.spikeCount > 0 ? 'Elevated overload exposure' : 'No acute spike flags'}
              </div>
            </div>
          </div>

          <div className="h-[270px] w-full min-w-0 cursor-pointer">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={rows}
                margin={{ top: 10, right: 12, left: -10, bottom: 0 }}
                onClick={(state) => {
                  const lbl = state && typeof state.activeLabel === 'string' ? state.activeLabel : null;
                  if (lbl && onSelectDate) onSelectDate(lbl);
                }}
              >
                <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                <ReferenceArea yAxisId="acwr" y1={0} y2={0.8} fill={colors.detrain} fillOpacity={isDark ? 0.08 : 0.06} stroke="none" />
                <ReferenceArea yAxisId="acwr" y1={0.8} y2={1.3} fill={colors.sweetSpot} fillOpacity={isDark ? 0.1 : 0.07} stroke="none" />
                <ReferenceArea yAxisId="acwr" y1={1.3} y2={1.5} fill={colors.caution} fillOpacity={isDark ? 0.1 : 0.07} stroke="none" />
                <ReferenceArea yAxisId="acwr" y1={1.5} y2={stats.yMax} fill={colors.danger} fillOpacity={isDark ? 0.11 : 0.07} stroke="none" />
                <ReferenceLine yAxisId="acwr" y={1.0} stroke={colors.sweetSpot} strokeDasharray="3 3" strokeOpacity={0.55} />
                <ReferenceLine yAxisId="acwr" y={1.3} stroke={colors.caution} strokeDasharray="4 4" strokeOpacity={0.65} />
                <ReferenceLine yAxisId="acwr" y={1.5} stroke={colors.danger} strokeDasharray="4 4" strokeOpacity={0.75} />

                <XAxis
                  dataKey="date"
                  tickFormatter={formatShortDate}
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={{ stroke: colors.grid }}
                  minTickGap={24}
                />
                <YAxis
                  yAxisId="acwr"
                  domain={[0, stats.yMax]}
                  tickFormatter={(v: number) => v.toFixed(1)}
                  tick={{ fontSize: 11, fill: colors.axis }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                <YAxis
                  yAxisId="load"
                  orientation="right"
                  hide
                  domain={[0, (max: number) => Math.max(80, max * 2.2)]}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const p = payload[0]?.payload as AcwrRow | undefined;
                    if (!p) return null;
                    const cls = classifyAcwr(p.acwr);
                    return (
                      <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0E1621]/95 px-3 py-2.5 shadow-sm text-xs space-y-1.5 min-w-[205px]">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1">
                          <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                            {p.date}
                          </span>
                          <span className={`text-[11px] font-medium ${cls.className}`}>
                            {cls.label}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums text-[11px]">
                          <span className="text-slate-500 dark:text-slate-400">ACWR</span>
                          <span className="text-right font-semibold text-slate-900 dark:text-slate-100">
                            {p.acwr !== null ? p.acwr.toFixed(2) : '—'}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">ATL (7d)</span>
                          <span className="text-right text-amber-700 dark:text-amber-400">{p.atl.toFixed(1)}</span>
                          <span className="text-slate-500 dark:text-slate-400">CTL (42d)</span>
                          <span className="text-right text-teal-700 dark:text-teal-400">{p.ctl.toFixed(1)}</span>
                          <span className="text-slate-500 dark:text-slate-400">Daily TSS</span>
                          <span className="text-right text-slate-700 dark:text-slate-300">{p.load.toFixed(1)}</span>
                        </div>
                        {p.journalEntry && p.journalEntry.tags.length > 0 && (
                          <div className="pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                            {p.journalEntry.tags.map(formatJournalTagLabel).join(' · ')}
                          </div>
                        )}
                        {onSelectDate && (
                          <div className="text-[10px] text-teal-700 dark:text-teal-400">
                            Click to log or edit journal note
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                {journalByDate &&
                  rows
                    .filter((r) => r.journalEntry && r.journalEntry.tags.length > 0)
                    .map((r) => (
                      <ReferenceLine
                        key={`acwr-j-${r.date}`}
                        yAxisId="acwr"
                        x={r.date}
                        stroke={getJournalMarkerColor(r.journalEntry!.tags, isDark)}
                        strokeDasharray="2 3"
                        strokeOpacity={0.55}
                      />
                    ))}
                <Bar
                  yAxisId="load"
                  dataKey="load"
                  fill={colors.loadBar}
                  fillOpacity={0.45}
                  maxBarSize={10}
                  radius={[2, 2, 0, 0]}
                  isAnimationActive={animate}
                />
                <Line
                  yAxisId="acwr"
                  type="monotone"
                  dataKey="acwr"
                  stroke={colors.line}
                  strokeWidth={2}
                  dot={false}
                  connectNulls
                  activeDot={{
                    r: 4.5,
                    strokeWidth: 2,
                    stroke: isDark ? '#111A26' : '#FFFFFF',
                    fill: colors.line,
                  }}
                  isAnimationActive={animate}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </section>
  );
}
