import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, fmtCurrency, fmtNumber, fmtRatio } from "../api";
import { DataTable, type ColumnDef } from "../components/DataTable";
import type {
  AttributionLevel,
  AttributionModel,
  AttributionResponse,
  AttributionRow,
} from "../types";

interface AttributionViewProps {
  startDate: string;
  endDate: string;
  isDark: boolean;
  refreshTick: number;
}

const MODEL_LABELS: Record<AttributionModel, { label: string; desc: string }> = {
  last_click: {
    label: "Last Click",
    desc: "100% credit to the final touchpoint before purchase",
  },
  first_click: {
    label: "First Click",
    desc: "100% credit to the first discovery touchpoint (30d window)",
  },
  linear: {
    label: "Linear",
    desc: "Equal credit distributed across every touchpoint in the journey",
  },
  last_non_direct: {
    label: "Last Non-Direct",
    desc: "100% credit to the last marketing touch (ignores direct type-in)",
  },
};

const CHANNEL_BADGE: Record<string, string> = {
  meta: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  google: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  tiktok: "bg-pink-500/15 text-pink-400 border-pink-500/30",
  email: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  organic: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
  direct: "bg-zinc-500/15 text-zinc-400 border-zinc-500/30",
  referral: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
};

export function AttributionView({
  startDate,
  endDate,
  isDark,
  refreshTick,
}: AttributionViewProps) {
  const [model, setModel] = useState<AttributionModel>("last_click");
  const [level, setLevel] = useState<AttributionLevel>("channel");
  const [data, setData] = useState<AttributionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .attribution(startDate, endDate, model, level)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [startDate, endDate, model, level, refreshTick]);

  const axisColor = isDark ? "#71717a" : "#71717a";
  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "#e4e4e7";
  const tooltipStyle = {
    backgroundColor: isDark ? "#121218" : "#ffffff",
    borderColor: isDark ? "rgba(255,255,255,0.12)" : "#e4e4e7",
    borderRadius: "10px",
    fontSize: "12px",
    color: isDark ? "#fafafa" : "#18181b",
  };

  const chartData = (data?.rows || [])
    .filter((r) => r.spend > 0)
    .map((r) => ({
      name: level === "channel" ? r.channel.toUpperCase() : r.name.replace(/^[A-Z]+ \|\s*/, ""),
      "First-Party Attributed ROAS": r.attributed_roas ?? 0,
      "Platform-Reported ROAS": r.platform_roas ?? 0,
    }));

  const totals = data?.totals;

  const columns: ColumnDef<AttributionRow>[] = [
    {
      key: "name",
      header: level === "channel" ? "Channel" : "Campaign",
      render: (r) => (
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
              CHANNEL_BADGE[r.channel] || CHANNEL_BADGE.direct
            }`}
          >
            {r.channel}
          </span>
          {level === "campaign" && (
            <span className="font-medium text-zinc-900 dark:text-zinc-50">{r.name}</span>
          )}
        </div>
      ),
      footer: "Total",
    },
    {
      key: "spend",
      header: "Ad Spend",
      align: "right",
      render: (r) => (r.spend > 0 ? fmtCurrency(r.spend) : "—"),
      footer: totals ? fmtCurrency(totals.spend) : "",
    },
    {
      key: "attributed_orders",
      header: "Attr. Orders",
      align: "right",
      render: (r) => fmtNumber(r.attributed_orders, 1),
      footer: totals ? fmtNumber(totals.attributed_orders, 1) : "",
    },
    {
      key: "attributed_revenue",
      header: "Attr. Revenue",
      align: "right",
      render: (r) => (
        <span className="font-semibold text-zinc-900 dark:text-zinc-50">
          {fmtCurrency(r.attributed_revenue)}
        </span>
      ),
      footer: totals ? fmtCurrency(totals.attributed_revenue) : "",
    },
    {
      key: "attributed_roas",
      header: "Attr. ROAS",
      align: "right",
      sortValue: (r) => r.attributed_roas ?? -1,
      render: (r) =>
        r.attributed_roas !== null ? (
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            {fmtRatio(r.attributed_roas)}
          </span>
        ) : (
          "—"
        ),
      footer: totals ? fmtRatio(totals.blended_attributed_roas) : "",
    },
    {
      key: "attributed_nc_roas",
      header: "NC-ROAS",
      align: "right",
      sortValue: (r) => r.attributed_nc_roas ?? -1,
      render: (r) => fmtRatio(r.attributed_nc_roas),
    },
    {
      key: "attributed_cpa",
      header: "Attr. CPA",
      align: "right",
      sortValue: (r) => r.attributed_cpa ?? -1,
      render: (r) => (r.attributed_cpa !== null ? fmtCurrency(r.attributed_cpa) : "—"),
    },
    {
      key: "platform_conversions",
      header: "Plat. Conv.",
      align: "right",
      render: (r) => (r.platform_conversions > 0 ? fmtNumber(r.platform_conversions, 1) : "—"),
      footer: totals ? fmtNumber(totals.platform_conversions, 1) : "",
    },
    {
      key: "platform_revenue",
      header: "Plat. Revenue",
      align: "right",
      render: (r) => (r.platform_revenue > 0 ? fmtCurrency(r.platform_revenue) : "—"),
      footer: totals ? fmtCurrency(totals.platform_revenue) : "",
    },
    {
      key: "platform_roas",
      header: "Plat. ROAS",
      align: "right",
      sortValue: (r) => r.platform_roas ?? -1,
      render: (r) =>
        r.platform_roas !== null ? (
          <span className="text-amber-600 dark:text-amber-400 font-medium">
            {fmtRatio(r.platform_roas)}
          </span>
        ) : (
          "—"
        ),
      footer: totals ? fmtRatio(totals.blended_platform_roas) : "",
    },
    {
      key: "platform_variance_pct",
      header: "Platform Over-Report",
      align: "right",
      sortValue: (r) => r.platform_variance_pct ?? -999,
      render: (r) =>
        r.platform_variance_pct !== null ? (
          <span
            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
              r.platform_variance_pct > 20
                ? "bg-rose-500/15 text-rose-500"
                : r.platform_variance_pct > 0
                ? "bg-amber-500/15 text-amber-500"
                : "bg-emerald-500/15 text-emerald-500"
            }`}
          >
            {r.platform_variance_pct >= 0 ? "+" : ""}
            {r.platform_variance_pct.toFixed(1)}%
          </span>
        ) : (
          "—"
        ),
    },
  ];

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-300">
          Failed to load attribution data: {error}
        </div>
      )}
      {/* Model Selector Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-4 shadow-sm dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
            {(Object.keys(MODEL_LABELS) as AttributionModel[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModel(m)}
                className={`rounded-lg border px-3 py-2 text-left transition-all ${
                  model === m
                    ? "border-emerald-500/70 bg-emerald-500/10 text-zinc-900 dark:text-zinc-50"
                    : "border-zinc-200 dark:border-white/[0.07] hover:border-zinc-300 dark:hover:border-white/[0.15] text-zinc-600 dark:text-zinc-300"
                }`}
              >
                <div className="text-xs font-semibold">{MODEL_LABELS[m].label}</div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-1">
                  {MODEL_LABELS[m].desc}
                </div>
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-100 dark:bg-[#0b0b0f] p-0.5">
            {(["channel", "campaign"] as AttributionLevel[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevel(lvl)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  level === lvl
                    ? "bg-white dark:bg-[#1e1e2a] text-zinc-900 dark:text-zinc-50 shadow-sm"
                    : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Attributed vs Platform-Reported ROAS Chart */}
      <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              First-Party Attributed ROAS vs Platform-Reported ROAS ({MODEL_LABELS[model].label})
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Transparent SQL click-stitching compared side-by-side against ad platform self-reported revenue
            </p>
          </div>
          {totals && (
            <div className="flex items-center gap-4 text-xs tabular-nums">
              <span className="text-zinc-500 dark:text-zinc-400">
                Blended Attr. ROAS:{" "}
                <strong className="text-emerald-500">{fmtRatio(totals.blended_attributed_roas)}</strong>
              </span>
              <span className="text-zinc-500 dark:text-zinc-400">
                Platform Claimed:{" "}
                <strong className="text-amber-500">{fmtRatio(totals.blended_platform_roas)}</strong>
              </span>
            </div>
          )}
        </div>
        <div className="h-64 w-full">
          {chartData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
              {loading ? "Loading attribution chart..." : "No paid channel spend in selected date range."}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11 }}
                  tickFormatter={(v: number) => `${v.toFixed(1)}x`}
                  axisLine={false}
                  tickLine={false}
                  width={42}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val: number, name: string) => [`${val.toFixed(2)}x`, name]}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  dataKey="First-Party Attributed ROAS"
                  fill="#0B1220"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={42}
                />
                <Bar
                  dataKey="Platform-Reported ROAS"
                  fill="#f59e0b"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={42}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Attribution Table */}
      <DataTable
        title={`${level === "channel" ? "Channel" : "Campaign"} Attribution Table — ${MODEL_LABELS[model].label}`}
        subtitle="Stitched from first-party /pixel.js sessions (30d lookback) + order UTMs/click IDs"
        rows={data?.rows || []}
        columns={columns}
        rowKey={(r) => `${r.channel}_${r.name}`}
        searchPlaceholder={`Search ${level}s...`}
        searchText={(r) => `${r.channel} ${r.name}`}
        defaultSortKey="spend"
        defaultSortDir="desc"
        exportHref={api.attributionExportUrl(startDate, endDate, model, level)}
        emptyMessage={loading ? "Computing attribution..." : "No attribution data in range."}
      />
    </div>
  );
}
