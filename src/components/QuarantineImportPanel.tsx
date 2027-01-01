import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileUp, ShieldAlert, Trash2 } from 'lucide-react';

interface QuarantineSummary {
  format?: string;
  signature?: string;
  columnCount?: number;
  rowCount?: number;
  columns?: string[];
  detectedDomains?: string[];
  declaredDataBytes?: number | null;
  error?: string;
}

interface QuarantineItem {
  id: number;
  filename: string;
  file_kind: 'csv' | 'fit' | 'zip';
  content_sha256: string;
  byte_length: number;
  storage_relpath: string;
  magic_valid: boolean;
  summary: QuarantineSummary;
  status: 'staged' | 'approved_archive' | 'rejected';
  notes: string;
  created_at_utc: string;
  updated_at_utc: string;
}

interface QuarantineImportPanelProps {
  onChanged?: () => void;
}

const MAX_BYTES = 5 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

export function QuarantineImportPanel({ onChanged }: QuarantineImportPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [items, setItems] = useState<QuarantineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);

  const loadItems = useCallback(async () => {
    try {
      const resp = await fetch('/api/quarantine');
      if (!resp.ok) throw new Error('Unable to load quarantine staging queue.');
      const body = (await resp.json()) as { items?: QuarantineItem[] };
      setItems(body.items ?? []);
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to load staged imports.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const stageFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.fit') && !lower.endsWith('.zip')) {
      setFeedback({ tone: 'error', text: 'Only .csv, .fit, or .zip files are allowed in quarantine staging.' });
      return;
    }
    if (file.size === 0 || file.size > MAX_BYTES) {
      setFeedback({ tone: 'error', text: 'File size must be between 1 byte and 5 MB.' });
      return;
    }
    setUploading(true);
    setFeedback(null);
    try {
      const content = await readFileAsBase64(file);
      const resp = await fetch('/api/quarantine/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file.name,
          encoding: 'base64',
          content,
          notes: notesDraft.trim(),
        }),
      });
      const body = (await resp.json()) as {
        duplicate?: boolean;
        item?: QuarantineItem;
        error?: string;
      };
      if (!resp.ok || !body.item) {
        setFeedback({ tone: 'error', text: body.error ?? 'Failed to stage file.' });
      } else if (body.duplicate) {
        setFeedback({
          tone: 'warn',
          text: `Duplicate detected via SHA-256 (${body.item.content_sha256.slice(0, 12)}…): already staged as ${body.item.filename}.`,
        });
      } else {
        setNotesDraft('');
        setFeedback({
          tone: body.item.magic_valid ? 'ok' : 'warn',
          text: body.item.magic_valid
            ? `Staged ${body.item.filename} (${formatBytes(body.item.byte_length)}) in quarantine_imports. Header check passed.`
            : `Staged ${body.item.filename} with signature warning — review before archiving.`,
        });
        onChanged?.();
      }
      await loadItems();
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleStatusChange = async (id: number, status: QuarantineItem['status']) => {
    try {
      const resp = await fetch(`/api/quarantine/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!resp.ok) throw new Error('Failed to update staging status.');
      await loadItems();
      onChanged?.();
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update status.',
      });
    }
  };

  const handleDelete = async (id: number, filename: string) => {
    try {
      const resp = await fetch(`/api/quarantine/${id}`, { method: 'DELETE' });
      if (!resp.ok) throw new Error('Failed to remove staged file.');
      setFeedback({ tone: 'ok', text: `Removed ${filename} from quarantine staging and disk.` });
      await loadItems();
      onChanged?.();
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Delete failed.',
      });
    }
  };

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileUp className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span>Local CSV / FIT / ZIP Quarantine Staging</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Inspect and hash-deduplicate external exports inside <span className="font-mono">quarantine_imports</span>. Files are strictly isolated from canonical <span className="font-mono">garmin_api</span> / <span className="font-mono">garmin_mock</span> telemetry tables.
          </p>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
          {items.length} staged · max 5 MB / file
        </span>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void stageFile(file);
        }}
        className={`border border-dashed rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors ${
          dragging
            ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/25'
            : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-[#0D1520]'
        }`}
      >
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
            Drop a <span className="font-mono">.csv</span>, <span className="font-mono">.fit</span>, or <span className="font-mono">.zip</span> export to verify and quarantine
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Checks <span className="font-mono">.FIT</span> / <span className="font-mono">PK</span> magic headers, parses CSV columns &amp; row counts, and stores SHA-256 content-addressed copies on disk.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="text"
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            placeholder="Optional note…"
            maxLength={120}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 w-40"
          />
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.fit,.zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void stageFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            className="px-3 py-1.5 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {uploading ? 'Staging…' : 'Choose File'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-md border text-xs ${
            feedback.tone === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : feedback.tone === 'warn'
              ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
              : 'border-rose-300 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Quarantine Queue Table */}
      {loading ? (
        <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
          Loading quarantine queue…
        </div>
      ) : items.length === 0 ? (
        <div className="border border-dashed border-slate-200 dark:border-slate-800 rounded-md p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Quarantine staging queue is empty. Uploaded files appear here with header verification and provenance status.
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0D1520] text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 font-medium">File</th>
                <th className="py-2.5 px-3 font-medium">Check</th>
                <th className="py-2.5 px-3 font-medium">Details</th>
                <th className="py-2.5 px-3 font-medium">SHA-256</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {items.map((item) => (
                <tr key={item.id} className="align-top hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[180px]" title={item.filename}>
                      {item.filename}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      .{item.file_kind} · {formatBytes(item.byte_length)}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {item.magic_valid ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Valid
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Flagged
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-[260px]">
                    {item.file_kind === 'csv' ? (
                      <div className="space-y-0.5">
                        <div className="font-mono tabular-nums">
                          {item.summary.rowCount ?? 0} rows · {item.summary.columnCount ?? 0} cols
                        </div>
                        {item.summary.detectedDomains && item.summary.detectedDomains.length > 0 && (
                          <div className="text-slate-500 dark:text-slate-400">
                            Detected: {item.summary.detectedDomains.join(', ')}
                          </div>
                        )}
                        {item.summary.error && (
                          <div className="text-amber-700 dark:text-amber-400">{item.summary.error}</div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <div>{item.summary.format ?? item.file_kind.toUpperCase()}</div>
                        <div className="font-mono text-slate-500 dark:text-slate-400">
                          {item.summary.signature ?? 'checked'}
                          {typeof item.summary.declaredDataBytes === 'number'
                            ? ` · ${formatBytes(item.summary.declaredDataBytes)} payload`
                            : ''}
                        </div>
                      </div>
                    )}
                    {item.notes && (
                      <div className="mt-1 text-slate-500 dark:text-slate-400 italic truncate" title={item.notes}>
                        {item.notes}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {item.content_sha256.slice(0, 12)}…
                  </td>
                  <td className="py-2.5 px-3">
                    <select
                      aria-label={`Status for ${item.filename}`}
                      value={item.status}
                      onChange={(e) =>
                        void handleStatusChange(item.id, e.target.value as QuarantineItem['status'])
                      }
                      className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1520] text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      <option value="staged">Staged</option>
                      <option value="approved_archive">Approved Archive</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id, item.filename)}
                      aria-label={`Delete ${item.filename}`}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
