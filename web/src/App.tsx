import { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Calculator,
  Calendar,
  GitBranch,
  Layers,
  Moon,
  Radio,
  Settings,
  Sparkles,
  Sun,
  TableProperties,
} from "lucide-react";
import { api } from "./api";
import type { HealthResponse, SummaryResponse } from "./types";
import { AttributionView } from "./views/AttributionView";
import { CapiView } from "./views/CapiView";
import { CogsView } from "./views/CogsView";
import { CohortsView } from "./views/CohortsView";
import { PnlView } from "./views/PnlView";
import { SettingsView } from "./views/SettingsView";
import { SummaryView } from "./views/SummaryView";

type TabId = "summary" | "pnl" | "attribution" | "cohorts" | "capi" | "cogs" | "settings";
type PresetId = "7d" | "14d" | "30d" | "90d" | "180d" | "mtd" | "custom";

const THEME_STORAGE_KEY = "ftw_theme";

function getInitialDark(): boolean {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light") return false;
    if (saved === "dark") return true;
  } catch {
    // ignore storage errors
  }
  return true;
}

function shiftDate(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof BarChart3 }> = [
  { id: "summary", label: "Summary", icon: BarChart3 },
  { id: "pnl", label: "Profit & Loss", icon: TableProperties },
  { id: "attribution", label: "Attribution", icon: GitBranch },
  { id: "cohorts", label: "Cohorts & LTV", icon: Layers },
  { id: "capi", label: "Pixel & CAPI", icon: Radio },
  { id: "cogs", label: "COGS & Costs", icon: Calculator },
  { id: "settings", label: "Settings", icon: Settings },
];

