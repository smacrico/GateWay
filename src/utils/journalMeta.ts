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
    markerColorLight: '#A35E53',
    markerColorDark: '#C48176',
    toneClass: 'text-rose-700 dark:text-rose-400',
  },
  {
    id: 'travel',
    label: 'Travel',
    shortLabel: 'Trv',
    markerColorLight: '#3B7A91',
    markerColorDark: '#6BA3BE',
    toneClass: 'text-sky-700 dark:text-sky-400',
  },
  {
    id: 'alcohol',
    label: 'Alcohol',
    shortLabel: 'Alc',
    markerColorLight: '#9E7F43',
    markerColorDark: '#C7A972',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  {
    id: 'sore_legs',
    label: 'Sore Legs',
    shortLabel: 'Sore',
    markerColorLight: '#A87158',
    markerColorDark: '#C9906F',
    toneClass: 'text-orange-700 dark:text-orange-400',
  },
  {
    id: 'late_meal',
    label: 'Late Meal',
    shortLabel: 'Meal',
    markerColorLight: '#73648A',
    markerColorDark: '#9B8BB5',
    toneClass: 'text-violet-700 dark:text-violet-400',
  },
  {
    id: 'caffeine',
    label: 'Late Caffeine',
    shortLabel: 'Caf',
    markerColorLight: '#8F703E',
    markerColorDark: '#BEA16A',
    toneClass: 'text-amber-700 dark:text-amber-400',
  },
  {
    id: 'high_stress',
    label: 'High Stress',
    shortLabel: 'Str',
    markerColorLight: '#995850',
    markerColorDark: '#BC7B71',
    toneClass: 'text-rose-700 dark:text-rose-400',
  },
  {
    id: 'race_day',
    label: 'Race / Key Day',
    shortLabel: 'Key',
    markerColorLight: '#4A806A',
    markerColorDark: '#74A892',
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
  return isDark ? '#8FA1AD' : '#5B6E78';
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
