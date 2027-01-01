import { useMemo, useState } from 'react';
import {
  ANALYTICS_FEATURES,
  AnalyticsDomain,
  MODEL_SCENARIOS,
} from '../data/analyticsCatalog';

const DOMAIN_FILTERS: ('All' | AnalyticsDomain)[] = [
  'All',
  'Recovery & Readiness',
  'Training Load & Progression',
  'Longevity & Lifestyle',
  'Anomaly & Data Quality',
];

export function AnalyticsCatalogView() {
  const [domain, setDomain] = useState<'All' | AnalyticsDomain>('All');
  const [scenarioId, setScenarioId] = useState<string>(MODEL_SCENARIOS[0].id);

  const filtered = useMemo(
    () => ANALYTICS_FEATURES.filter((f) => domain === 'All' || f.domain === domain),
    [domain]
  );

  const scenario = MODEL_SCENARIOS.find((s) => s.id === scenarioId) ?? MODEL_SCENARIOS[0];

  // Build crisp SVG paths for HRV baseline corridor + 7d mean + PMC CTL/ATL
  const w = 680;
  const h = 190;
  const padX = 34;
  const padY = 18;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const xFor = (idx: number) => padX + (idx / (scenario.days.length - 1)) * innerW;

  const hrvMin = 40;
  const hrvMax = 78;
  const yHrv = (v: number) => padY + (1 - (v - hrvMin) / (hrvMax - hrvMin)) * innerH;

  const bandPath = [
    ...scenario.baselineHigh.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yHrv(v).toFixed(1)}`),
    ...[...scenario.baselineLow].reverse().map((v, i) => {
      const idx = scenario.days.length - 1 - i;
      return `L ${xFor(idx).toFixed(1)} ${yHrv(v).toFixed(1)}`;
    }),
    'Z',
  ].join(' ');

  const hrv7dPath = scenario.hrv7d
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yHrv(v).toFixed(1)}`)
    .join(' ');

  const pmcMin = 25;
  const pmcMax = 100;
  const yPmc = (v: number) => padY + (1 - (v - pmcMin) / (pmcMax - pmcMin)) * innerH;
  const ctlPath = scenario.ctl.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yPmc(v).toFixed(1)}`).join(' ');
  const atlPath = scenario.atl.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yPmc(v).toFixed(1)}`).join(' ');

  const lastIdx = scenario.days.length - 1;
  const endTsb = (scenario.ctl[lastIdx] - scenario.atl[lastIdx]).toFixed(1);

  return (
    <div className="space-y-8">
      <header className="space-y-2 max-w-3xl">
        <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
          02. User value & analytics catalog
        </p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          From Raw Endpoints to Longitudinal Insights
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Every feature explicitly declares its minimum history window, source endpoint dependency, deterministic formula, and data-quality caveat rules so null days and device swaps never corrupt baselines.
        </p>
      </header>

      {/* Interactive Formula Model Preview */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Illustrative Formula Model (28-Day Rolling Window)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Synthetic curves demonstrating pure analytics engine behavior — not live user data.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
            {MODEL_SCENARIOS.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setScenarioId(sc.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  scenario.id === sc.id
                    ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {scenario.summary}
          {scenario.caveatBanner && (
            <span className="block mt-2 text-amber-700 dark:text-amber-400 font-medium">
              {scenario.caveatBanner}
            </span>
          )}
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* HRV Chart */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                HRV 7d Rolling Mean vs. 28d Baseline Band (ms)
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Day 28: {scenario.hrv7d[lastIdx]} ms
              </span>
            </div>
            <svg
              viewBox={`0 0 ${w} ${h}`}
              className="w-full h-auto border border-slate-100 dark:border-slate-800/80 rounded-md bg-slate-50/70 dark:bg-[#0B111A]"
              role="img"
              aria-label="HRV 7-day rolling mean compared with 28-day personal baseline band"
            >
              {[45, 57, 71].map((tick) => (
                <g key={tick}>
                  <line
                    x1={padX}
                    x2={w - padX}
                    y1={yHrv(tick)}
                    y2={yHrv(tick)}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={padX - 6}
                    y={yHrv(tick) + 3}
                    textAnchor="end"
                    fontSize="10"
                    className="fill-slate-400 font-mono tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              ))}
              <path d={bandPath} className="fill-teal-500/12 dark:fill-teal-400/12" />
              <path d={hrv7dPath} fill="none" strokeWidth="2.2" className="stroke-teal-600 dark:stroke-teal-400" />
              {scenario.hrvNightly.map((val, i) =>
                val === null ? (
                  <line
                    key={i}
                    x1={xFor(i)}
                    x2={xFor(i)}
                    y1={padY}
                    y2={h - padY}
                    className="stroke-amber-500/40"
                    strokeDasharray="2 3"
                  />
                ) : (
                  <circle
                    key={i}
                    cx={xFor(i)}
                    cy={yHrv(val)}
                    r="2.6"
                    className="fill-slate-400 dark:fill-slate-500"
                  />
                )
              )}
              <text x={padX} y={h - 4} fontSize="10" className="fill-slate-400 font-mono">Day 1</text>
              <text x={w - padX} y={h - 4} textAnchor="end" fontSize="10" className="fill-slate-400 font-mono">Day 28</text>
            </svg>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Shaded band = personal corridor (57–71 ms) · Solid line = 7d rolling average · Dots = nightly RMSSD · Dashed amber = null/off-wrist
            </div>
          </div>

          {/* PMC Chart */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800 dark:text-slate-200">
                PMC Model: CTL (42d) vs. ATL (7d)
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                End TSB: {Number(endTsb) > 0 ? `+${endTsb}` : endTsb}
              </span>
            </div>
            <svg
              viewBox={`0 0 ${w} ${h}`}
              className="w-full h-auto border border-slate-100 dark:border-slate-800/80 rounded-md bg-slate-50/70 dark:bg-[#0B111A]"
              role="img"
              aria-label="PMC chronic training load CTL versus acute training load ATL"
            >
              {[40, 60, 80].map((tick) => (
                <g key={tick}>
                  <line
                    x1={padX}
                    x2={w - padX}
                    y1={yPmc(tick)}
                    y2={yPmc(tick)}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={padX - 6}
                    y={yPmc(tick) + 3}
                    textAnchor="end"
                    fontSize="10"
                    className="fill-slate-400 font-mono tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              ))}
              <path d={ctlPath} fill="none" strokeWidth="2.2" className="stroke-sky-600 dark:stroke-sky-400" />
              <path d={atlPath} fill="none" strokeWidth="1.9" strokeDasharray="5 3" className="stroke-amber-600 dark:stroke-amber-400" />
              <text x={padX} y={h - 4} fontSize="10" className="fill-slate-400 font-mono">Day 1</text>
              <text x={w - padX} y={h - 4} textAnchor="end" fontSize="10" className="fill-slate-400 font-mono">Day 28</text>
            </svg>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Solid blue = CTL (chronic fitness) · Dashed amber = ATL (acute fatigue) · TSB = CTL − ATL
            </div>
          </div>
        </div>
      </section>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-lg w-fit">
        {DOMAIN_FILTERS.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDomain(d)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              domain === d
                ? 'bg-white dark:bg-[#111A26] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {d}
          </button>
        ))}
      </div>

      {/* Feature Catalog List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filtered.map((item) => (
          <article
            key={item.id}
            className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A26] rounded-lg p-5 space-y-3.5"
          >
            <div className="space-y-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {item.domain} · {item.minWindow} · {item.confidenceTier}
              </div>
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                {item.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {item.userOutcome}
              </p>
            </div>

            <div className="font-mono text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-[#0B111A] border border-slate-200 dark:border-slate-800 rounded-md p-2.5">
              {item.formulaSummary}
            </div>

            <div className="space-y-1 text-xs">
              <div className="text-slate-500 dark:text-slate-400">Required Sources</div>
              <div className="font-mono text-[11px] text-teal-700 dark:text-teal-400 leading-relaxed">
                {item.requiredSources.join(' · ')}
              </div>
            </div>

            <div className="space-y-1 text-xs pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <div className="text-slate-500 dark:text-slate-400">Confidence & Caveat Rules</div>
              <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc list-inside leading-relaxed">
                {item.caveats.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
