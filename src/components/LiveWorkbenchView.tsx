import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Play,
  RefreshCw,
  HardDriveDownload,
  CheckCircle2,
  XCircle,
  Database,
  Server,
  Square,
  Trash2,
  Download,
  ChevronRight,
} from 'lucide-react';
import { MorningReadinessBrief } from './MorningReadinessBrief';
import { PerformanceManagementChart } from './PerformanceManagementChart';
import type { PmcPoint } from './PerformanceManagementChart';
import { HrvBaselineChart } from './HrvBaselineChart';
import type { HrvPoint } from './HrvBaselineChart';
import { HrvTrendsChart } from './HrvTrendsChart';
import { SleepArchitectureChart } from './SleepArchitectureChart';
import type { SleepPoint } from './SleepArchitectureChart';
import { WeightTrendChart } from './WeightTrendChart';
import type { WeightPoint } from './WeightTrendChart';
import { StrainRecoveryChart } from './StrainRecoveryChart';
import type { StrainRecoveryPoint } from './StrainRecoveryChart';
import { TrainingReadinessWidget } from './TrainingReadinessWidget';
import type { TrainingReadinessPoint } from './TrainingReadinessWidget';
import { ThresholdAlertsPanel } from './ThresholdAlertsPanel';
import type { RestingHrPoint } from '../utils/thresholdAlerts';
import { ActivityDetailPanel } from './ActivityDetailPanel';
import { WeeklySummaryCard } from './WeeklySummaryCard';
import { DailyJournalPanel } from './DailyJournalPanel';
import { AthleteTargetsPanel } from './AthleteTargetsPanel';
import { CorrelationExplorer } from './CorrelationExplorer';
import { TrainingLoadCalendar } from './TrainingLoadCalendar';
import type { ActivityListItem } from './TrainingLoadCalendar';
import { DEFAULT_ATHLETE_TARGETS } from '../utils/journalMeta';
import type { AthleteTargets, JournalEntry } from '../utils/journalMeta';
import { GlobalDateRangePicker } from './GlobalDateRangePicker';
import { HrZoneDistributionChart } from './HrZoneDistributionChart';
import { AcwrChart } from './AcwrChart';
import { RaceTaperPlanner } from './RaceTaperPlanner';
import { JournalTagImpactReport } from './JournalTagImpactReport';
import { QuickJournalModal } from './QuickJournalModal';
import { QuarantineImportPanel } from './QuarantineImportPanel';
import {
  computePresetRange,
  filterByDateRange,
  filterUpToDate,
  loadSavedDateRange,
  resolveDateRange,
  saveDateRange,
} from '../utils/dateRange';
import type { DateRangePreset, DateRangeSelection } from '../utils/dateRange';

interface AuthStatus {
  configured: boolean;
  regionHost: string;
  keyFingerprintPrefix: string | null;
  keyExpiryTierDays: number | null;
  keyExpiresAtUtc: string | null;
  daysUntilExpiry: number | null;
  lastTokenExchangeAt: string | null;
  lastJwtExpUtc: string | null;
  status: 'unconfigured' | 'active' | 'expiring_soon' | 'expired' | 'revoked';
}

interface SyncRunRow {
  run_id: string;
  mode: string;
  started_at_utc: string;
  finished_at_utc: string | null;
  status: string;
  requests_made: number;
  rate_limit_hits: number;
  rows_upserted: number;
  error_summary: string | null;
}

interface WatermarkRow {
  domain: string;
  earliest_date: string | null;
  latest_date: string | null;
  overlap_days: number;
}

interface BackupRow {
  filename: string;
  bytes: number;
  modifiedAtUtc: string;
}

interface StatusPayload {
  auth: AuthStatus;
  sqlite: {
    journalMode: string;
    tableCounts: Record<string, number>;
  };
  syncInProgress: boolean;
  recentRuns: SyncRunRow[];
  watermarks: WatermarkRow[];
  backups: BackupRow[];
}

interface MockRequestLogEntry {
  id: number;
  tsUtc: string;
  method: string;
  path: string;
  status: number;
  note: string;
}

interface MockServerState {
  running: boolean;
  url: string;
  port: number;
  scenario: 'normal' | 'rate_limit_429' | 'auth_401' | 'revoked_key' | 'upstream_503';
  remainingFaults: number;
  tokenExchanges: number;
  totalRequests: number;
  requestLog: MockRequestLogEntry[];
}

interface ReadinessRow {
  calendar_date: string;
  resting_hr_bpm: number | null;
  avg_stress_level: number | null;
  sleep_duration_sec: number | null;
  sleep_score: number | null;
  hrv_nightly_ms: number | null;
  hrv_zscore: number | null;
  pmc_tsb: number | null;
  source_origin: string | null;
}

