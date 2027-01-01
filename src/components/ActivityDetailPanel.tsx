import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatPaceMinPerKm, useChartTheme } from './useChartTheme';

interface LapRow {
  lap_index: number;
  source_layer: string;
  distance_m: number | null;
  duration_sec: number | null;
  avg_speed_mps: number | null;
  avg_hr_bpm: number | null;
  max_hr_bpm: number | null;
  avg_cadence_spm: number | null;
  avg_power_w: number | null;
  elevation_gain_m: number | null;
  intensity_type: string | null;
}

interface ActivityDetailPayload {
  activity: {
    activity_id: number;
    name: string | null;
    sport_type: string;
    start_time_local: string;
    distance_m: number | null;
    duration_sec: number | null;
    avg_hr_bpm: number | null;
    max_hr_bpm: number | null;
    avg_power_w: number | null;
    avg_cadence_spm: number | null;
    elevation_gain_m: number | null;
    source_origin: string | null;
  };
  laps: LapRow[];
  decouplingPct: number | null;
}

interface ActivityDetailPanelProps {
  activityId: number;
  onClose: () => void;
}

interface LapTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: LapRow & { speedKmh: number; ef: number | null } }>;
}

function LapTooltip({ active, payload }: LapTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const lap = payload[0]?.payload;
  if (!lap) return null;
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3 py-2 shadow-md text-xs space-y-1 font-mono tabular-nums">
      <div className="font-semibold text-slate-900 dark:text-slate-100">
        Lap {lap.lap_index} {lap.intensity_type ? `· ${lap.intensity_type}` : ''}
      </div>
      <div className="text-slate-600 dark:text-slate-300">Pace: {formatPaceMinPerKm(lap.avg_speed_mps)}</div>
      <div className="text-amber-700 dark:text-amber-400">HR: {lap.avg_hr_bpm ?? '—'} bpm</div>
      <div className="text-teal-700 dark:text-teal-400">
        EF: {lap.ef !== null ? lap.ef.toFixed(4) : '—'}
      </div>
      {lap.avg_power_w !== null && <div className="text-slate-500 dark:text-slate-400">Power: {Math.round(lap.avg_power_w)} W</div>}
    </div>
  );
}

