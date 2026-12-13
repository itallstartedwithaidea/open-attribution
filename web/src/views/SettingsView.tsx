import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Save,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import type { SettingsResponse } from "../types";

interface SettingsViewProps {
  onMutated: () => void;
}

export function SettingsView({ onMutated }: SettingsViewProps) {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [openGuides, setOpenGuides] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "info" | "err"; text: string } | null>(null);

  const load = () => {
    setLoading(true);
    api
      .settings()
      .then((res) => {
        setData(res);
        const init: Record<string, string> = {};
        for (const integ of res.integrations) {
          for (const f of integ.fields) {
            init[f.key] = f.value;
          }
        }
        setDrafts(init);
      })
      .catch((err) => {
        setBanner({ type: "err", text: err instanceof Error ? err.message : String(err) });
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (keys: string[]) => {
    setSaving(true);
    setBanner(null);
    try {
      const subset: Record<string, string> = {};
      for (const k of keys) {
        subset[k] = drafts[k] ?? "";
      }
      const res = await api.saveSettings(subset);
      setBanner({
        type: "ok",
        text:
          res.saved_keys.length > 0
            ? `Saved ${res.saved_keys.join(", ")} to local .env file (secrets masked on read).`
            : "No changes to save (masked secrets were left untouched).",
      });
      load();
      onMutated();
    } catch (err) {
      setBanner({ type: "err", text: String(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setBanner(null);
    try {
      const res = await api.runSync();
      if (res.status === "skipped") {
        setBanner({ type: "info", text: res.message || "No live keys configured." });
      } else if (res.status === "error") {
        const errs = Object.entries(res.results || {})
          .filter(([, v]) => v.status === "error")
          .map(([k, v]) => `${k}: ${v.error || "failed"}`)
          .join(" | ");
        setBanner({
          type: "err",
          text: errs ? `Live sync failed — ${errs}` : res.message || "Live sync failed.",
        });
      } else if (res.status === "partial") {
        setBanner({
          type: "info",
          text: "Live sync completed with partial errors. Check connector credentials and retry.",
        });
        onMutated();
      } else {
        setBanner({ type: "ok", text: "Live sync completed and SQL models rebuilt." });
        onMutated();
      }
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSyncing(false);
    }
  };

  const handleResetDemo = async () => {
    setResetting(true);
    setBanner(null);
    try {
      const res = await api.resetDemo();
      setBanner({
        type: "ok",
        text: `Demo dataset re-seeded (${res.orders.toLocaleString()} orders) & SQL models rebuilt.`,
      });
      onMutated();
    } catch (err) {
      setBanner({ type: "err", text: String(err) });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
            <Database className="h-4 w-4 text-emerald-400" />
            Data Warehouse & Live Connector Controls
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            DuckDB file: <code className="font-mono">{data?.database_path || "./data/app.duckdb"}</code> · Mode:{" "}
            <strong className="uppercase">{data?.mode || "demo"}</strong> · Keys saved locally to{" "}
            <code className="font-mono">.env</code> (gitignored, never committed).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Run Live Sync"}
          </button>
          <button
            type="button"
            onClick={handleResetDemo}
            disabled={resetting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#181822] hover:bg-zinc-100 dark:hover:bg-[#20202d] px-3.5 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition-colors disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
            {resetting ? "Seeding..." : "Reset Demo Data"}
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs font-medium ${
            banner.type === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
              : banner.type === "info"
              ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300"
              : "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Integration Cards */}
      {loading && !data ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-56 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] animate-pulse"
            />
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {(data?.integrations || []).map((integ) => {
          const isGuideOpen = !!openGuides[integ.id];
          return (
            <div
              key={integ.id}
              className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-emerald-400" />
                      {integ.name}
                    </h4>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      {integ.description}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      integ.configured
                        ? "bg-emerald-500/15 text-emerald-500"
                        : "bg-zinc-500/15 text-zinc-400"
                    }`}
                  >
                    {integ.configured ? (
                      <>
                        <CheckCircle2 className="h-3 w-3" /> Connected
                      </>
                    ) : (
                      <>
                        <XCircle className="h-3 w-3" /> Not Set
                      </>
                    )}
                  </span>
                </div>

                <div className="mt-4 space-y-3">
                  {integ.fields.map((field) => (
                    <div key={field.key}>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                          {field.label}
                        </label>
                        <code className="text-[10px] font-mono text-zinc-400 dark:text-zinc-500">{field.key}</code>
                      </div>
                      <input
                        type="text"
                        value={drafts[field.key] ?? ""}
                        onChange={(e) =>
                          setDrafts((d) => ({ ...d, [field.key]: e.target.value }))
                        }
                        placeholder={field.placeholder}
                        className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-50 placeholder-zinc-400 dark:placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-zinc-200 dark:border-white/[0.07] space-y-3">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGuides((g) => ({ ...g, [integ.id]: !g[integ.id] }))
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-500 hover:text-emerald-400"
                  >
                    How to get these keys
                    {isGuideOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSave(integ.fields.map((f) => f.key))}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-emerald-600 hover:bg-zinc-800 dark:hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors"
                  >
                    <Save className="h-3.5 w-3.5" /> Save to .env
                  </button>
                </div>

                {isGuideOpen && (
                  <ol className="list-decimal list-inside space-y-1.5 rounded-lg bg-zinc-50 dark:bg-[#0b0b0f] p-3 text-xs text-zinc-600 dark:text-zinc-300 border border-zinc-200/80 dark:border-white/[0.07]">
                    {integ.setup_steps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