export default function App() {
  const [tab, setTab] = useState<TabId>("summary");
  const [isDark, setIsDark] = useState<boolean>(getInitialDark);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [preset, setPreset] = useState<PresetId>("30d");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [refreshTick, setRefreshTick] = useState(0);

  // Sync Tailwind dark class on <html> and persist preference in localStorage
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Initial health & date bounds load
  useEffect(() => {
    let active = true;
    setHealthError(null);
    api
      .health()
      .then((h) => {
        if (!active) return;
        setHealth(h);
        const maxDt = h.date_bounds.max_date;
        const minDt = h.date_bounds.min_date;
        if (maxDt && !endDate) {
          const s = shiftDate(maxDt, -29);
          setEndDate(maxDt);
          setStartDate(minDt && s < minDt ? minDt : s);
        }
      })
      .catch((err) => {
        if (active) setHealthError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  // Load summary whenever date range or refresh changes
  useEffect(() => {
    if (!startDate || !endDate) return;
    let active = true;
    setSummaryLoading(true);
    setSummaryError(null);
    api
      .summary(startDate, endDate)
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch((err) => {
        if (active) setSummaryError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setSummaryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [startDate, endDate, refreshTick]);

  const applyPreset = (p: PresetId) => {
    setPreset(p);
    const maxDt = health?.date_bounds.max_date || endDate;
    const minDt = health?.date_bounds.min_date;
    if (!maxDt || p === "custom") return;

    let s = maxDt;
    if (p === "7d") s = shiftDate(maxDt, -6);
    else if (p === "14d") s = shiftDate(maxDt, -13);
    else if (p === "30d") s = shiftDate(maxDt, -29);
    else if (p === "90d") s = shiftDate(maxDt, -89);
    else if (p === "180d") s = shiftDate(maxDt, -179);
    else if (p === "mtd") s = `${maxDt.slice(0, 7)}-01`;

    if (minDt && s < minDt) s = minDt;
    setStartDate(s);
    setEndDate(maxDt);
  };

  const triggerRefresh = () => setRefreshTick((t) => t + 1);
  const isDemo = (health?.mode || summary?.mode || "demo") === "demo";
  const showDateFilter = tab === "summary" || tab === "pnl" || tab === "attribution";

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#fafafa] dark:bg-transparent text-zinc-900 dark:text-zinc-100">
      {/* Sidebar */}
      <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-zinc-200 dark:border-white/[0.07] bg-white dark:bg-[#0a0b12]/80 dark:backdrop-blur-xl flex flex-col">
        <div className="px-4 py-4 border-b border-zinc-200 dark:border-white/[0.07]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-lg shadow-violet-500/25 ring-1 ring-white/15">
              <Activity className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-900 dark:text-white leading-none">
                AI COMMERCE
              </div>
              <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mt-1 truncate">
                Open Attribution
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-500/25">
              $0/MO OPEN SOURCE
            </span>
            {isDemo && (
              <span className="inline-flex items-center rounded-md ring-1 ring-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                DEMO DATA
              </span>
            )}
          </div>
        </div>

        <nav className="flex md:flex-col overflow-x-auto md:overflow-visible gap-1 p-2.5 flex-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-all ${
                  active
                    ? "bg-gradient-to-r from-violet-500/20 to-indigo-500/10 text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/30 shadow-sm"
                    : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.04] hover:text-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="hidden md:block p-3.5 border-t border-zinc-200 dark:border-white/[0.07] text-[11px] text-zinc-500 dark:text-zinc-400 space-y-1.5">
          <div className="flex items-center justify-between">
            <span>Warehouse</span>
            <span className="font-mono text-zinc-700 dark:text-zinc-300">DuckDB</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Orders Loaded</span>
            <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
              {health?.counts.orders.toLocaleString() ?? "—"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Pixel Events</span>
            <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
              {health?.counts.pixel_events.toLocaleString() ?? "—"}
            </span>
          </div>
          <div className="pt-2.5 mt-2 border-t border-zinc-200 dark:border-white/[0.06] space-y-2">
            <a
              href="https://ai-commerce-community.up.railway.app"
              target="_blank"
              rel="noreferrer"
              className="block rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-2 text-[11px] hover:bg-indigo-500/15 transition-colors"
            >
              <div className="font-semibold text-indigo-600 dark:text-indigo-300">
                AI Commerce Community →
              </div>
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                Free open-source ecom tools & AI ad workflows
              </div>
            </a>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Demo Data Banner */}
        {isDemo && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-950">
                <Sparkles className="h-3 w-3" /> DEMO DATA
              </span>
              <span>
                Running on seeded 180-day DTC brand data (<strong>Aurelia Fine Jewelry & Beauty</strong>). Connect Shopify & ad platform keys in Settings to go live.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTab("settings")}
              className="font-semibold text-amber-700 dark:text-amber-200 underline underline-offset-2 hover:opacity-80"
            >
              Connect Live Keys →
            </button>
          </div>
        )}

        {/* Header Bar */}
        <header className="sticky top-0 z-20 border-b border-zinc-200 dark:border-white/[0.07] bg-white/90 dark:bg-[#06070c]/80 backdrop-blur-xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {NAV_ITEMS.find((n) => n.id === tab)?.label}
                </h1>
                {isDemo && (
                  <span className="sm:hidden inline-flex items-center rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-500">
                    DEMO DATA
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {health?.brand_name || "Self-hosted DTC Profit, MER & Attribution"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {showDateFilter && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-100 dark:bg-[#121218] p-0.5">
                  {(
                    [
                      { id: "7d", label: "7D" },
                      { id: "14d", label: "14D" },
                      { id: "30d", label: "30D" },
                      { id: "90d", label: "90D" },
                      { id: "180d", label: "180D" },
                      { id: "mtd", label: "MTD" },
                    ] as Array<{ id: PresetId; label: string }>
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                        preset === p.id
                          ? "bg-white dark:bg-[#1e1e2a] text-zinc-900 dark:text-zinc-50 shadow-sm"
                          : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="hidden sm:flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] px-2 py-1 text-xs">
                  <Calendar className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
                  <input
                    type="date"
                    aria-label="Start date"
                    value={startDate}
                    max={endDate || undefined}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setPreset("custom");
                      setStartDate(val);
                      if (endDate && val > endDate) setEndDate(val);
                    }}
                    className="bg-transparent text-xs text-zinc-700 dark:text-zinc-200 focus:outline-none"
                  />
                  <span className="text-zinc-400 dark:text-zinc-600">–</span>
                  <input
                    type="date"
                    aria-label="End date"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setPreset("custom");
                      setEndDate(val);
                      if (startDate && val < startDate) setStartDate(val);
                    }}
                    className="bg-transparent text-xs text-zinc-700 dark:text-zinc-200 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              title={isDark ? "Switch to light mode" : "Switch to dark mode"}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#1b1b24] transition-colors"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Active View */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {healthError && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-300">
              <span>Unable to reach backend API: {healthError}</span>
              <button
                type="button"
                onClick={triggerRefresh}
                className="font-semibold underline underline-offset-2 hover:opacity-80"
              >
                Retry
              </button>
            </div>
          )}
          {tab === "summary" && (
            <SummaryView
              data={summary}
              loading={summaryLoading}
              error={summaryError}
              onRetry={triggerRefresh}
              isDark={isDark}
            />
          )}
          {tab === "pnl" && startDate && endDate && (
            <PnlView startDate={startDate} endDate={endDate} refreshTick={refreshTick} />
          )}
          {tab === "attribution" && startDate && endDate && (
            <AttributionView
              startDate={startDate}
              endDate={endDate}
              isDark={isDark}
              refreshTick={refreshTick}
            />
          )}
          {tab === "cohorts" && <CohortsView isDark={isDark} refreshTick={refreshTick} />}
          {tab === "capi" && <CapiView refreshTick={refreshTick} />}
          {tab === "cogs" && <CogsView onMutated={triggerRefresh} />}
          {tab === "settings" && <SettingsView onMutated={triggerRefresh} />}
        </main>

        {/* Mobile / Compact Footer CTA */}
        <footer className="md:hidden border-t border-zinc-200 dark:border-white/[0.07] bg-white dark:bg-[#0f0f15] px-4 py-3 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span>Open Attribution · Self-Hosted</span>
          <a
            href="https://ai-commerce-community.up.railway.app"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            AI Commerce Community →
          </a>
        </footer>
      </div>
    </div>
  );
}
