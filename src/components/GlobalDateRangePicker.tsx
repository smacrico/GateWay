import { useEffect, useRef, useState } from 'react';
import { CalendarRange, ChevronDown, RotateCcw } from 'lucide-react';
import {
  addDaysIso,
  countDaysInclusive,
  formatDateRangeLabel,
  isValidIsoDate,
} from '../utils/dateRange';
import type { DateRangePreset, ResolvedDateRange } from '../utils/dateRange';

interface GlobalDateRangePickerProps {
  activeRange: ResolvedDateRange;
  minAvailableDate: string | null;
  maxAvailableDate: string | null;
  onSelectPreset: (preset: Exclude<DateRangePreset, 'custom'>) => void;
  onApplyCustom: (startDate: string, endDate: string) => void;
}

const PRESETS: Array<Exclude<DateRangePreset, 'custom'>> = ['14d', '28d', '90d', '180d'];

export function GlobalDateRangePicker({
  activeRange,
  minAvailableDate,
  maxAvailableDate,
  onSelectPreset,
  onApplyCustom,
}: GlobalDateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(activeRange.startDate);
  const [draftEnd, setDraftEnd] = useState(activeRange.endDate);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setDraftStart(activeRange.startDate);
      setDraftEnd(activeRange.endDate);
      setError(null);
    }
  }, [open, activeRange.startDate, activeRange.endDate]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const anchorEnd = maxAvailableDate && isValidIsoDate(maxAvailableDate)
    ? maxAvailableDate
    : activeRange.endDate;

  const applyShortcut = (start: string, end: string) => {
    const clampedStart =
      minAvailableDate && isValidIsoDate(minAvailableDate) && start < minAvailableDate
        ? minAvailableDate
        : start;
    const clampedEnd = end < clampedStart ? clampedStart : end;
    setDraftStart(clampedStart);
    setDraftEnd(clampedEnd);
    setError(null);
    onApplyCustom(clampedStart, clampedEnd);
    setOpen(false);
  };

  const handleThisMonth = () => {
    const start = `${anchorEnd.slice(0, 7)}-01`;
    applyShortcut(start, anchorEnd);
  };

  const handleLastMonth = () => {
    const [yStr, mStr] = anchorEnd.slice(0, 7).split('-');
    const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, 1));
    dt.setUTCDate(dt.getUTCDate() - 1);
    const end = dt.toISOString().slice(0, 10);
    const start = `${end.slice(0, 7)}-01`;
    applyShortcut(start, end);
  };

  const handleApply = () => {
    if (!isValidIsoDate(draftStart) || !isValidIsoDate(draftEnd)) {
      setError('Please choose valid start and end dates.');
      return;
    }
    if (draftStart > draftEnd) {
      setError('Start date must be on or before end date.');
      return;
    }
    setError(null);
    onApplyCustom(draftStart, draftEnd);
    setOpen(false);
  };

  const draftValid = isValidIsoDate(draftStart) && isValidIsoDate(draftEnd) && draftStart <= draftEnd;
  const draftDays = draftValid ? countDaysInclusive(draftStart, draftEnd) : null;

  return (
    <div ref={containerRef} className="relative flex flex-wrap items-center gap-2 shrink-0">
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
        {PRESETS.map((preset) => {
          const active = activeRange.preset === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => {
                onSelectPreset(preset);
                setOpen(false);
              }}
              className={`px-2.5 py-1 text-xs font-mono tabular-nums font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {preset}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="Choose custom date range"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
          activeRange.preset === 'custom' || open
            ? 'border-teal-500/70 dark:border-teal-400/70 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A26] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
        }`}
      >
        <CalendarRange className="w-3.5 h-3.5 shrink-0" />
        <span className="font-mono tabular-nums text-[11px]">
          {formatDateRangeLabel(activeRange.startDate, activeRange.endDate)}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Custom date range picker"
          className="absolute right-0 top-full mt-2 z-40 w-[300px] sm:w-[328px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A26] shadow-lg p-4 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Custom Date Interval
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {draftDays !== null ? `${draftDays}d` : '—'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">Start Date</span>
              <input
                type="date"
                value={draftStart}
                min={minAvailableDate ?? undefined}
                max={draftEnd || maxAvailableDate || undefined}
                onChange={(e) => {
                  setDraftStart(e.target.value);
                  setError(null);
                }}
                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">End Date</span>
              <input
                type="date"
                value={draftEnd}
                min={draftStart || minAvailableDate || undefined}
                max={maxAvailableDate ?? undefined}
                onChange={(e) => {
                  setDraftEnd(e.target.value);
                  setError(null);
                }}
                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Quick Shortcuts</div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => applyShortcut(addDaysIso(anchorEnd, -6), anchorEnd)}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Last 7d
              </button>
              <button
                type="button"
                onClick={handleThisMonth}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                This Month
              </button>
              <button
                type="button"
                onClick={handleLastMonth}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Last Month
              </button>
              <button
                type="button"
                onClick={() => applyShortcut(addDaysIso(anchorEnd, -29), anchorEnd)}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Last 30d
              </button>
              <button
                type="button"
                onClick={() => applyShortcut(addDaysIso(anchorEnd, -59), anchorEnd)}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Last 60d
              </button>
              <button
                type="button"
                onClick={() => {
                  if (minAvailableDate && maxAvailableDate) {
                    applyShortcut(minAvailableDate, maxAvailableDate);
                  } else {
                    applyShortcut(addDaysIso(anchorEnd, -179), anchorEnd);
                  }
                }}
                className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                All Synced
              </button>
            </div>
          </div>

          {error && (
            <p className="text-[11px] text-rose-700 dark:text-rose-400">{error}</p>
          )}

          {minAvailableDate && maxAvailableDate && (
            <p className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
              Synced: {minAvailableDate} → {maxAvailableDate}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                onSelectPreset('28d');
                setOpen(false);
              }}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset 28d
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                disabled={!draftValid}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 cursor-pointer disabled:opacity-50"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
