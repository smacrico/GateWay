import { useEffect, useState } from 'react';

export type GateWayTheme = 'jheel-light' | 'jheel-dark';

export interface JheelChartPalette {
  grid: string;
  axis: string;
  zeroLine: string;
  accent: string;
  accentSoft: string;
  accentBand: string;
  still: string;
  stillBg: string;
  ripple: string;
  rippleBg: string;
  choppy: string;
  choppyBg: string;
  muted: string;
  secondarySeries: string;
  loadBar: string;
  surface: string;
  elevated: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  zone1: string;
  zone2: string;
  zone3: string;
  zone4: string;
  zone5: string;
  sleepDeep: string;
  sleepLight: string;
  sleepRem: string;
  sleepAwake: string;
}

const LIGHT_PALETTE: JheelChartPalette = {
  grid: '#D2DCE0',
  axis: '#5B6E78',
  zeroLine: '#7C8F98',
  accent: '#3B7A91',
  accentSoft: 'rgba(59, 122, 145, 0.14)',
  accentBand: 'rgba(59, 122, 145, 0.12)',
  still: '#4A806A',
  stillBg: 'rgba(74, 128, 106, 0.12)',
  ripple: '#9E7F43',
  rippleBg: 'rgba(158, 127, 67, 0.14)',
  choppy: '#A35E53',
  choppyBg: 'rgba(163, 94, 83, 0.13)',
  muted: '#7C8F98',
  secondarySeries: '#6A7B94',
  loadBar: '#C3CFD4',
  surface: '#F7F9FA',
  elevated: '#E6ECEE',
  border: '#D2DCE0',
  textPrimary: '#243138',
  textSecondary: '#5B6E78',
  zone1: '#95A9B3',
  zone2: '#4A806A',
  zone3: '#9E7F43',
  zone4: '#B5795E',
  zone5: '#A35E53',
  sleepDeep: '#3B7A91',
  sleepLight: '#8DA7B5',
  sleepRem: '#6A7B94',
  sleepAwake: '#A35E53',
};

const DARK_PALETTE: JheelChartPalette = {
  grid: '#2B3945',
  axis: '#8FA1AD',
  zeroLine: '#647682',
  accent: '#6BA3BE',
  accentSoft: 'rgba(107, 163, 190, 0.16)',
  accentBand: 'rgba(107, 163, 190, 0.14)',
  still: '#74A892',
  stillBg: 'rgba(116, 168, 146, 0.14)',
  ripple: '#C7A972',
  rippleBg: 'rgba(199, 169, 114, 0.15)',
  choppy: '#C48176',
  choppyBg: 'rgba(196, 129, 118, 0.14)',
  muted: '#647682',
  secondarySeries: '#8E9FB8',
  loadBar: '#30404D',
  surface: '#1A232B',
  elevated: '#232F3A',
  border: '#2B3945',
  textPrimary: '#D8E2E8',
  textSecondary: '#8FA1AD',
  zone1: '#536775',
  zone2: '#74A892',
  zone3: '#C7A972',
  zone4: '#C9906F',
  zone5: '#C48176',
  sleepDeep: '#6BA3BE',
  sleepLight: '#506A7B',
  sleepRem: '#8E9FB8',
  sleepAwake: '#C48176',
};

export function getChartPalette(theme: GateWayTheme): JheelChartPalette {
  return theme === 'jheel-dark' ? DARK_PALETTE : LIGHT_PALETTE;
}

function readDocumentTheme(): GateWayTheme {
  if (typeof document === 'undefined') return 'jheel-light';
  const root = document.documentElement;
  const attr = root.getAttribute('data-theme');
  if (attr === 'jheel-dark') return 'jheel-dark';
  if (attr === 'jheel-light') return 'jheel-light';
  return root.classList.contains('dark') ? 'jheel-dark' : 'jheel-light';
}

export function useChartTheme(): {
  theme: GateWayTheme;
  isDark: boolean;
  palette: JheelChartPalette;
  prefersReducedMotion: boolean;
  animate: boolean;
} {
  const [theme, setTheme] = useState<GateWayTheme>(readDocumentTheme);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setTheme(readDocumentTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const isDark = theme === 'jheel-dark';
  const palette = getChartPalette(theme);

  return { theme, isDark, palette, prefersReducedMotion, animate: !prefersReducedMotion };
}

export function formatShortDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const d = new Date(Date.UTC(year, month, day));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function formatPaceMinPerKm(speedMps: number | null): string {
  if (speedMps === null || !Number.isFinite(speedMps) || speedMps <= 0) return '—';
  const secPerKm = 1000 / speedMps;
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${secs.toString().padStart(2, '0')} /km`;
}
