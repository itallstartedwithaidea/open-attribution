import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Calendar,
  DollarSign,
  GitBranch,
  Image,
  Layers,
  Moon,
  Radio,
  Settings,
  Sun,
  Users,
} from "lucide-react";
import { api } from "./api";
import type { HealthResponse, SummaryResponse } from "./types";
import { AttributionView } from "./views/AttributionView";
import { CapiView } from "./views/CapiView";
import { CogsView } from "./views/CogsView";
import { CohortsView } from "./views/CohortsView";
import { CreativesView } from "./views/CreativesView";
import { PnlView } from "./views/PnlView";
import { SettingsView } from "./views/SettingsView";
import { SummaryView } from "./views/SummaryView";

type TabId = "summary" | "pnl" | "attribution" | "creatives" | "cohorts" | "capi" | "cogs" | "settings";
type PresetId = "7d" | "14d" | "30d" | "90d" | "180d" | "mtd" | "custom";

const THEME_STORAGE_KEY = "oa_theme_v1";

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
  { id: "summary", label: "Overview", icon: BarChart3 },
  { id: "pnl", label: "Profit & Loss", icon: DollarSign },
  { id: "attribution", label: "Attribution", icon: GitBranch },
  { id: "creatives", label: "Creatives", icon: Image },
  { id: "cohorts", label: "Cohorts & LTV", icon: Users },
  { id: "capi", label: "Pixel & CAPI", icon: Radio },
  { id: "cogs", label: "Unit Costs", icon: Layers },
  { id: "settings", label: "Settings", icon: Settings },
];