interface VerificationResult {
  id: string;
  category: string;
  scenario: string;
  passed: boolean;
  durationMs: number;
  evidence: string;
}

interface VerificationReport {
  passedCount: number;
  totalCount: number;
  executedAtUtc: string;
  results: VerificationResult[];
}

type DashboardTab = 'overview' | 'recovery' | 'load' | 'insights' | 'ops';

const DASHBOARD_TABS: Array<{ id: DashboardTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'recovery', label: 'Recovery' },
  { id: 'load', label: 'Load & Activities' },
  { id: 'insights', label: 'Correlations & Journal' },
  { id: 'ops', label: 'Sync & Ops' },
];

const SCENARIO_OPTIONS: Array<{
  id: MockServerState['scenario'];
  label: string;
}> = [
  { id: 'normal', label: 'Normal' },
  { id: 'rate_limit_429', label: '429 Rate Limit' },
  { id: 'auth_401', label: '401 Expired JWT' },
  { id: 'revoked_key', label: 'Revoked Key' },
  { id: 'upstream_503', label: '503 Outage' },
];

const EXPORT_DATASETS: Array<{ id: string; label: string }> = [
  { id: 'readiness', label: 'Readiness' },
  { id: 'training_readiness', label: 'Training Readiness' },
  { id: 'strain_recovery', label: 'Strain vs Recovery' },
  { id: 'pmc', label: 'PMC Load' },
  { id: 'hrv', label: 'HRV' },
  { id: 'sleep', label: 'Sleep' },
  { id: 'weight', label: 'Weight' },
  { id: 'activities', label: 'Activities' },
  { id: 'journal', label: 'Journal' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function LiveWorkbenchView() {
  const [tab, setTab] = useState<DashboardTab>('overview');
  const [dateRangeSelection, setDateRangeSelection] = useState<DateRangeSelection>(() => loadSavedDateRange());
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [mockState, setMockState] = useState<MockServerState | null>(null);
  const [readiness, setReadiness] = useState<ReadinessRow[]>([]);
  const [activities, setActivities] = useState<ActivityListItem[]>([]);
  const [pmc, setPmc] = useState<PmcPoint[]>([]);
  const [hrv, setHrv] = useState<HrvPoint[]>([]);
  const [sleep, setSleep] = useState<SleepPoint[]>([]);
  const [weight, setWeight] = useState<WeightPoint[]>([]);
  const [strainRecovery, setStrainRecovery] = useState<StrainRecoveryPoint[]>([]);
  const [trainingReadiness, setTrainingReadiness] = useState<TrainingReadinessPoint[]>([]);
  const [rhr, setRhr] = useState<RestingHrPoint[]>([]);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [targets, setTargets] = useState<AthleteTargets>(DEFAULT_ATHLETE_TARGETS);
  const [selectedActivityId, setSelectedActivityId] = useState<number | null>(null);
  const [journalModalDate, setJournalModalDate] = useState<string | null>(null);
  const [exportDataset, setExportDataset] = useState<string>('readiness');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const [testReport, setTestReport] = useState<VerificationReport | null>(null);

  const journalByDate = useMemo(
    () => new Map<string, JournalEntry>(journal.map((e) => [e.calendar_date, e])),
    [journal]
  );

  const { minAvailableDate, maxAvailableDate } = useMemo(() => {
    const dates = [
      ...readiness.map((r) => r.calendar_date),
      ...pmc.map((p) => p.date),
      ...hrv.map((h) => h.date),
      ...sleep.map((s) => s.date),
      ...weight.map((w) => w.date),
      ...activities.map((a) => a.start_time_local.slice(0, 10)),
    ].sort();
    if (dates.length === 0) {
      return { minAvailableDate: null, maxAvailableDate: null };
    }
    return {
      minAvailableDate: dates[0],
      maxAvailableDate: dates[dates.length - 1],
    };
  }, [readiness, pmc, hrv, sleep, weight, activities]);

  const activeRange = useMemo(
    () => resolveDateRange(dateRangeSelection, minAvailableDate, maxAvailableDate),
    [dateRangeSelection, minAvailableDate, maxAvailableDate]
  );

  const handleSelectPreset = useCallback(
    (preset: Exclude<DateRangePreset, 'custom'>) => {
      const anchor = maxAvailableDate ?? activeRange.endDate;
      const next = computePresetRange(preset, anchor);
      setDateRangeSelection(next);
      saveDateRange(next);
    },
    [maxAvailableDate, activeRange.endDate]
  );

  const handleApplyCustomRange = useCallback((startDate: string, endDate: string) => {
    const next: DateRangeSelection = { preset: 'custom', startDate, endDate };
    setDateRangeSelection(next);
    saveDateRange(next);
  }, []);

  const filteredReadiness = useMemo(
    () => filterByDateRange(readiness, activeRange.startDate, activeRange.endDate, (r) => r.calendar_date),
    [readiness, activeRange.startDate, activeRange.endDate]
  );
  const filteredActivities = useMemo(
    () => filterByDateRange(activities, activeRange.startDate, activeRange.endDate, (a) => a.start_time_local.slice(0, 10)),
    [activities, activeRange.startDate, activeRange.endDate]
  );
  const filteredPmc = useMemo(
    () => filterByDateRange(pmc, activeRange.startDate, activeRange.endDate, (p) => p.date),
    [pmc, activeRange.startDate, activeRange.endDate]
  );
  const filteredHrv = useMemo(
    () => filterByDateRange(hrv, activeRange.startDate, activeRange.endDate, (h) => h.date),
    [hrv, activeRange.startDate, activeRange.endDate]
  );
  const filteredSleep = useMemo(
    () => filterByDateRange(sleep, activeRange.startDate, activeRange.endDate, (s) => s.date),
    [sleep, activeRange.startDate, activeRange.endDate]
  );
  const filteredWeight = useMemo(
    () => filterByDateRange(weight, activeRange.startDate, activeRange.endDate, (w) => w.date),
    [weight, activeRange.startDate, activeRange.endDate]
  );
  const filteredStrainRecovery = useMemo(
    () => filterByDateRange(strainRecovery, activeRange.startDate, activeRange.endDate, (sr) => sr.date),
    [strainRecovery, activeRange.startDate, activeRange.endDate]
  );
  const filteredTrainingReadiness = useMemo(
    () => filterByDateRange(trainingReadiness, activeRange.startDate, activeRange.endDate, (tr) => tr.date),
    [trainingReadiness, activeRange.startDate, activeRange.endDate]
  );
  const filteredRhr = useMemo(
    () => filterByDateRange(rhr, activeRange.startDate, activeRange.endDate, (r) => r.date),
    [rhr, activeRange.startDate, activeRange.endDate]
  );

  // WeeklySummaryCard compares the latest 7 days against the immediately preceding 7 days
  const weeklyActivities = useMemo(
    () => filterUpToDate(activities, activeRange.endDate, (a) => a.start_time_local.slice(0, 10)),
    [activities, activeRange.endDate]
  );
  const weeklyPmc = useMemo(
    () => filterUpToDate(pmc, activeRange.endDate, (p) => p.date),
    [pmc, activeRange.endDate]
  );
  const weeklyHrv = useMemo(
    () => filterUpToDate(hrv, activeRange.endDate, (h) => h.date),
    [hrv, activeRange.endDate]
  );
  const weeklySleep = useMemo(
    () => filterUpToDate(sleep, activeRange.endDate, (s) => s.date),
    [sleep, activeRange.endDate]
  );
  const weeklyRhr = useMemo(
    () => filterUpToDate(rhr, activeRange.endDate, (r) => r.date),
    [rhr, activeRange.endDate]
  );
  const weeklyTrainingReadiness = useMemo(
    () => filterUpToDate(trainingReadiness, activeRange.endDate, (tr) => tr.date),
    [trainingReadiness, activeRange.endDate]
  );

  const loadAll = useCallback(async () => {
    try {
      const [statusRes, telRes, mockRes] = await Promise.all([
        fetch('/api/status'),
        fetch('/api/telemetry?days=180&pmcDays=180'),
        fetch('/api/mock/status'),
      ]);
      if (!statusRes.ok || !telRes.ok || !mockRes.ok) {
        throw new Error('Backend API unavailable.');
      }
      const st = (await statusRes.json()) as StatusPayload;
      const tel = (await telRes.json()) as {
        readiness: ReadinessRow[];
        activities: ActivityListItem[];
        pmc?: PmcPoint[];
        hrv?: HrvPoint[];
        sleep?: SleepPoint[];
        weight?: WeightPoint[];
        strainRecovery?: StrainRecoveryPoint[];
        trainingReadiness?: TrainingReadinessPoint[];
        rhr?: RestingHrPoint[];
        journal?: JournalEntry[];
        targets?: AthleteTargets;
      };
      const mk = (await mockRes.json()) as MockServerState;
      setStatus(st);
      setReadiness(tel.readiness);
      setActivities(tel.activities);
      setPmc(tel.pmc ?? []);
      setHrv(tel.hrv ?? []);
      setSleep(tel.sleep ?? []);
      setWeight(tel.weight ?? []);
      setStrainRecovery(tel.strainRecovery ?? []);
      setTrainingReadiness(tel.trainingReadiness ?? []);
      setRhr(tel.rhr ?? []);
      setJournal(tel.journal ?? []);
      setTargets(tel.targets ?? DEFAULT_ATHLETE_TARGETS);
      setMockState(mk);
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to reach local server API.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleJournalSaved = useCallback((entry: JournalEntry) => {
    setJournal((prev) => {
      const next = prev.filter((item) => item.calendar_date !== entry.calendar_date);
      next.push(entry);
      next.sort((a, b) => b.calendar_date.localeCompare(a.calendar_date));
      return next;
    });
  }, []);

  const handleJournalDeleted = useCallback((date: string) => {
    setJournal((prev) => prev.filter((item) => item.calendar_date !== date));
  }, []);

  const handleTargetsSaved = useCallback(
    (updated: AthleteTargets) => {
      setTargets(updated);
      void loadAll();
    },
    [loadAll]
  );

  const handleMockToggle = async () => {
    if (!mockState) return;
    const action = mockState.running ? 'mock-stop' : 'mock-start';
    setBusyAction(action);
    setNotice(null);
    try {
      const resp = await fetch(mockState.running ? '/api/mock/stop' : '/api/mock/start', {
        method: 'POST',
      });
      const body = (await resp.json()) as MockServerState & { error?: string };
      if (!resp.ok) {
        setNotice({ tone: 'error', text: body.error ?? 'Failed to toggle mock server.' });
      } else {
        setMockState(body);
        setNotice({
          tone: 'ok',
          text: body.running
            ? `Mock Garmin Personal API started on ${body.url} (loopback only).`
            : 'Mock Garmin Personal API stopped.',
        });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleMockScenario = async (scenario: MockServerState['scenario']) => {
    setBusyAction('mock-scenario');
    setNotice(null);
    try {
      const resp = await fetch('/api/mock/scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario, faultCount: 2 }),
      });
      const body = (await resp.json()) as MockServerState & { error?: string };
      if (!resp.ok) {
        setNotice({ tone: 'error', text: body.error ?? 'Failed to update scenario.' });
      } else {
        setMockState(body);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearMockLogs = async () => {
    const resp = await fetch('/api/mock/scenario', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clearLogs: true }),
    });
    if (resp.ok) {
      setMockState((await resp.json()) as MockServerState);
    }
  };

  const handleClearMockData = async () => {
    setBusyAction('clear-mock');
    setNotice(null);
    try {
      const resp = await fetch('/api/db/clear-mock', { method: 'POST' });
      const body = (await resp.json()) as { deletedRows?: number; error?: string };
      if (!resp.ok) {
        setNotice({ tone: 'error', text: body.error ?? 'Failed to clear mock rows.' });
      } else {
        setSelectedActivityId(null);
        setNotice({
          tone: 'ok',
          text: `Removed ${body.deletedRows ?? 0} simulated garmin_mock rows and recomputed derived metrics (journal notes and athlete targets preserved).`,
        });
      }
      await loadAll();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync = async (mode: 'incremental' | 'backfill', target: 'live' | 'mock', days = 7) => {
    setBusyAction(`${target}-${mode}-${days}`);
    setNotice(null);
    try {
      const resp = await fetch('/api/sync/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, days, target }),
      });
      const body = (await resp.json()) as {
        error?: string;
        hint?: string;
        status?: string;
        rowsUpserted?: number;
        newArchiveFiles?: number;
        rateLimitHits?: number;
        mockState?: MockServerState;
      };
      if (body.mockState) {
        setMockState(body.mockState);
      }
      if (!resp.ok) {
        setNotice({
          tone: resp.status === 409 ? 'warn' : 'error',
          text: body.hint ? `${body.error} ${body.hint}` : body.error ?? 'Sync failed.',
        });
      } else {
        setNotice({
          tone: body.status === 'succeeded' ? 'ok' : 'warn',
          text: `${target === 'mock' ? 'Mock' : 'Live'} ${mode} (${days}d) finished (${body.status}): ${body.rowsUpserted ?? 0} rows upserted, ${body.newArchiveFiles ?? 0} new payloads, ${body.rateLimitHits ?? 0} rate-limit retries.`,
        });
      }
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Sync request failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRecompute = async () => {
    setBusyAction('recompute');
    setNotice(null);
    try {
      const resp = await fetch('/api/sync/recompute', { method: 'POST' });
      const body = (await resp.json()) as { metricsWritten?: number; error?: string };
      if (!resp.ok) {
        setNotice({ tone: 'error', text: body.error ?? 'Recompute failed.' });
      } else {
        setNotice({
          tone: 'ok',
          text: `Derived metrics recomputed deterministically (${body.metricsWritten ?? 0} rows written).`,
        });
      }
      await loadAll();
    } finally {
      setBusyAction(null);
    }
  };

  const handleBackup = async () => {
    setBusyAction('backup');
    setNotice(null);
    try {
      const resp = await fetch('/api/db/backup', { method: 'POST' });
      const body = (await resp.json()) as { filename?: string; bytes?: number; error?: string };
      if (!resp.ok) {
        setNotice({ tone: 'error', text: body.error ?? 'Backup failed.' });
      } else {
        setNotice({
          tone: 'ok',
          text: `Atomic WAL snapshot saved: ${body.filename} (${formatBytes(body.bytes ?? 0)}).`,
        });
      }
      await loadAll();
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunTests = async () => {
    setBusyAction('tests');
    setNotice(null);
    try {
      const resp = await fetch('/api/tests/run', { method: 'POST' });
      const report = (await resp.json()) as VerificationReport & { error?: string };
      if (!resp.ok) {
        setNotice({ tone: 'error', text: report.error ?? 'Test runner failed.' });
      } else {
        setTestReport(report);
        setNotice({
          tone: report.passedCount === report.totalCount ? 'ok' : 'warn',
          text: `Verification suite completed: ${report.passedCount}/${report.totalCount} passed against isolated mock transports and in-memory SQLite.`,
        });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleExport = (format: 'csv' | 'json') => {
    const a = document.createElement('a');
    a.href = `/api/export/${encodeURIComponent(exportDataset)}?format=${format}`;
    a.download = `gateway_${exportDataset}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const tableEntries = status ? Object.entries(status.sqlite.tableCounts) : [];
  const totalRows = tableEntries.reduce((sum, [, c]) => sum + c, 0);
  const hasMockRows =
    readiness.some((r) => r.source_origin === 'garmin_mock') ||
    activities.some((a) => a.source_origin === 'garmin_mock');

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
            Live Personal Analytics · Node 22 SQLite WAL + Express
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Daily Telemetry Dashboard
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Readiness, recovery balance, training load, correlations, daily context journal, and athlete targets synced from canonical SQLite tables.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 bg-white dark:bg-[#111A26]">
            <select
              aria-label="Export telemetry table"
              value={exportDataset}
              onChange={(e) => setExportDataset(e.target.value)}
              className="text-xs bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none pr-1 cursor-pointer"
            >
              {EXPORT_DATASETS.map((d) => (
                <option key={d.id} value={d.id} className="bg-white dark:bg-[#111A26]">
                  {d.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport('json')}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              JSON
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading || busyAction !== null}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {/* Persistent Tab Bar & Global Synced Date Range */}
      <nav
        aria-label="Dashboard sections"
        className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800"
      >
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg w-fit">
          {DASHBOARD_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <GlobalDateRangePicker
          activeRange={activeRange}
          minAvailableDate={minAvailableDate}
          maxAvailableDate={maxAvailableDate}
          onSelectPreset={handleSelectPreset}
          onApplyCustom={handleApplyCustomRange}
        />
      </nav>

      {notice && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs leading-relaxed ${
            notice.tone === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : notice.tone === 'warn'
              ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
              : 'border-rose-300 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <ThresholdAlertsPanel rhr={filteredRhr} sleep={filteredSleep} />

          <MorningReadinessBrief
            readiness={filteredReadiness}
            hrv={filteredHrv}
            sleep={filteredSleep}
            pmc={filteredPmc}
            weight={filteredWeight}
            strainRecovery={filteredStrainRecovery}
            busy={busyAction !== null}
            onQuickBackfill={(days) => void handleSync('backfill', 'mock', days)}
          />

          <WeeklySummaryCard
            activities={weeklyActivities}
            pmc={weeklyPmc}
            hrv={weeklyHrv}
            sleep={weeklySleep}
            rhr={weeklyRhr}
            trainingReadiness={weeklyTrainingReadiness}
            targets={targets}
          />

          <TrainingReadinessWidget
            data={filteredTrainingReadiness}
            globalWindowDays={activeRange.chartWindowDays}
          />

          <HrvTrendsChart
            data={filteredHrv}
            globalWindowDays={activeRange.chartWindowDays}
            journalByDate={journalByDate}
            onSelectDate={setJournalModalDate}
          />

          <DailyJournalPanel
            entries={journal}
            defaultDate={activeRange.endDate}
            compact
            onSaved={handleJournalSaved}
            onDeleted={handleJournalDeleted}
          />
        </div>
      )}

      {/* TAB 2: RECOVERY */}
      {tab === 'recovery' && (
        <div className="space-y-6">
          <HrvBaselineChart
            data={filteredHrv}
            globalWindowDays={activeRange.chartWindowDays}
            journalByDate={journalByDate}
            onSelectDate={setJournalModalDate}
          />

          <StrainRecoveryChart
            data={filteredStrainRecovery}
            globalWindowDays={activeRange.chartWindowDays}
            journalByDate={journalByDate}
            onSelectJournalDate={setJournalModalDate}
          />

          <section className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-stretch">
            <SleepArchitectureChart
              data={filteredSleep}
              globalWindowDays={activeRange.chartWindowDays}
              targetSleepHrs={targets.sleep_goal_hrs}
              journalByDate={journalByDate}
              onSelectDate={setJournalModalDate}
            />
            <WeightTrendChart
              data={filteredWeight}
              goalKgOverride={targets.weight_goal_kg}
              globalWindowDays={activeRange.chartWindowDays}
            />
          </section>
        </div>
      )}

      {/* TAB 3: LOAD & ACTIVITIES */}
      {tab === 'load' && (
        <div className="space-y-6">
          <PerformanceManagementChart
            data={filteredPmc}
            globalWindowDays={activeRange.chartWindowDays}
            journalByDate={journalByDate}
            onSelectDate={setJournalModalDate}
          />

          <AcwrChart
            data={filteredPmc}
            journalByDate={journalByDate}
            onSelectDate={setJournalModalDate}
          />

          <HrZoneDistributionChart
            activities={filteredActivities}
            targets={targets}
          />

          <RaceTaperPlanner pmc={weeklyPmc} />

          <TrainingLoadCalendar
            activities={filteredActivities}
            pmc={filteredPmc}
            journalByDate={journalByDate}
            focusEndDate={activeRange.endDate}
            onSelectActivity={(id) => setSelectedActivityId(id)}
            onSelectDate={setJournalModalDate}
          />

          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Activities &amp; Aerobic Decoupling ({filteredActivities.length})
              </h2>
              {filteredActivities.length > 0 && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {activeRange.startDate} → {activeRange.endDate} · Select any activity for lap splits &amp; Pa:Hr drift
                </span>
              )}
            </div>

            {selectedActivityId !== null && (
              <ActivityDetailPanel
                activityId={selectedActivityId}
                onClose={() => setSelectedActivityId(null)}
              />
            )}

            {filteredActivities.length === 0 ? (
              <div className="border border-dashed border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {activities.length === 0
                  ? 'No activities synced yet. Load a mock history in Overview or Sync & Ops to inspect workouts and lap splits.'
                  : `No activities fall between ${activeRange.startDate} and ${activeRange.endDate}. Expand the global date range above to view more workouts.`}
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3.5 font-medium">Date</th>
                      <th className="py-2.5 px-3 font-medium">Activity</th>
                      <th className="py-2.5 px-3 font-medium">Sport</th>
                      <th className="py-2.5 px-3 font-medium">Origin</th>
                      <th className="py-2.5 px-3 font-medium text-right">Dist (km)</th>
                      <th className="py-2.5 px-3 font-medium text-right">Dur</th>
                      <th className="py-2.5 px-3 font-medium text-right">Avg HR</th>
                      <th className="py-2.5 px-3 font-medium text-right" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredActivities.slice(0, 50).map((a) => {
                      const selected = a.activity_id === selectedActivityId;
                      return (
                        <tr
                          key={a.activity_id}
                          onClick={() => setSelectedActivityId(selected ? null : a.activity_id)}
                          className={`cursor-pointer transition-colors ${
                            selected
                              ? 'bg-teal-50/70 dark:bg-teal-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2 px-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {a.start_time_local.slice(0, 10)}
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                            {a.name ?? `#${a.activity_id}`}
                          </td>
                          <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {a.sport_type}
                          </td>
                          <td
                            className={`py-2 px-3 font-mono text-[11px] whitespace-nowrap ${
                              a.source_origin === 'garmin_mock'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {a.source_origin ?? '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {a.distance_m ? (a.distance_m / 1000).toFixed(2) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {a.duration_sec ? `${Math.round(a.duration_sec / 60)}m` : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {a.avg_hr_bpm ?? '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-400">
                            <ChevronRight
                              className={`w-3.5 h-3.5 inline transition-transform ${
                                selected ? 'rotate-90 text-teal-600 dark:text-teal-400' : ''
                              }`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: CORRELATIONS & JOURNAL */}
      {tab === 'insights' && (
        <div className="space-y-6">
          <CorrelationExplorer
            readiness={filteredReadiness}
            hrv={filteredHrv}
            sleep={filteredSleep}
            pmc={filteredPmc}
            rhr={filteredRhr}
            strainRecovery={filteredStrainRecovery}
            trainingReadiness={filteredTrainingReadiness}
            journalByDate={journalByDate}
            windowDays={activeRange.chartWindowDays}
            onSelectDate={setJournalModalDate}
          />

          <JournalTagImpactReport
            hrv={hrv}
            sleep={sleep}
            rhr={rhr}
            trainingReadiness={trainingReadiness}
            journal={journal}
            rangeStartDate={activeRange.startDate}
            rangeEndDate={activeRange.endDate}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7">
              <DailyJournalPanel
                entries={journal}
                defaultDate={activeRange.endDate}
                onSaved={handleJournalSaved}
                onDeleted={handleJournalDeleted}
              />
            </div>
            <div className="xl:col-span-5">
              <AthleteTargetsPanel targets={targets} onSaved={handleTargetsSaved} />
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: SYNC & OPS */}
      {tab === 'ops' && (
        <div className="space-y-6">
          {/* Runtime Summary Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg divide-y lg:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Live API Key Status</div>
              <div className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {status?.auth.status === 'active'
                  ? 'Configured'
                  : status?.auth.status === 'expiring_soon'
                  ? 'Expiring Soon'
                  : status?.auth.status === 'revoked'
                  ? 'Revoked'
                  : status?.auth.status === 'expired'
                  ? 'Expired'
                  : 'Awaiting Secret'}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {status?.auth.keyFingerprintPrefix
                  ? `sha256:${status.auth.keyFingerprintPrefix}`
                  : 'GARMIN_PERSONAL_API_KEY unset'}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Mock Garmin Server</div>
              <div className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100">
                {mockState?.running ? 'Listening' : 'Stopped'}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                {mockState ? `${mockState.url} · ${mockState.totalRequests} req` : '127.0.0.1:3099'}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">SQLite Engine</div>
              <div className="mt-1.5 text-lg font-semibold font-mono text-slate-900 dark:text-slate-100">
                {status?.sqlite.journalMode.toUpperCase() ?? '—'}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {tableEntries.length} tables · {totalRows} rows total
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Atomic Backups</div>
              <div className="mt-1.5 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {status?.backups.length ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {status?.backups[0] ? formatBytes(status.backups[0].bytes) : 'No snapshots yet'}
              </div>
            </div>
          </section>

          {/* Local Express Mock Garmin Server Controls */}
          <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Server className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <span>Local Express Mock Garmin Server</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Simulates <span className="font-mono">POST /token</span>, 28d stress caps with <span className="font-mono">-1/-2</span> sentinels, HRV ranges, sparse <span className="font-mono">404</span> sleep nights, weight (grams), activities, and lap splits on <span className="font-mono">127.0.0.1</span>. Rows are tagged <span className="font-mono text-amber-700 dark:text-amber-400">garmin_mock</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleMockToggle()}
                  disabled={busyAction !== null || !mockState}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {mockState?.running ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{mockState?.running ? 'Stop' : 'Start'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSync('incremental', 'mock', 7)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'mock-incremental-7' ? 'Syncing…' : 'Sync 7d'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSync('backfill', 'mock', 28)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'mock-backfill-28' ? 'Loading…' : 'Backfill 28d'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSync('backfill', 'mock', 90)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'mock-backfill-90' ? 'Backfilling 90d…' : 'Backfill 90d'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSync('backfill', 'mock', 180)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'mock-backfill-180' ? 'Backfilling 180d…' : 'Backfill 180d'}
                </button>
                {hasMockRows && (
                  <button
                    type="button"
                    onClick={() => void handleClearMockData()}
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Mock</span>
                  </button>
                )}
              </div>
            </div>

            {/* Fault-Injection Selector */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">Fault Mode:</span>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
                  {SCENARIO_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleMockScenario(opt.id)}
                      disabled={busyAction !== null}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        mockState?.scenario === opt.id
                          ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-3">
                <span>Tokens issued: {mockState?.tokenExchanges ?? 0}</span>
                <span>Faults queued: {mockState?.remainingFaults ?? 0}</span>
                {mockState && mockState.requestLog.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearMockLogs()}
                    className="font-sans text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    Clear Log
                  </button>
                )}
              </div>
            </div>

            {/* Live Mock HTTP Request Log */}
            {mockState && mockState.requestLog.length > 0 && (
              <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-slate-50/70 dark:bg-[#0B111A]">
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70 font-mono text-[11px]">
                  {mockState.requestLog.map((entry) => (
                    <div key={entry.id} className="px-3 py-1.5 grid grid-cols-[62px_48px_40px_1fr_auto] items-center gap-2">
                      <span className="text-slate-400 tabular-nums">{entry.tsUtc.slice(11, 19)}</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">{entry.method}</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          entry.status >= 500
                            ? 'text-rose-700 dark:text-rose-400'
                            : entry.status === 429 || entry.status === 401
                            ? 'text-amber-700 dark:text-amber-400'
                            : entry.status === 404
                            ? 'text-slate-500 dark:text-slate-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {entry.status}
                      </span>
                      <span className="text-slate-700 dark:text-slate-300 truncate">{entry.path}</span>
                      <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap">{entry.note}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Live Sync, Recompute, Backup & Verification Controls */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Live Garmin Sync, Derived Recompute &amp; Backup
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Live sync reads <span className="font-mono">GARMIN_PERSONAL_API_KEY</span> strictly on the server (never entered in the browser).
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleSync('incremental', 'live', 7)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{busyAction === 'live-incremental-7' ? 'Syncing Live…' : 'Run Live Sync (3d overlap)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRecompute()}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{busyAction === 'recompute' ? 'Recomputing…' : 'Recompute Derived'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleBackup()}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span>{busyAction === 'backup' ? 'Snapshotting…' : 'Create WAL Backup'}</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 flex flex-col justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Executable Verification Suite
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Runs all 8 isolated fault-injection checks (<span className="font-mono">TC-01</span>–<span className="font-mono">TC-08</span>) in memory.
                </p>
              </div>
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => void handleRunTests()}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{busyAction === 'tests' ? 'Running 8 Tests…' : 'Run All 8 Tests'}</span>
                </button>
                {testReport && (
                  <span className="font-mono text-xs tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                    {testReport.passedCount}/{testReport.totalCount} passed
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Live Verification Results */}
          {testReport && (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Verification Report</h2>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Executed {testReport.executedAtUtc.slice(11, 19)} UTC
                </span>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4 font-medium">Case</th>
                      <th className="py-2.5 px-3 font-medium">Result</th>
                      <th className="py-2.5 px-3 font-medium">Scenario</th>
                      <th className="py-2.5 px-3 font-medium">Observed Evidence</th>
                      <th className="py-2.5 px-4 font-medium text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {testReport.results.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">{r.id}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1 font-medium ${r.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                            {r.passed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                            {r.passed ? 'Pass' : 'Fail'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200 min-w-[200px]">{r.scenario}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-mono text-[11px] min-w-[260px]">{r.evidence}</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">{r.durationMs.toFixed(1)} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Canonical Readiness Table + Audit Runs */}
          <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7 space-y-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Readiness Overview (<span className="font-mono text-sm">v_daily_readiness_overview</span>)
              </h2>
              {readiness.length === 0 ? (
                <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No synced readiness rows yet.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#111A26]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3.5 font-medium">Date</th>
                        <th className="py-2.5 px-3 font-medium">Origin</th>
                        <th className="py-2.5 px-3 font-medium text-right">Stress</th>
                        <th className="py-2.5 px-3 font-medium text-right">Sleep</th>
                        <th className="py-2.5 px-3 font-medium text-right">HRV (ms)</th>
                        <th className="py-2.5 px-3.5 font-medium text-right">HRV z</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                      {readiness.slice(0, 21).map((row) => (
                        <tr key={row.calendar_date}>
                          <td className="py-2 px-3.5 text-slate-900 dark:text-slate-100">{row.calendar_date}</td>
                          <td className={`py-2 px-3 text-[11px] ${row.source_origin === 'garmin_mock' ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                            {row.source_origin ?? '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-300">{row.avg_stress_level ?? '—'}</td>
                          <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-300">
                            {row.sleep_duration_sec ? `${(row.sleep_duration_sec / 3600).toFixed(1)}h` : '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-300">{row.hrv_nightly_ms ?? '—'}</td>
                          <td className="py-2 px-3.5 text-right text-teal-700 dark:text-teal-400">
                            {row.hrv_zscore !== null ? row.hrv_zscore.toFixed(2) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="xl:col-span-5 space-y-4">
              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Recent Sync Runs
                </div>
                {!status || status.recentRuns.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                    No runs recorded yet. Trigger a mock sync or derived recompute to populate the audit trail.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                    {status.recentRuns.map((run) => (
                      <div key={run.run_id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {run.mode} ·{' '}
                            <span
                              className={
                                run.status === 'succeeded'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : run.status === 'failed'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }
                            >
                              {run.status}
                            </span>
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {run.started_at_utc.slice(0, 19).replace('T', ' ')} UTC
                          </div>
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {run.rows_upserted} rows
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Local Snapshots (<span className="font-mono">data/backups/</span>)
                </div>
                {!status || status.backups.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                    No SQLite backups created yet. Click &ldquo;Create WAL Backup&rdquo; for an atomic <span className="font-mono">VACUUM INTO</span> snapshot.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                    {status.backups.map((b) => (
                      <div key={b.filename} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate">{b.filename}</span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatBytes(b.bytes)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          <QuarantineImportPanel onChanged={() => void loadAll()} />
        </div>
      )}

      {journalModalDate && (
        <QuickJournalModal
          date={journalModalDate}
          existing={journalByDate.get(journalModalDate)}
          onClose={() => setJournalModalDate(null)}
          onSaved={handleJournalSaved}
          onDeleted={handleJournalDeleted}
        />
      )}
    </div>
  );
}
