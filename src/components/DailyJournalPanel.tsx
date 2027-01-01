import { useEffect, useState } from 'react';
import { Trash2, Save } from 'lucide-react';
import { JOURNAL_TAGS, formatJournalTagLabel } from '../utils/journalMeta';
import type { JournalEntry } from '../utils/journalMeta';

interface DailyJournalPanelProps {
  entries: JournalEntry[];
  defaultDate?: string;
  compact?: boolean;
  onSaved: (entry: JournalEntry) => void;
  onDeleted: (date: string) => void;
}

export function DailyJournalPanel({
  entries,
  defaultDate,
  compact = false,
  onSaved,
  onDeleted,
}: DailyJournalPanelProps) {
  const initialDate = defaultDate || new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState<string>(initialDate);
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState<string>('');
  const [mood, setMood] = useState<number | null>(null);
  const [soreness, setSoreness] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const existing = entries.find((e) => e.calendar_date === date);
    if (existing) {
      setTags(existing.tags);
      setNote(existing.note);
      setMood(existing.mood_score);
      setSoreness(existing.soreness_score);
    } else {
      setTags([]);
      setNote('');
      setMood(null);
      setSoreness(null);
    }
    setStatusMsg(null);
  }, [date, entries]);

  const toggleTag = (id: string) => {
    setTags((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const resp = await fetch(`/api/journal/${encodeURIComponent(date)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tags,
          note,
          mood_score: mood,
          soreness_score: soreness,
        }),
      });
      if (!resp.ok) {
        const body = (await resp.json()) as { error?: string };
        setStatusMsg(body.error ?? 'Failed to save entry.');
        return;
      }
      const data = (await resp.json()) as { entry: JournalEntry };
      onSaved(data.entry);
      setStatusMsg(`Saved to SQLite for ${date}.`);
    } catch {
      setStatusMsg('Network error saving journal entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (targetDate: string) => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const resp = await fetch(`/api/journal/${encodeURIComponent(targetDate)}`, {
        method: 'DELETE',
      });
      if (resp.ok) {
        onDeleted(targetDate);
        if (targetDate === date) {
          setTags([]);
          setNote('');
          setMood(null);
          setSoreness(null);
        }
        setStatusMsg(`Removed journal entry for ${targetDate}.`);
      }
    } finally {
      setSaving(false);
    }
  };

  const hasExisting = entries.some((e) => e.calendar_date === date);
  const recentEntries = [...entries].sort((a, b) => b.calendar_date.localeCompare(a.calendar_date));

  return (
    <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {compact ? 'Quick Daily Context Log' : 'Daily Journal & Chart Event Markers'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Stored persistently in SQLite (<span className="font-mono">journal_entries</span>) and overlaid directly onto your HRV, PMC, Sleep, and Strain charts.
          </p>
        </div>
        <input
          type="date"
          aria-label="Journal date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100"
        />
      </div>

      {/* Tag selector buttons */}
      <div className="space-y-2">
        <div className="text-xs text-slate-500 dark:text-slate-400">Context Tags</div>
        <div className="flex flex-wrap gap-1.5">
          {JOURNAL_TAGS.map((tag) => {
            const active = tags.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleTag(tag.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-teal-600 dark:border-teal-400 bg-teal-50/80 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {tag.label}
              </button>
            );
          })}
        </div>
      </div>

      {!compact && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Mood / Energy (1–5)</div>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setMood((curr) => (curr === n ? null : n))}
                  className={`w-9 h-8 text-xs font-mono rounded-md border cursor-pointer transition-colors ${
                    mood === n
                      ? 'border-teal-600 dark:border-teal-400 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs text-slate-500 dark:text-slate-400">Muscle Soreness (1 low – 5 high)</div>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSoreness((curr) => (curr === n ? null : n))}
                  className={`w-9 h-8 text-xs font-mono rounded-md border cursor-pointer transition-colors ${
                    soreness === n
                      ? 'border-amber-600 dark:border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <label htmlFor={`journal-note-${compact ? 'c' : 'f'}`} className="text-xs text-slate-500 dark:text-slate-400">
          Note
        </label>
        <textarea
          id={`journal-note-${compact ? 'c' : 'f'}`}
          rows={compact ? 2 : 3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional context (e.g., long flight, heavy strength session, poor hotel pillow)..."
          className="w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B111A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/35"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving…' : 'Save Entry'}</span>
          </button>
          {hasExisting && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDelete(date)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}
        </div>
        {statusMsg && (
          <span className="text-xs text-teal-700 dark:text-teal-400">{statusMsg}</span>
        )}
      </div>

      {!compact && recentEntries.length > 0 && (
        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Saved Journal Entries ({recentEntries.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-64 overflow-y-auto">
            {recentEntries.slice(0, 30).map((entry) => (
              <div
                key={entry.calendar_date}
                className="py-2.5 flex items-start justify-between gap-4 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <button
                      type="button"
                      onClick={() => setDate(entry.calendar_date)}
                      className="font-mono font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      {entry.calendar_date}
                    </button>
                    {entry.tags.length > 0 && (
                      <span className="text-slate-600 dark:text-slate-300">
                        {entry.tags.map(formatJournalTagLabel).join(' · ')}
                      </span>
                    )}
                    {entry.mood_score !== null && (
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        Mood {entry.mood_score}/5
                      </span>
                    )}
                    {entry.soreness_score !== null && (
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        Soreness {entry.soreness_score}/5
                      </span>
                    )}
                  </div>
                  {entry.note && (
                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed truncate max-w-2xl">
                      {entry.note}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={`Delete entry for ${entry.calendar_date}`}
                  onClick={() => void handleDelete(entry.calendar_date)}
                  className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
