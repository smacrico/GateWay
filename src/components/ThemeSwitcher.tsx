import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Moon, Sun } from 'lucide-react';
import type { GateWayTheme } from './useChartTheme';

interface ThemeOption {
  id: GateWayTheme;
  label: string;
  subtitle: string;
  swatches: [string, string, string, string];
  icon: 'sun' | 'moon';
}

const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'jheel-light',
    label: 'Morning Fog',
    subtitle: 'jHeel Stillwater · Light',
    swatches: ['#EEF2F3', '#F7F9FA', '#3B7A91', '#4A806A'],
    icon: 'sun',
  },
  {
    id: 'jheel-dark',
    label: 'Dusk Lake',
    subtitle: 'jHeel Stillwater · Dark',
    swatches: ['#12181E', '#1A232B', '#6BA3BE', '#74A892'],
    icon: 'moon',
  },
];

interface ThemeSwitcherProps {
  theme: GateWayTheme;
  onChange: (next: GateWayTheme) => void;
}

export function ThemeSwitcher({ theme, onChange }: ThemeSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const active = THEME_OPTIONS.find((t) => t.id === theme) ?? THEME_OPTIONS[0];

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

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Color theme: ${active.label}. Click to switch theme.`}
        className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border cursor-pointer transition-colors whitespace-nowrap shrink-0"
        style={{
          borderRadius: 'var(--radius-input)',
          backgroundColor: 'var(--bg-elevated)',
          borderColor: open ? 'var(--accent-primary)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        {active.icon === 'moon' ? (
          <Moon className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
        ) : (
          <Sun className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
        )}
        <span className="hidden sm:inline">{active.label}</span>
        <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
          {active.swatches.slice(0, 3).map((hex) => (
            <span
              key={hex}
              className="w-2 h-2 rounded-full border"
              style={{
                backgroundColor: hex,
                borderColor: 'var(--border-subtle)',
              }}
            />
          ))}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Select jHeel Stillwater theme"
          className="absolute right-0 mt-2 w-60 p-1.5 border z-50"
          style={{
            borderRadius: '14px',
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-tooltip)',
          }}
        >
          <div
            className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            jHeel Stillwater
          </div>
          {THEME_OPTIONS.map((opt) => {
            const selected = opt.id === theme;
            return (
              <button
                key={opt.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  onChange(opt.id);
                  setOpen(false);
                }}
                className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 text-left cursor-pointer transition-colors"
                style={{
                  borderRadius: '10px',
                  backgroundColor: selected ? 'var(--accent-glow)' : 'transparent',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="grid grid-cols-2 w-7 h-7 rounded-md overflow-hidden border shrink-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                    aria-hidden="true"
                  >
                    {opt.swatches.map((hex) => (
                      <span key={hex} style={{ backgroundColor: hex }} />
                    ))}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{opt.label}</div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {opt.subtitle}
                    </div>
                  </div>
                </div>
                {selected && (
                  <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
