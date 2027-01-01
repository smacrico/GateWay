import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { formatShortDate, useChartTheme } from './useChartTheme';
import type { JournalEntry } from '../utils/journalMeta';
import { formatJournalTagLabel, getJournalMarkerColor } from '../utils/journalMeta';

export interface HrvPoint {
  date: string;
  nightlyMs: number | null;
  high5mMs: number | null;
  avg7dMs: number | null;
  baselineLowMs: number | null;
  baselineBalLowMs: number | null;
  baselineBalHiMs: number | null;
  mean28Ms?: number | null;
  sd28Ms?: number | null;
  n28?: number | null;
  zScore: number | null;
  garminStatus: string | null;
  confidence: string;
  sourceOrigin: string;
}

type BandSource = 'garmin' | 'rolling_sd';
type ViewMode = 'split' | 'overlay';
type WindowOption = 14 | 28 | 90 | 180;

interface AdaptationMeta {
  key: 'strain' | 'below' | 'balanced' | 'elevated' | 'rebound' | 'warmup';
  label: string;
  shortLabel: string;
  guidance: string;
  toneClass: string;
}

function classifyAdaptation(zScore: number | null, confidence?: string): AdaptationMeta {
  if (zScore === null) {
    return {
      key: 'warmup',
      label: confidence === 'warm_up' ? 'Warm-up Baseline' : 'Pending Baseline',
      shortLabel: 'Warm-up',
      guidance: 'Collecting at least 14 valid nights to calibrate your 28-day baseline mean and standard deviation.',
      toneClass: 'text-slate-500 dark:text-slate-400',
    };
  }
  if (zScore <= -1.0) {
    return {
      key: 'strain',
      label: 'Sympathetic Strain',
      shortLabel: 'Strained',
      guidance: '7-day HRV sits more than 1 SD below your 28-day mean — favor easy aerobic work and sleep recovery.',
      toneClass: 'text-rose-700 dark:text-rose-400',
    };
  }
  if (zScore < -0.5) {
    return {
      key: 'below',
      label: 'Below Baseline',
      shortLabel: 'Below Band',
      guidance: 'Mild autonomic suppression relative to your norm — watch fatigue cues before adding intensity.',
      toneClass: 'text-amber-700 dark:text-amber-400',
    };
  }
  if (zScore <= 0.5) {
    return {
      key: 'balanced',
      label: 'Balanced Adaptation',
      shortLabel: 'Balanced',
      guidance: 'Autonomic tone is centered within your normal rolling range — consistent training capacity.',
      toneClass: 'text-teal-700 dark:text-teal-400',
    };
  }
  if (zScore < 1.0) {
    return {
      key: 'elevated',
      label: 'Positive Adaptation',
      shortLabel: 'Elevated',
      guidance: 'Above-baseline parasympathetic tone suggests productive recovery and readiness for key sessions.',
      toneClass: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  return {
    key: 'rebound',
    label: 'Parasympathetic Peak',
    shortLabel: 'Peak Rebound',
    guidance: 'More than 1 SD above your 28-day norm — strong recovery reserve (occasionally seen post-taper or deep rest).',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  };
}

function formatSigned(val: number | null, digits = 2, suffix = ''): string {
  if (val === null || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}${suffix}`;
}

interface ChartRow extends HrvPoint {
  activeBand: [number, number] | null;
  activeMid: number | null;
  sdLowMs: number | null;
  sdHiMs: number | null;
}

interface HrvTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ChartRow }>;
  bandSource: BandSource;
  showZContext?: boolean;
}

function HrvTooltip({ active, payload, bandSource, showZContext = true }: HrvTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  const meta = classifyAdaptation(p.zScore, p.confidence);

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3.5 py-2.5 shadow-md text-xs space-y-1.5 backdrop-blur-xs min-w-[230px]">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
          {formatShortDate(p.date)}
        </span>
        <span className={`text-[11px] font-medium ${meta.toneClass}`}>
          {meta.shortLabel}
        </span>
      </div>

      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">Nightly RMSSD</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {p.nightlyMs !== null ? `${p.nightlyMs} ms` : '—'}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">7d Rolling Mean</span>
          <span className="text-teal-700 dark:text-teal-400 font-semibold">
            {p.avg7dMs !== null ? `${p.avg7dMs.toFixed(1)} ms` : '—'}
          </span>
        </div>
        {p.high5mMs !== null && (
          <div className="flex justify-between gap-3">
            <span className="font-sans text-slate-500 dark:text-slate-400">5m Peak</span>
            <span className="text-slate-600 dark:text-slate-300">{p.high5mMs} ms</span>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">
            {bandSource === 'rolling_sd' ? '28d ±1 SD Band' : 'Balanced Band'}
          </span>
          <span className="text-slate-600 dark:text-slate-300">
            {p.activeBand
              ? `${p.activeBand[0].toFixed(0)}–${p.activeBand[1].toFixed(0)} ms`
              : '—'}
          </span>
        </div>
        {p.mean28Ms !== null && p.mean28Ms !== undefined && (
          <div className="flex justify-between gap-3">
            <span className="font-sans text-slate-500 dark:text-slate-400">28d Mean ± SD</span>
            <span className="text-slate-500 dark:text-slate-400">
              {p.mean28Ms.toFixed(1)} ± {p.sd28Ms?.toFixed(1) ?? '—'}
            </span>
          </div>
        )}
        {showZContext && (
          <div className="flex justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="font-sans text-slate-500 dark:text-slate-400">HRV z-Score</span>
            <span className={`font-semibold ${meta.toneClass}`}>
              {p.zScore !== null ? formatSigned(p.zScore, 2) : 'warm_up'}
            </span>
          </div>
        )}
      </div>

      {p.garminStatus && (
        <div className="pt-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
          <span>Status: {p.garminStatus}</span>
          <span>{p.confidence}</span>
        </div>
      )}
    </div>
  );
}

interface ZTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ChartRow }>;
}

function ZScoreTooltip({ active, payload }: ZTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  const meta = classifyAdaptation(p.zScore, p.confidence);

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0F1724]/95 px-3.5 py-2.5 shadow-md text-xs space-y-1.5 backdrop-blur-xs min-w-[235px]">
      <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
          {formatShortDate(p.date)}
        </span>
        <span className={`text-[11px] font-medium ${meta.toneClass}`}>
          {meta.label}
        </span>
      </div>
      <div className="space-y-1 font-mono tabular-nums">
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">HRV z-Score</span>
          <span className={`font-semibold ${meta.toneClass}`}>
            {p.zScore !== null ? formatSigned(p.zScore, 2, ' SD') : 'warm_up'}
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="font-sans text-slate-500 dark:text-slate-400">7d Mean vs. 28d</span>
          <span className="text-slate-700 dark:text-slate-300">
            {p.avg7dMs !== null ? `${p.avg7dMs.toFixed(1)}` : '—'} /{' '}
            {p.mean28Ms !== null && p.mean28Ms !== undefined ? `${p.mean28Ms.toFixed(1)} ms` : '—'}
          </span>
        </div>
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5">
        {meta.guidance}
      </p>
    </div>
  );
}

export function HrvBaselineChart({
  data,
  globalWindowDays,
  journalByDate,
  onSelectDate,
}: {
  data: HrvPoint[];
  globalWindowDays?: WindowOption;
  journalByDate?: Map<string, JournalEntry>;
  onSelectDate?: (date: string) => void;
}) {
  const { isDark, animate } = useChartTheme();
  const [windowDays, setWindowDays] = useState<WindowOption>(globalWindowDays ?? 90);
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [bandSource, setBandSource] = useState<BandSource>('garmin');
  const [showNightly, setShowNightly] = useState(true);
  const [showPeak5m, setShowPeak5m] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    if (globalWindowDays !== undefined) setWindowDays(globalWindowDays);
  }, [globalWindowDays]);

  const hasRollingSd = useMemo(
    () => data.some((d) => d.mean28Ms !== null && d.mean28Ms !== undefined && d.sd28Ms !== null && d.sd28Ms !== undefined),
    [data]
  );

  const effectiveBandSource: BandSource =
    bandSource === 'rolling_sd' && !hasRollingSd ? 'garmin' : bandSource;

  const enriched = useMemo<ChartRow[]>(() => {
    return data.slice(-windowDays).map((d) => {
      const sdLow =
        d.mean28Ms !== null && d.mean28Ms !== undefined && d.sd28Ms !== null && d.sd28Ms !== undefined
          ? Number((d.mean28Ms - d.sd28Ms).toFixed(1))
          : null;
      const sdHi =
        d.mean28Ms !== null && d.mean28Ms !== undefined && d.sd28Ms !== null && d.sd28Ms !== undefined
          ? Number((d.mean28Ms + d.sd28Ms).toFixed(1))
          : null;

      let activeBand: [number, number] | null = null;
      let activeMid: number | null = null;

      if (effectiveBandSource === 'rolling_sd' && sdLow !== null && sdHi !== null) {
        activeBand = [sdLow, sdHi];
        activeMid = d.mean28Ms ?? null;
      } else if (d.baselineBalLowMs !== null && d.baselineBalHiMs !== null) {
        activeBand = [d.baselineBalLowMs, d.baselineBalHiMs];
        activeMid = Number(((d.baselineBalLowMs + d.baselineBalHiMs) / 2).toFixed(1));
      } else if (sdLow !== null && sdHi !== null) {
        activeBand = [sdLow, sdHi];
        activeMid = d.mean28Ms ?? null;
      }

      return {
        ...d,
        activeBand,
        activeMid,
        sdLowMs: sdLow,
        sdHiMs: sdHi,
      };
    });
  }, [data, windowDays, effectiveBandSource]);

  const latest = useMemo(() => {
    for (let i = enriched.length - 1; i >= 0; i -= 1) {
      if (enriched[i].nightlyMs !== null || enriched[i].avg7dMs !== null) {
        return enriched[i];
      }
    }
    return enriched.length > 0 ? enriched[enriched.length - 1] : null;
  }, [enriched]);

  const prior7dAvg = useMemo(() => {
    if (data.length < 8) return null;
    const candidate = data[data.length - 8];
    return candidate?.avg7dMs ?? null;
  }, [data]);

  const avg7dDelta =
    latest?.avg7dMs !== null && latest?.avg7dMs !== undefined && prior7dAvg !== null
      ? latest.avg7dMs - prior7dAvg
      : null;

  const nightlyVsBase =
    latest?.nightlyMs !== null && latest?.nightlyMs !== undefined && latest?.activeMid !== null && latest?.activeMid !== undefined
      ? latest.nightlyMs - latest.activeMid
      : null;

  const windowStats = useMemo(() => {
    let suppressed = 0;
    let balanced = 0;
    let elevated = 0;
    let zSum = 0;
    let zCount = 0;
    let inBandCount = 0;
    let bandEligible = 0;

    for (const d of enriched) {
      if (d.zScore !== null) {
        zSum += d.zScore;
        zCount += 1;
        if (d.zScore < -0.5) suppressed += 1;
        else if (d.zScore > 0.5) elevated += 1;
        else balanced += 1;
      }
      if (d.nightlyMs !== null && d.activeBand) {
        bandEligible += 1;
        if (d.nightlyMs >= d.activeBand[0] && d.nightlyMs <= d.activeBand[1]) {
          inBandCount += 1;
        }
      }
    }

    const totalZ = suppressed + balanced + elevated;
    return {
      suppressed,
      balanced,
      elevated,
      totalZ,
      suppressedPct: totalZ > 0 ? (suppressed / totalZ) * 100 : 0,
      balancedPct: totalZ > 0 ? (balanced / totalZ) * 100 : 0,
      elevatedPct: totalZ > 0 ? (elevated / totalZ) * 100 : 0,
      meanZ: zCount > 0 ? zSum / zCount : null,
      inBandPct: bandEligible > 0 ? (inBandCount / bandEligible) * 100 : null,
      bandEligible,
    };
  }, [enriched]);

  const rmssdDomain = useMemo<[number, number]>(() => {
    const vals: number[] = [];
    for (const d of enriched) {
      if (showNightly && d.nightlyMs !== null) vals.push(d.nightlyMs);
      if (d.avg7dMs !== null) vals.push(d.avg7dMs);
      if (showPeak5m && d.high5mMs !== null) vals.push(d.high5mMs);
      if (d.activeBand) {
        vals.push(d.activeBand[0], d.activeBand[1]);
      }
    }
    if (vals.length === 0) return [30, 90];
    const min = Math.floor(Math.min(...vals) - 4);
    const max = Math.ceil(Math.max(...vals) + 4);
    return [Math.max(0, min), max];
  }, [enriched, showNightly, showPeak5m]);

  const zDomain = useMemo<[number, number]>(() => {
    const zVals = enriched
      .map((d) => d.zScore)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (zVals.length === 0) return [-2.2, 2.2];
    const absMax = Math.max(1.8, Math.ceil(Math.max(...zVals.map((v) => Math.abs(v))) * 2) / 2 + 0.25);
    const clamped = Math.min(3.5, absMax);
    return [-clamped, clamped];
  }, [enriched]);

  const selectedIndex = useMemo(() => {
    if (!selectedDate) return -1;
    return enriched.findIndex((d) => d.date === selectedDate);
  }, [enriched, selectedDate]);

  const selectedPoint = selectedIndex >= 0 ? enriched[selectedIndex] : null;
  const selectedMeta = selectedPoint ? classifyAdaptation(selectedPoint.zScore, selectedPoint.confidence) : null;
  const latestMeta = latest ? classifyAdaptation(latest.zScore, latest.confidence) : null;

  const colors = isDark
    ? {
        grid: '#1E293B',
        axis: '#94A3B8',
        band: '#14B8A6',
        mid: '#5EEAD4',
        nightly: '#64748B',
        peak: '#94A3B8',
        avg: '#2DD4BF',
        zLine: '#A78BFA',
        zero: '#475569',
        zStrain: '#FB7185',
        zBelow: '#FBBF24',
        zBalanced: '#64748B',
        zElevated: '#2DD4BF',
        zPeak: '#34D399',
        zoneBal: '#14B8A6',
        zoneWarn: '#F43F5E',
        zonePeak: '#10B981',
      }
    : {
        grid: '#E2E8F0',
        axis: '#64748B',
        band: '#0D9488',
        mid: '#0F766E',
        nightly: '#94A3B8',
        peak: '#64748B',
        avg: '#0F766E',
        zLine: '#7C3AED',
        zero: '#94A3B8',
        zStrain: '#E11D48',
        zBelow: '#D97706',
        zBalanced: '#94A3B8',
        zElevated: '#0D9488',
        zPeak: '#059669',
        zoneBal: '#0D9488',
        zoneWarn: '#E11D48',
        zonePeak: '#059669',
      };

  const getZBarColor = (z: number | null): string => {
    if (z === null) return colors.zBalanced;
    if (z <= -1.0) return colors.zStrain;
    if (z < -0.5) return colors.zBelow;
    if (z <= 0.5) return colors.zBalanced;
    if (z < 1.0) return colors.zElevated;
    return colors.zPeak;
  };

  const handleChartClick = (state: { activeLabel?: string | number } | null | undefined) => {
    const label = state?.activeLabel;
    if (typeof label === 'string' && label.length > 0) {
      setSelectedDate((prev) => (prev === label ? null : label));
    }
  };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            HRV Baseline Band &amp; z-Score Adaptation
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Nightly RMSSD against your personal corridor paired with standardized 7-day z-score deviations to monitor autonomic nervous system adaptation (<span className="font-mono">hrv-z-v1.0</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* View Mode */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {([
              { id: 'split', label: 'Split View' },
              { id: 'overlay', label: 'Overlay' },
            ] as const).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  viewMode === m.id
                    ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Corridor Source */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            <button
              type="button"
              onClick={() => setBandSource('garmin')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                effectiveBandSource === 'garmin'
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Balanced Band
            </button>
            <button
              type="button"
              onClick={() => setBandSource('rolling_sd')}
              disabled={!hasRollingSd}
              title={hasRollingSd ? 'Show derived 28-day mean ± 1 SD corridor' : 'Needs at least 14 nights for rolling 28d SD'}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                effectiveBandSource === 'rolling_sd'
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              28d ±1 SD
            </button>
          </div>

          {/* Series Toggles */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowNightly((v) => !v)}
              aria-pressed={showNightly}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                showNightly
                  ? 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              Nightly
            </button>
            <button
              type="button"
              onClick={() => setShowPeak5m((v) => !v)}
              aria-pressed={showPeak5m}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                showPeak5m
                  ? 'border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              5m Peak
            </button>
          </div>

          {/* Window Range */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {([14, 28, 90, 180] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowDays(w)}
                className={`px-2 py-1 text-xs font-medium rounded-md tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  windowDays === w
                    ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {w}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-[280px] flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-800 rounded-md text-xs text-slate-500 dark:text-slate-400">
          No HRV nights synced yet. Load a mock history or run a live Garmin sync to populate your baseline corridor and z-score trend.
        </div>
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Latest Nightly RMSSD</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {latest?.nightlyMs !== null && latest?.nightlyMs !== undefined ? `${latest.nightlyMs} ms` : '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {nightlyVsBase !== null
                  ? `${formatSigned(nightlyVsBase, 1, ' ms')} vs. corridor mid`
                  : latest?.garminStatus ?? 'Awaiting baseline'}
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">7-Day Rolling Mean</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {latest?.avg7dMs !== null && latest?.avg7dMs !== undefined ? `${latest.avg7dMs.toFixed(1)} ms` : '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {avg7dDelta !== null
                  ? `${formatSigned(avg7dDelta, 1, ' ms')} vs. 7d prior`
                  : 'Need 8+ nights for trend'}
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">HRV z-Score</div>
              <div className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${latestMeta?.toneClass ?? 'text-slate-900 dark:text-slate-100'}`}>
                {latest?.zScore !== null && latest?.zScore !== undefined
                  ? formatSigned(latest.zScore, 2, ' SD')
                  : 'Warm-up'}
              </div>
              <div className={`text-[10px] font-medium truncate ${latestMeta?.toneClass ?? 'text-slate-500 dark:text-slate-400'}`}>
                {latestMeta?.label ?? '—'}
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-md px-3.5 py-2.5 bg-slate-50/50 dark:bg-[#0B111A]/40">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{windowDays}d Band Stability</div>
              <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {windowStats.inBandPct !== null ? `${windowStats.inBandPct.toFixed(0)}%` : '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {windowStats.meanZ !== null
                  ? `Mean z ${formatSigned(windowStats.meanZ, 2)} · ${latest?.confidence ?? 'warm_up'}`
                  : `${windowStats.bandEligible} nights tracked`}
              </div>
            </div>
          </div>

          {/* Charts */}
          {viewMode === 'split' ? (
            <div className="space-y-4">
              {/* Top chart: RMSSD + Baseline Corridor */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Overnight RMSSD (ms) &amp; {effectiveBandSource === 'rolling_sd' ? '28d ±1 SD Corridor' : 'Balanced Corridor'}
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-2 rounded-[2px] bg-teal-500/25 border border-teal-500/40" />
                      Corridor
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-0.5 rounded-full bg-teal-600 dark:bg-teal-400" />
                      7d Mean
                    </span>
                    {showNightly && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-500" />
                        Nightly
                      </span>
                    )}
                    {showPeak5m && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0 border-t border-dashed border-slate-500" />
                        5m Peak
                      </span>
                    )}
                  </div>
                </div>

                <div className="h-[225px] w-full min-w-0 cursor-pointer">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      key={`hrv-top-${windowDays}-${effectiveBandSource}-${data.length}`}
                      syncId="hrv-ans"
                      data={enriched}
                      margin={{ top: 8, right: 12, left: -10, bottom: 0 }}
                      onClick={handleChartClick}
                    >
                      <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatShortDate}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={{ stroke: colors.grid }}
                        minTickGap={28}
                      />
                      <YAxis
                        domain={rmssdDomain}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={false}
                        width={40}
                      />
                      <Tooltip
                        content={<HrvTooltip bandSource={effectiveBandSource} showZContext />}
                        cursor={{ stroke: colors.zero, strokeDasharray: '4 4', strokeOpacity: 0.7 }}
                        isAnimationActive={animate}
                        animationDuration={140}
                      />
                      {journalByDate &&
                        enriched
                          .filter((d) => {
                            const entry = journalByDate.get(d.date);
                            return entry && entry.tags.length > 0;
                          })
                          .map((d) => {
                            const entry = journalByDate.get(d.date)!;
                            const color = getJournalMarkerColor(entry.tags, isDark);
                            return (
                              <ReferenceLine
                                key={`jm-top-${d.date}`}
                                x={d.date}
                                stroke={color}
                                strokeDasharray="3 3"
                                strokeOpacity={0.55}
                              />
                            );
                          })}
                      {selectedDate && (
                        <ReferenceLine
                          x={selectedDate}
                          stroke={colors.zLine}
                          strokeWidth={1.5}
                          strokeOpacity={0.7}
                        />
                      )}
                      <Area
                        type="monotone"
                        dataKey="activeBand"
                        stroke={colors.band}
                        strokeOpacity={isDark ? 0.25 : 0.2}
                        strokeWidth={1}
                        fill={colors.band}
                        fillOpacity={isDark ? 0.14 : 0.11}
                        isAnimationActive={animate}
                        animationDuration={600}
                      />
                      <Line
                        type="monotone"
                        dataKey="activeMid"
                        stroke={colors.mid}
                        strokeWidth={1}
                        strokeDasharray="3 4"
                        strokeOpacity={0.5}
                        dot={false}
                        activeDot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                      {showPeak5m && (
                        <Line
                          type="monotone"
                          dataKey="high5mMs"
                          stroke={colors.peak}
                          strokeWidth={1.25}
                          strokeDasharray="2 3"
                          dot={false}
                          activeDot={{
                            r: 3.5,
                            strokeWidth: 1.5,
                            stroke: isDark ? '#111A26' : '#FFFFFF',
                            fill: colors.peak,
                          }}
                          connectNulls
                          isAnimationActive={animate}
                          animationDuration={650}
                        />
                      )}
                      {showNightly && (
                        <Line
                          type="monotone"
                          dataKey="nightlyMs"
                          stroke={colors.nightly}
                          strokeWidth={1.15}
                          dot={
                            windowDays <= 28
                              ? { r: 2.25, fill: colors.nightly, strokeWidth: 0 }
                              : false
                          }
                          activeDot={{
                            r: 4,
                            strokeWidth: 2,
                            stroke: isDark ? '#111A26' : '#FFFFFF',
                            fill: colors.nightly,
                          }}
                          connectNulls={false}
                          isAnimationActive={animate}
                          animationBegin={80}
                          animationDuration={650}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="avg7dMs"
                        stroke={colors.avg}
                        strokeWidth={2.25}
                        dot={false}
                        activeDot={{
                          r: 4.5,
                          strokeWidth: 2,
                          stroke: isDark ? '#111A26' : '#FFFFFF',
                          fill: colors.avg,
                        }}
                        connectNulls
                        isAnimationActive={animate}
                        animationBegin={160}
                        animationDuration={750}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Bottom chart: Synchronized z-Score Adaptation Trend */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Standardized HRV z-Score Trend (7-day mean vs. 28-day baseline SD)
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-rose-600/80 dark:bg-rose-400/80" />
                      Strain (≤ -1.0)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-amber-600/80 dark:bg-amber-400/80" />
                      Below (-0.5)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-slate-400/80" />
                      Balanced
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-teal-600/80 dark:bg-teal-400/80" />
                      Elevated (+0.5)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-[2px] bg-emerald-600/80 dark:bg-emerald-400/80" />
                      Peak (≥ +1.0)
                    </span>
                  </div>
                </div>

                <div className="h-[155px] w-full min-w-0 cursor-pointer">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      key={`hrv-z-${windowDays}-${data.length}`}
                      syncId="hrv-ans"
                      data={enriched}
                      margin={{ top: 6, right: 12, left: -10, bottom: 0 }}
                      onClick={handleChartClick}
                    >
                      <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                      <ReferenceArea
                        y1={-0.5}
                        y2={0.5}
                        fill={colors.zoneBal}
                        fillOpacity={isDark ? 0.08 : 0.06}
                        stroke="none"
                      />
                      <ReferenceArea
                        y1={zDomain[0]}
                        y2={-1.0}
                        fill={colors.zoneWarn}
                        fillOpacity={isDark ? 0.07 : 0.045}
                        stroke="none"
                      />
                      <ReferenceArea
                        y1={1.0}
                        y2={zDomain[1]}
                        fill={colors.zonePeak}
                        fillOpacity={isDark ? 0.07 : 0.045}
                        stroke="none"
                      />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatShortDate}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={{ stroke: colors.grid }}
                        minTickGap={28}
                      />
                      <YAxis
                        domain={zDomain}
                        ticks={[-2, -1, 0, 1, 2].filter((t) => t >= zDomain[0] && t <= zDomain[1])}
                        tickFormatter={(v: number) => (v > 0 ? `+${v}` : `${v}`)}
                        tick={{ fontSize: 11, fill: colors.axis }}
                        tickLine={false}
                        axisLine={false}
                        width={40}
                      />
                      <Tooltip
                        content={<ZScoreTooltip />}
                        cursor={{ fill: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(15,23,42,0.04)' }}
                        isAnimationActive={animate}
                        animationDuration={140}
                      />
                      <ReferenceLine y={0} stroke={colors.zero} strokeWidth={1} strokeOpacity={0.85} />
                      <ReferenceLine y={1} stroke={colors.zonePeak} strokeDasharray="3 4" strokeOpacity={0.45} />
                      <ReferenceLine y={-1} stroke={colors.zoneWarn} strokeDasharray="3 4" strokeOpacity={0.45} />
                      {journalByDate &&
                        enriched
                          .filter((d) => {
                            const entry = journalByDate.get(d.date);
                            return entry && entry.tags.length > 0;
                          })
                          .map((d) => {
                            const entry = journalByDate.get(d.date)!;
                            const color = getJournalMarkerColor(entry.tags, isDark);
                            return (
                              <ReferenceLine
                                key={`jm-z-${d.date}`}
                                x={d.date}
                                stroke={color}
                                strokeDasharray="3 3"
                                strokeOpacity={0.45}
                              />
                            );
                          })}
                      {selectedDate && (
                        <ReferenceLine
                          x={selectedDate}
                          stroke={colors.zLine}
                          strokeWidth={1.5}
                          strokeOpacity={0.7}
                        />
                      )}
                      <Bar
                        dataKey="zScore"
                        maxBarSize={windowDays <= 28 ? 14 : 6}
                        radius={[2, 2, 0, 0]}
                        isAnimationActive={animate}
                        animationDuration={600}
                      >
                        {enriched.map((entry) => (
                          <Cell
                            key={entry.date}
                            fill={getZBarColor(entry.zScore)}
                            fillOpacity={entry.date === selectedDate ? 0.95 : 0.7}
                          />
                        ))}
                      </Bar>
                      <Line
                        type="monotone"
                        dataKey="zScore"
                        stroke={colors.zLine}
                        strokeWidth={1.5}
                        dot={false}
                        activeDot={{
                          r: 4,
                          strokeWidth: 2,
                          stroke: isDark ? '#111A26' : '#FFFFFF',
                          fill: colors.zLine,
                        }}
                        connectNulls
                        isAnimationActive={animate}
                        animationBegin={180}
                        animationDuration={720}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          ) : (
            /* Overlay Dual-Axis Mode */
            <div className="h-[300px] w-full min-w-0 cursor-pointer">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  key={`hrv-overlay-${windowDays}-${effectiveBandSource}-${data.length}`}
                  data={enriched}
                  margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
                  onClick={handleChartClick}
                >
                  <CartesianGrid stroke={colors.grid} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={formatShortDate}
                    tick={{ fontSize: 11, fill: colors.axis }}
                    tickLine={false}
                    axisLine={{ stroke: colors.grid }}
                    minTickGap={28}
                  />
                  <YAxis
                    yAxisId="ms"
                    domain={rmssdDomain}
                    tick={{ fontSize: 11, fill: colors.axis }}
                    tickLine={false}
                    axisLine={false}
                    width={40}
                  />
                  <YAxis
                    yAxisId="z"
                    orientation="right"
                    domain={zDomain}
                    tickFormatter={(v: number) => (v > 0 ? `+${v}` : `${v}`)}
                    tick={{ fontSize: 11, fill: colors.axis }}
                    tickLine={false}
                    axisLine={false}
                    width={36}
                  />
                  <Tooltip
                    content={<HrvTooltip bandSource={effectiveBandSource} showZContext />}
                    cursor={{ stroke: colors.zero, strokeDasharray: '4 4', strokeOpacity: 0.7 }}
                    isAnimationActive={animate}
                    animationDuration={140}
                  />
                  <ReferenceLine yAxisId="z" y={0} stroke={colors.zero} strokeDasharray="4 4" strokeOpacity={0.6} />
                  {journalByDate &&
                    enriched
                      .filter((d) => {
                        const entry = journalByDate.get(d.date);
                        return entry && entry.tags.length > 0;
                      })
                      .map((d) => {
                        const entry = journalByDate.get(d.date)!;
                        const color = getJournalMarkerColor(entry.tags, isDark);
                        return (
                          <ReferenceLine
                            key={`jm-ov-${d.date}`}
                            yAxisId="ms"
                            x={d.date}
                            stroke={color}
                            strokeDasharray="3 3"
                            strokeOpacity={0.5}
                          />
                        );
                      })}
                  {selectedDate && (
                    <ReferenceLine
                      yAxisId="ms"
                      x={selectedDate}
                      stroke={colors.zLine}
                      strokeWidth={1.5}
                      strokeOpacity={0.7}
                    />
                  )}
                  <Area
                    yAxisId="ms"
                    type="monotone"
                    dataKey="activeBand"
                    stroke={colors.band}
                    strokeOpacity={isDark ? 0.25 : 0.2}
                    strokeWidth={1}
                    fill={colors.band}
                    fillOpacity={isDark ? 0.14 : 0.11}
                    isAnimationActive={animate}
                    animationDuration={600}
                  />
                  {showPeak5m && (
                    <Line
                      yAxisId="ms"
                      type="monotone"
                      dataKey="high5mMs"
                      stroke={colors.peak}
                      strokeWidth={1.2}
                      strokeDasharray="2 3"
                      dot={false}
                      connectNulls
                      isAnimationActive={animate}
                      animationDuration={620}
                    />
                  )}
                  {showNightly && (
                    <Line
                      yAxisId="ms"
                      type="monotone"
                      dataKey="nightlyMs"
                      stroke={colors.nightly}
                      strokeWidth={1.2}
                      dot={windowDays <= 28 ? { r: 2, fill: colors.nightly, strokeWidth: 0 } : false}
                      activeDot={{ r: 4, strokeWidth: 2, stroke: isDark ? '#111A26' : '#FFFFFF', fill: colors.nightly }}
                      connectNulls={false}
                      isAnimationActive={animate}
                      animationBegin={80}
                      animationDuration={650}
                    />
                  )}
                  <Line
                    yAxisId="ms"
                    type="monotone"
                    dataKey="avg7dMs"
                    stroke={colors.avg}
                    strokeWidth={2.25}
                    dot={false}
                    activeDot={{ r: 4.5, strokeWidth: 2, stroke: isDark ? '#111A26' : '#FFFFFF', fill: colors.avg }}
                    connectNulls
                    isAnimationActive={animate}
                    animationBegin={160}
                    animationDuration={750}
                  />
                  <Line
                    yAxisId="z"
                    type="monotone"
                    dataKey="zScore"
                    stroke={colors.zLine}
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 2, stroke: isDark ? '#111A26' : '#FFFFFF', fill: colors.zLine }}
                    connectNulls
                    isAnimationActive={animate}
                    animationBegin={220}
                    animationDuration={800}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Autonomic Adaptation Distribution Strip */}
          {windowStats.totalZ > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {windowDays}-Day Adaptation Distribution ({windowStats.totalZ} scored nights)
                </span>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
                  <span className="text-amber-700 dark:text-amber-400">
                    Suppressed: {windowStats.suppressed} ({windowStats.suppressedPct.toFixed(0)}%)
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">
                    Balanced: {windowStats.balanced} ({windowStats.balancedPct.toFixed(0)}%)
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Elevated: {windowStats.elevated} ({windowStats.elevatedPct.toFixed(0)}%)
                  </span>
                </div>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                {windowStats.suppressedPct > 0 && (
                  <div
                    className="h-full bg-amber-500/85 dark:bg-amber-400/80 transition-all duration-300"
                    style={{ width: `${windowStats.suppressedPct}%` }}
                  />
                )}
                {windowStats.balancedPct > 0 && (
                  <div
                    className="h-full bg-slate-400/75 dark:bg-slate-500/75 transition-all duration-300"
                    style={{ width: `${windowStats.balancedPct}%` }}
                  />
                )}
                {windowStats.elevatedPct > 0 && (
                  <div
                    className="h-full bg-emerald-600/85 dark:bg-emerald-400/80 transition-all duration-300"
                    style={{ width: `${windowStats.elevatedPct}%` }}
                  />
                )}
              </div>
            </div>
          )}

          {/* Pinned Day Inspector Strip */}
          {selectedPoint && selectedMeta ? (
            <div className="border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#0B111A]/60 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {formatShortDate(selectedPoint.date)}
                  </span>
                  <span className="text-xs text-slate-400 font-mono">{selectedPoint.date}</span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span className={`text-xs font-medium ${selectedMeta.toneClass}`}>
                    {selectedMeta.label}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {onSelectDate && (
                    <button
                      type="button"
                      onClick={() => onSelectDate(selectedPoint.date)}
                      className="px-2.5 py-1 mr-1 text-[11px] font-medium rounded-md border border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300 hover:bg-teal-100/70 dark:hover:bg-teal-900/40 cursor-pointer whitespace-nowrap"
                    >
                      {journalByDate?.get(selectedPoint.date) ? 'Edit Journal' : 'Log Journal'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Previous day"
                    disabled={selectedIndex <= 0}
                    onClick={() => selectedIndex > 0 && setSelectedDate(enriched[selectedIndex - 1].date)}
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next day"
                    disabled={selectedIndex >= enriched.length - 1}
                    onClick={() =>
                      selectedIndex < enriched.length - 1 && setSelectedDate(enriched[selectedIndex + 1].date)
                    }
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Close day detail"
                    onClick={() => setSelectedDate(null)}
                    className="p-1.5 ml-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono tabular-nums text-xs">
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Nightly RMSSD</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {selectedPoint.nightlyMs !== null ? `${selectedPoint.nightlyMs} ms` : '—'}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">5m Peak</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {selectedPoint.high5mMs !== null ? `${selectedPoint.high5mMs} ms` : '—'}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">7d Mean</div>
                  <div className="font-semibold text-teal-700 dark:text-teal-400 mt-0.5">
                    {selectedPoint.avg7dMs !== null ? `${selectedPoint.avg7dMs.toFixed(1)} ms` : '—'}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">28d Baseline</div>
                  <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                    {selectedPoint.mean28Ms !== null && selectedPoint.mean28Ms !== undefined
                      ? `${selectedPoint.mean28Ms.toFixed(1)} ± ${selectedPoint.sd28Ms?.toFixed(1) ?? '—'}`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">z-Score</div>
                  <div className={`font-semibold mt-0.5 ${selectedMeta.toneClass}`}>
                    {selectedPoint.zScore !== null ? formatSigned(selectedPoint.zScore, 2, ' SD') : 'warm_up'}
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {selectedMeta.guidance}
                {selectedPoint.garminStatus ? ` · Garmin status: ${selectedPoint.garminStatus}.` : ''}
                {selectedPoint.n28 !== null && selectedPoint.n28 !== undefined
                  ? ` · Baseline sample: ${selectedPoint.n28}/28 nights.`
                  : ''}
                {journalByDate?.get(selectedPoint.date)?.tags.length
                  ? ` · Journal: ${journalByDate
                      .get(selectedPoint.date)!
                      .tags.map(formatJournalTagLabel)
                      .join(', ')}.`
                  : ''}
              </p>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Click any date on either chart to pin nightly RMSSD, 5-minute peak, 28-day baseline statistics, and autonomic adaptation guidance.
            </p>
          )}
        </>
      )}
    </section>
  );
}
