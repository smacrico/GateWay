import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { JournalEntry } from '../utils/journalMeta';
import { JOURNAL_TAGS } from '../utils/journalMeta';

interface QuickJournalModalProps {
  date: string;
  existing: JournalEntry | undefined;
  onClose: () => void;
  onSaved: (entry: JournalEntry) => void;
  onDeleted: (date: string) => void;
}

export function QuickJournalModal({
  date,
  existing,
  onClose,
  onSaved,
  onDeleted,
}: QuickJournalModalProps) {
  const [selectedTags, setSelectedTags] = useState<string[]>(existing?.tags ?? []);
  const [note, setNote] = useState<string>(existing?.note ?? '');
  const [mood, setMood] = useState<number | null>(existing?.mood_score ?? null);
  const [soreness, setSoreness] = useState<number | null>(existing?.soreness_score ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedTags(existing?.tags ?? []);
    setNote(existing?.note ?? '');
    setMood(existing?.mood_score ?? null);
    setSoreness(existing?.soreness_score ?? null);
    setError(null);
  }, [date, existing]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleTag = (tagId: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagId) ? prev.filter((t) => t !== tagId) : [...prev, tagId]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const resp = await fetch(`/api/journal/${encodeURIComponent(date)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tags: selectedTags,
          note,
          mood_score: mood,
          soreness_score: soreness,
        }),
      });
      const body = (await resp.json()) as { entry?: JournalEntry; error?: string };
      if (!resp.ok || !body.entry) {
        setError(body.error ?? 'Failed to save journal entry.');
      } else {
        onSaved(body.entry);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error saving journal note.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      const resp = await fetch(`/api/journal/${encodeURIComponent(date)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) {
        const body = (await resp.json()) as { error?: string };
        setError(body.error ?? 'Failed to delete entry.');
      } else {
        onDeleted(date);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error deleting entry.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-journal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A26] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3
              id="quick-journal-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {existing ? 'Edit Journal Entry' : 'Log Daily Context'}
            </h3>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
              {date}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close journal modal"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="p-5 space-y-4">
          <div className="space-y-2">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Context Tags
            </label>
            <div className="flex flex-wrap gap-1.5">
              {JOURNAL_TAGS.map((tag) => {
                const active = selectedTags.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTag(tag.id)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'border-teal-600 dark:border-teal-500 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tag.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Mood (1–5)
              </label>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setMood((prev) => (prev === n ? null : n))}
                    className={`flex-1 py-1.5 text-xs font-mono rounded border cursor-pointer transition-colors ${
                      mood === n
                        ? 'border-teal-600 bg-teal-600 text-white dark:border-teal-500 dark:bg-teal-500'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Soreness (1–5)
              </label>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setSoreness((prev) => (prev === n ? null : n))}
                    className={`flex-1 py-1.5 text-xs font-mono rounded border cursor-pointer transition-colors ${
                      soreness === n
                        ? 'border-amber-600 bg-amber-600 text-white dark:border-amber-500 dark:bg-amber-500'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="quick-journal-note"
              className="text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Notes
            </label>
            <textarea
              id="quick-journal-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Sleep disruption, workout sensations, travel, illness symptoms..."
              maxLength={2000}
              className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-[#0B111A] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 resize-none"
            />
          </div>

          {error && (
            <div className="rounded-md border border-rose-300 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              {existing && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-rose-200 dark:border-rose-900/70 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Saving…' : 'Save Entry'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
