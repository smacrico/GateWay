/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import {
  LayoutGrid,
  Layers,
  Activity,
  FolderTree,
  KeyRound,
  Database,
  FileCode2,
  Sun,
  Moon,
  Download,
  Menu,
  X,
  Terminal,
} from 'lucide-react';
import { NavSectionId, OverviewView } from './components/OverviewView';
import { LiveWorkbenchView } from './components/LiveWorkbenchView';
import { ApiAuditView } from './components/ApiAuditView';
import { AnalyticsCatalogView } from './components/AnalyticsCatalogView';
import { MonorepoView } from './components/MonorepoView';
import { AuthLifecycleView } from './components/AuthLifecycleView';
import { SchemaPipelineView } from './components/SchemaPipelineView';
import { ContractsRoadmapView } from './components/ContractsRoadmapView';
import { buildBlueprintMarkdown, triggerFileDownload } from './utils/exportMarkdown';

const PRIMARY_NAV_ITEMS: { id: NavSectionId; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'workbench', label: 'Live Dashboard', icon: Activity },
];

const BLUEPRINT_NAV_ITEMS: { id: NavSectionId; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'overview', label: 'Executive Overview', icon: LayoutGrid },
  { id: 'api-audit', label: '01. API Capability Audit', icon: Layers },
  { id: 'analytics', label: '02. User Value & Analytics', icon: Terminal },
  { id: 'monorepo', label: '03. Monorepo Structure', icon: FolderTree },
  { id: 'auth', label: '04. Auth & Rate Limits', icon: KeyRound },
  { id: 'schema', label: '05. Sync & SQLite Schema', icon: Database },
  { id: 'contracts', label: '06. Contracts & Roadmap', icon: FileCode2 },
];

const NAV_ITEMS = [...PRIMARY_NAV_ITEMS, ...BLUEPRINT_NAV_ITEMS];

export default function App() {
  const [section, setSection] = useState<NavSectionId>('workbench');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('gateway_theme');
      if (saved === 'light') return false;
      return true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('gateway_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  const activeNav = NAV_ITEMS.find((n) => n.id === section) ?? NAV_ITEMS[0];

  const handleNavigate = (next: NavSectionId) => {
    setSection(next);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleExportBlueprint = () => {
    const markdown = buildBlueprintMarkdown();
    triggerFileDownload('gateway-garmin-personal-api-architecture.md', markdown);
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-[#0B111A] dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Persistent Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[256px] border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1621] flex flex-col transition-transform lg:translate-x-0 lg:static lg:z-auto ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-14 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('workbench')}
            className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            GateWay
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-5 overflow-y-auto" aria-label="Primary navigation">
          <div className="space-y-1">
            <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Telemetry
            </div>
            {PRIMARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.id === section;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-teal-50 text-teal-800 font-medium dark:bg-teal-950/50 dark:text-teal-300'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1">
            <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Architecture Blueprint
            </div>
            {BLUEPRINT_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = item.id === section;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-teal-50 text-teal-800 font-medium dark:bg-teal-950/50 dark:text-teal-300'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          Single-user analytics centered on{' '}
          <span className="font-mono text-slate-700 dark:text-slate-300">personal.connectapi.garmin.com</span>.
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 lg:px-8 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0E1621]/95 backdrop-blur-sm flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline">{section === 'workbench' ? 'Telemetry' : 'Architecture'}</span>
              <span className="hidden sm:inline mx-2 text-slate-300 dark:text-slate-700">/</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportBlueprint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-teal-700 dark:bg-teal-600 text-white hover:bg-teal-800 dark:hover:bg-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Blueprint</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-10 py-8 max-w-[1280px] w-full mx-auto">
          {section === 'overview' && <OverviewView onNavigate={handleNavigate} />}
          {section === 'workbench' && <LiveWorkbenchView />}
          {section === 'api-audit' && <ApiAuditView />}
          {section === 'analytics' && <AnalyticsCatalogView />}
          {section === 'monorepo' && <MonorepoView />}
          {section === 'auth' && <AuthLifecycleView />}
          {section === 'schema' && <SchemaPipelineView />}
          {section === 'contracts' && <ContractsRoadmapView />}
        </main>
      </div>
    </div>
  );
}