const PRESETS: Array<{ id: PresetId; label: string }> = [
  { id: "7d", label: "7D" },
  { id: "30d", label: "30D" },
  { id: "90d", label: "90D" },
  { id: "180d", label: "180D" },
  { id: "mtd", label: "MTD" },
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
  const showDateFilter = tab === "summary" || tab === "pnl" || tab === "attribution" || tab === "creatives";

  const fmtRange = (s: string, e: string) => {
    if (!s || !e) return "—";
    const f = (iso: string) =>
      new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
    return `${f(s)} – ${f(e)}`;
  };

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === tab)?.label ?? "Overview";

  return (
    <div className="min-h-screen flex bg-[#f8f9fb] text-[#0b1220] dark:bg-[#0d0e11] dark:text-[#e8eaed]">
      {/* Compact OmniOS Matte Charcoal Sidebar */}
      <aside className="hidden md:flex sticky top-0 h-screen self-start w-56 shrink-0 flex-col border-r border-[#e5e7eb] bg-white dark:border-[#22252d] dark:bg-[#0a0b0e]">
        {/* Brand Header */}
        <div className="flex h-14 items-center gap-2.5 border-b border-[#e5e7eb] px-4 dark:border-[#22252d]">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#d1d5db] bg-[#0d0e11] text-[11px] font-bold tracking-tight dark:border-[#22252d] dark:bg-[#14161b]">
            <span className="text-white">O</span>
            <span className="text-[#38bdf8]">A</span>
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold tracking-tight text-[#0b1220] dark:text-white">
              Open Attribution
            </div>
            <div className="truncate text-[10px] font-mono uppercase tracking-[0.1em] text-[#6b7280] dark:text-[#6f7787]">
              Profit Terminal
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-0.5 px-2.5 py-3">
          {NAV_ITEMS.map((item) => {
            const active = tab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[12.5px] font-medium transition-colors ${
                  active
                    ? "bg-[#f1f5f9] text-[#0b1220] dark:bg-[#1b1e26] dark:text-white"
                    : "text-[#525d73] hover:bg-[#f8fafc] hover:text-[#0b1220] dark:text-[#8b93a7] dark:hover:bg-[#14161b] dark:hover:text-[#e8eaed]"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1.5 left-0 top-1.5 w-[2px] rounded-r bg-[#38bdf8]"
                  />
                )}
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? "text-[#38bdf8]" : "text-[#8792a2] dark:text-[#646d80]"
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Compact Status Footer */}
        <div className="border-t border-[#e5e7eb] px-3.5 py-3 dark:border-[#22252d]">
          <div className="mb-2.5 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-[#6b7280] dark:text-[#6f7787]">Warehouse</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isDemo ? "bg-amber-400" : "bg-[#22c55e]"
                  }`}
                />
                <span className={isDemo ? "text-amber-500 dark:text-amber-400" : "text-[#22c55e]"}>
                  {isDemo ? "Demo" : "Live"}
                </span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6b7280] dark:text-[#6f7787]">Orders</span>
              <span className="font-mono text-[#0b1220] tabular-nums dark:text-[#c7cdd9]">
                {health?.counts.orders.toLocaleString() ?? "—"}
              </span>
            </div>
          </div>

          <a
            href="https://ai-commerce-community.up.railway.app"
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between rounded-md border border-[#e5e7eb] bg-[#f8f9fb] px-2.5 py-1.5 text-[11px] font-medium text-[#425466] transition hover:border-[#38bdf8]/50 hover:text-[#0b1220] dark:border-[#22252d] dark:bg-[#14161b] dark:text-[#9ca3b4] dark:hover:border-[#38bdf8]/50 dark:hover:text-[#38bdf8]"
          >
            <span className="truncate">AI Commerce</span>
            <ArrowUpRight className="h-3 w-3 shrink-0" />
          </a>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Command Bar */}
        <header className="sticky top-0 z-30 border-b border-[#e5e7eb] bg-white/95 backdrop-blur dark:border-[#22252d] dark:bg-[#0d0e11]/95">
          <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-2 lg:px-6">
            <div className="flex items-center gap-3 min-w-0">
              {/* Mobile brand + selector */}
              <div className="flex items-center gap-2 md:hidden">
                <div className="flex h-6 w-6 items-center justify-center rounded border border-[#22252d] bg-[#14161b] text-[10px] font-bold">
                  <span className="text-white">O</span>
                  <span className="text-[#38bdf8]">A</span>
                </div>
                <select
                  aria-label="Navigate view"
                  value={tab}
                  onChange={(e) => setTab(e.target.value as TabId)}
                  className="rounded-md border border-[#e5e7eb] bg-white px-2 py-1 text-xs font-medium dark:border-[#22252d] dark:bg-[#14161b] dark:text-white"
                >
                  {NAV_ITEMS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="hidden md:flex items-center gap-2.5 min-w-0">
                <h1 className="text-[14px] font-semibold tracking-tight text-[#0b1220] dark:text-white">
                  {currentNavLabel}
                </h1>
                <span className="text-[#d1d5db] dark:text-[#2a2e39]">/</span>
                <span className="inline-flex items-center gap-1.5 text-[12px] font-mono text-[#6b7280] tabular-nums dark:text-[#7c8497]">
                  <Activity className="h-3 w-3 text-[#22c55e]" />
                  {fmtRange(startDate, endDate)}
                </span>
                {isDemo && (
                  <span className="hidden xl:inline-flex items-center gap-1 rounded border border-[#22252d] bg-[#14161b] px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-amber-400">
                    {health?.brand_name || "Sample Brand"} · Demo
                  </span>
                )}
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {showDateFilter && (
                <>
                  <div className="inline-flex rounded-md border border-[#e5e7eb] bg-[#f8f9fb] p-0.5 dark:border-[#22252d] dark:bg-[#14161b]">
                    {PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p.id)}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors ${
                          preset === p.id
                            ? "bg-[#38bdf8] font-semibold text-[#0a0b0e]"
                            : "text-[#525d73] hover:text-[#0b1220] dark:text-[#8b93a7] dark:hover:text-white"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <label className="hidden items-center gap-1.5 rounded-md border border-[#e5e7eb] bg-white px-2.5 py-1 text-[11px] font-mono text-[#525d73] xl:flex dark:border-[#22252d] dark:bg-[#14161b] dark:text-[#9ca3b4]">
                    <Calendar className="h-3 w-3 text-[#38bdf8]" />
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
                      className="bg-transparent tabular-nums focus:outline-none"
                    />
                    <span className="text-[#6b7280]">→</span>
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
                      className="bg-transparent tabular-nums focus:outline-none"
                    />
                  </label>
                </>
              )}

              <button
                type="button"
                onClick={() => setTab("settings")}
                className="hidden sm:inline-flex items-center rounded-md bg-[#38bdf8] px-3 py-1.5 text-[12px] font-semibold text-[#0a0b0e] transition hover:bg-[#7dd3fc]"
              >
                {isDemo ? "Connect store" : "Sync now"}
              </button>

              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                title={isDark ? "Switch to light mode" : "Switch to dark mode"}
                aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#e5e7eb] bg-white text-[#525d73] transition hover:border-[#38bdf8]/50 hover:text-[#0b1220] dark:border-[#22252d] dark:bg-[#14161b] dark:text-[#9ca3b4] dark:hover:border-[#38bdf8]/50 dark:hover:text-[#38bdf8]"
              >
                {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </header>

        {/* Active View Content */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 lg:px-6">
          {healthError && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-[12.5px] text-red-400">
              <span>Unable to reach the API: {healthError}</span>
              <button
                type="button"
                onClick={triggerRefresh}
                className="font-medium underline underline-offset-2 hover:text-red-300"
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
              startDate={startDate}
              endDate={endDate}
              refreshTick={refreshTick}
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
          {tab === "creatives" && startDate && endDate && (
            <CreativesView startDate={startDate} endDate={endDate} refreshTick={refreshTick} isDark={isDark} />
          )}
          {tab === "cohorts" && <CohortsView isDark={isDark} refreshTick={refreshTick} />}
          {tab === "capi" && <CapiView refreshTick={refreshTick} />}
          {tab === "cogs" && <CogsView onMutated={triggerRefresh} />}
          {tab === "settings" && <SettingsView onMutated={triggerRefresh} />}
        </main>

        {/* Matte Footer */}
        <footer className="border-t border-[#e5e7eb] px-4 py-3 text-[11px] text-[#6b7280] dark:border-[#22252d] dark:text-[#6f7787] lg:px-6">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <span>Open Attribution · Self-hosted DuckDB warehouse · $0/mo open source</span>
            <a
              href="https://ai-commerce-community.up.railway.app"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#38bdf8] hover:underline"
            >
              AI Commerce Community <ArrowUpRight className="h-3 w-3" />
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
}