export function ActivityDetailPanel({ activityId, onClose }: ActivityDetailPanelProps) {
  const { isDark, animate } = useChartTheme();
  const [detail, setDetail] = useState<ActivityDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/activities/${activityId}/detail`)
      .then(async (r) => {
        const json = (await r.json()) as ActivityDetailPayload & { error?: string };
        if (!r.ok) throw new Error(json.error ?? 'Failed to load activity detail.');
        if (active) setDetail(json);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load activity detail.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activityId]);

  const chartData = (detail?.laps ?? []).map((l) => ({
    ...l,
    speedKmh: l.avg_speed_mps ? Number((l.avg_speed_mps * 3.6).toFixed(2)) : 0,
    ef:
      l.avg_speed_mps && l.avg_hr_bpm && l.avg_hr_bpm > 0
        ? Number((l.avg_speed_mps / l.avg_hr_bpm).toFixed(5))
        : null,
  }));

  const dec = detail?.decouplingPct ?? null;
  const decLabel =
    dec === null
      ? { text: 'Insufficient lap data', tone: 'text-slate-500 dark:text-slate-400' }
      : Math.abs(dec) < 5
      ? { text: 'Strong aerobic stability (<5%)', tone: 'text-emerald-700 dark:text-emerald-400' }
      : dec < 8
      ? { text: 'Moderate cardiac drift (5–8%)', tone: 'text-amber-700 dark:text-amber-400' }
      : { text: 'Elevated drift (≥8%)', tone: 'text-rose-700 dark:text-rose-400' };

  const colors = isDark
    ? { grid: '#1E293B', axis: '#94A3B8', speed: '#2DD4BF', hr: '#FBBF24' }
    : { grid: '#E2E8F0', axis: '#64748B', speed: '#0F766E', hr: '#D97706' };

  return (
    <div className="border border-teal-200 dark:border-teal-900/70 bg-white dark:bg-[#111A26] rounded-lg p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="text-[11px] font-mono text-teal-700 dark:text-teal-400">
            Activity #{activityId} {detail?.activity.source_origin ? `· ${detail.activity.source_origin}` : ''}
          </div>
          <h4 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {detail?.activity.name ?? (loading ? 'Loading activity…' : `Activity ${activityId}`)}
          </h4>
          {detail && (
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {detail.activity.start_time_local} · {detail.activity.sport_type} ·{' '}
              {detail.activity.distance_m ? `${(detail.activity.distance_m / 1000).toFixed(2)} km` : 'No distance'} ·{' '}
              {detail.activity.duration_sec ? `${Math.round(detail.activity.duration_sec / 60)} min` : '—'}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close activity detail"
          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {error && (
        <div className="text-xs text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      {!loading && detail && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Pa:Hr Decoupling</div>
              <div className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${decLabel.tone}`}>
                {dec !== null ? `${dec > 0 ? '+' : ''}${dec.toFixed(1)}%` : '—'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{decLabel.text}</div>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Avg / Max HR</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {detail.activity.avg_hr_bpm ?? '—'} / {detail.activity.max_hr_bpm ?? '—'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">bpm</div>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Avg Power</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {detail.activity.avg_power_w ? `${Math.round(detail.activity.avg_power_w)} W` : '—'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                Cadence {detail.activity.avg_cadence_spm ? Math.round(detail.activity.avg_cadence_spm) : '—'}
              </div>
            </div>
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-3 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Elevation Gain</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {detail.activity.elevation_gain_m ? `${Math.round(detail.activity.elevation_gain_m)} m` : '—'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{detail.laps.length} persisted laps</div>
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-md p-4 text-center">
              No lap splits available for this activity (manual entry or older than the 20 most recent synced workouts).
            </div>
          ) : (
            <>
              <div className="h-[200px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="lap_index"
                      tickFormatter={(v) => `L${v}`}
                      tick={{ fontSize: 11, fill: colors.axis }}
                      tickLine={false}
                      axisLine={{ stroke: colors.grid }}
                    />
                    <YAxis
                      yAxisId="speed"
                      tick={{ fontSize: 11, fill: colors.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={36}
                    />
                    <YAxis
                      yAxisId="hr"
                      orientation="right"
                      domain={['dataMin - 6', 'dataMax + 6']}
                      tick={{ fontSize: 11, fill: colors.axis }}
                      tickLine={false}
                      axisLine={false}
                      width={36}
                    />
                    <Tooltip content={<LapTooltip />} isAnimationActive={animate} animationDuration={140} />
                    <Bar
                      yAxisId="speed"
                      dataKey="speedKmh"
                      fill={colors.speed}
                      fillOpacity={isDark ? 0.45 : 0.35}
                      radius={[2, 2, 0, 0]}
                      maxBarSize={22}
                      isAnimationActive={animate}
                      animationDuration={500}
                    />
                    <Line
                      yAxisId="hr"
                      type="monotone"
                      dataKey="avg_hr_bpm"
                      stroke={colors.hr}
                      strokeWidth={2}
                      dot={{ r: 3, fill: colors.hr, strokeWidth: 0 }}
                      isAnimationActive={animate}
                      animationBegin={100}
                      animationDuration={650}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-sans">
                      <th className="py-2 px-3 font-medium">Lap</th>
                      <th className="py-2 px-3 font-medium">Phase</th>
                      <th className="py-2 px-3 font-medium text-right">Dist</th>
                      <th className="py-2 px-3 font-medium text-right">Pace</th>
                      <th className="py-2 px-3 font-medium text-right">Avg HR</th>
                      <th className="py-2 px-3 font-medium text-right">Power</th>
                      <th className="py-2 px-3 font-medium text-right">EF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {chartData.map((lap) => (
                      <tr key={lap.lap_index}>
                        <td className="py-1.5 px-3 text-slate-900 dark:text-slate-100">{lap.lap_index}</td>
                        <td className="py-1.5 px-3 font-sans text-[11px] text-slate-500 dark:text-slate-400">
                          {lap.intensity_type ?? '—'}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-600 dark:text-slate-300">
                          {lap.distance_m ? `${(lap.distance_m / 1000).toFixed(2)} km` : '—'}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-700 dark:text-slate-200">
                          {formatPaceMinPerKm(lap.avg_speed_mps)}
                        </td>
                        <td className="py-1.5 px-3 text-right text-amber-700 dark:text-amber-400">
                          {lap.avg_hr_bpm ?? '—'}
                        </td>
                        <td className="py-1.5 px-3 text-right text-slate-600 dark:text-slate-300">
                          {lap.avg_power_w ? `${Math.round(lap.avg_power_w)} W` : '—'}
                        </td>
                        <td className="py-1.5 px-3 text-right text-teal-700 dark:text-teal-400">
                          {lap.ef !== null ? lap.ef.toFixed(4) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
