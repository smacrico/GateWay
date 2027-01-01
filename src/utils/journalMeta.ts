export interface JournalEntry {
  calendar_date: string;
  tags: string[];
  note: string;
  mood_score: number | null;
  soreness_score: number | null;
  updated_at_utc: string;
}

export interface AthleteTargets {
  sleep_goal_hrs: number;
  weekly_hours_target: number;
  weekly_distance_km_target: number;
  weight_goal_kg: number;
  resting_hr_baseline_bpm: number | null;
  max_hr_bpm: number;
  updated_at_utc: string;
}

export interface JournalTagMeta {
  id: string;
  label: string;
  shortLabel: string;
  markerColorLight: string;
  markerColorDark: string;
  toneClass: string;
}

export const JOURNAL_TAGS: JournalTagMeta[] = [
  {
    id: 'illness',
    label: 'Illness',
    shortLabel: 'Ill',
    markerColorLight: '#E11D48',
    markerColorDark: '#FB7185',
    toneClass: 'text-rose-700 dark:text-rose-400',
  },
  {
    id: 'travel',
    label: 'Travel',
    shortLabel: 'Trv',
    markerColorLight: '#0284C7',
    markerColorDark: '#38BDF8',
    toneClass: 'text-sky-700 dark:text-sky-400',
  },
  {
    id: 'alcohol',
    label: 'Alcohol',
    shortLabel: 'Alc',
    markerColorLight: '#D97706',
    markerColorDark: '#FBBF24',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  {
    id: 'sore_legs',
    label: 'Sore Legs',
    shortLabel: 'Sore',
    markerColorLight: '#EA580C',
    markerColorDark: '#FB923C',
    toneClass: 'text-orange-700 dark:text-orange-400',
  },
  {
    id: 'late_meal',
    label: 'Late Meal',
    shortLabel: 'Meal',
    markerColorLight: '#9333EA',
    markerColorDark: '#C084FC',
    toneClass: 'text-violet-700 dark:text-violet-400',
  },
  {
    id: 'caffeine',
    label: 'Late Caffeine',
    shortLabel: 'Caf',
    markerColorLight: '#B45309',
    markerColorDark: '#F59E0B',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  {
    id: 'high_stress',
    label: 'High Stress',
    shortLabel: 'Str',
    markerColorLight: '#BE123C',
    markerColorDark: '#FB7185',
    toneClass: 'text-rose-700 dark:text-rose-400',
  },
  {
    id: 'race_day',
    label: 'Race / Key Day',
    shortLabel: 'Key',
    markerColorLight: '#059669',
    markerColorDark: '#34D399',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
  },
];

export const JOURNAL_TAG_MAP = new Map<string, JournalTagMeta>(
  JOURNAL_TAGS.map((t) => [t.id, t])
);

export function formatJournalTagLabel(tagId: string): string {
  return JOURNAL_TAG_MAP.get(tagId)?.label ?? tagId.replace(/_/g, ' ');
}

export function getJournalMarkerColor(tags: string[], isDark: boolean): string {
  const first = tags.length > 0 ? JOURNAL_TAG_MAP.get(tags[0]) : undefined;
  if (first) return isDark ? first.markerColorDark : first.markerColorLight;
  return isDark ? '#94A3B8' : '#64748B';
}

export const DEFAULT_ATHLETE_TARGETS: AthleteTargets = {
  sleep_goal_hrs: 7.5,
  weekly_hours_target: 7.0,
  weekly_distance_km_target: 45.0,
  weight_goal_kg: 70.5,
  resting_hr_baseline_bpm: null,
  max_hr_bpm: 188,
  updated_at_utc: '',
};
