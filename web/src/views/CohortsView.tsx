import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, fmtCurrency, fmtNumber, fmtPct, fmtRatio } from "../api";
import { DataTable, type ColumnDef } from "../components/DataTable";
import { KpiCard } from "../components/KpiCard";
import type { CohortRow, CohortsResponse } from "../types";

interface CohortsViewProps {
  isDark: boolean;
  refreshTick: number;
}

const LINE_COLORS = ["#0B1220", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#425466", "#f43f5e"];

export function CohortsView({ isDark, refreshTick }: CohortsViewProps) {
  const [data, setData] = useState<CohortsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .cohorts()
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
  }, [refreshTick]);

  const axisColor = isDark ? "#71717a" : "#71717a";
  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "#e4e4e7";
  const tooltipStyle = {
    backgroundColor: isDark ? "#121218" : "#ffffff",
    borderColor: isDark ? "rgba(255,255,255,0.12)" : "#e4e4e7",
    borderRadius: "10px",
    fontSize: "12px",
    color: isDark ? "#fafafa" : "#18181b",
  };

  const rows = data?.rows || [];
  const summary = data?.summary;

  // Build LTV curve points: Day 0, Day 30, Day 60, Day 90, Day 180
  const milestones = [
    { key: "ltv_d0" as const, label: "Day 0" },
    { key: "ltv_30d" as const, label: "Day 30" },
    { key: "ltv_60d" as const, label: "Day 60" },
    { key: "ltv_90d" as const, label: "Day 90" },
    { key: "ltv_180d" as const, label: "Day 180" },
  ];

  const curveData = milestones.map((m) => {
    const pt: Record<string, string | number | null> = { milestone: m.label };
    for (const r of rows) {
      pt[r.cohort_month] = r[m.key];
    }
    return pt;
  });

  const maxLtv = Math.max(...rows.map((r) => r.ltv_total || 0), 1);

  const ltvHeatCell = (val: number | null) => {
    if (val === null || val === undefined) {
      return <span className="text-zinc-400 dark:text-zinc-600">—</span>;
    }
    const ratio = Math.min(1, val / maxLtv);
    const bg =
      ratio > 0.85
        ? "bg-emerald-500/25 text-emerald-700 dark:text-emerald-300"
        : ratio > 0.72
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
        : ratio > 0.58
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
        : "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300";
    return (
      <span className={`inline-block rounded px-2 py-0.5 font-medium ${bg}`}>
        {fmtCurrency(val)}
      </span>
    );
  };

  const columns: ColumnDef<CohortRow>[] = [
    {
      key: "cohort_month",
      header: "Cohort Month",
      render: (r) => <span className="font-semibold text-zinc-900 dark:text-zinc-50">{r.cohort_month}</span>,
    },
    {
      key: "cohort_size",
      header: "New Customers",
      align: "right",
      render: (r) => fmtNumber(r.cohort_size),
    },
    {
      key: "cohort_cac",
      header: "Initial CAC",
      align: "right",
      render: (r) => fmtCurrency(r.cohort_cac),
    },
    {
      key: "ltv_d0",
      header: "Day 0 AOV",
      align: "right",
      render: (r) => fmtCurrency(r.ltv_d0),
    },
    {
      key: "ltv_30d",
      header: "30d LTV",
      align: "right",
      render: (r) => ltvHeatCell(r.ltv_30d),
    },
    {
      key: "ltv_60d",
      header: "60d LTV",
      align: "right",
      sortValue: (r) => r.ltv_60d ?? -1,
      render: (r) => ltvHeatCell(r.ltv_60d),
    },
    {
      key: "ltv_90d",
      header: "90d LTV",
      align: "right",
      sortValue: (r) => r.ltv_90d ?? -1,
      render: (r) => ltvHeatCell(r.ltv_90d),
    },
    {
      key: "ltv_180d",
      header: "180d LTV",
      align: "right",
      sortValue: (r) => r.ltv_180d ?? -1,
      render: (r) => ltvHeatCell(r.ltv_180d),
    },
    {
      key: "ltv_total",
      header: "Cumulative LTV",
      align: "right",
      render: (r) => <span className="font-semibold text-zinc-900 dark:text-zinc-50">{fmtCurrency(r.ltv_total)}</span>,
    },
    {
      key: "ltv_cac_ratio",
      header: "LTV : CAC",
      align: "right",
      render: (r) => (
        <span
          className={`font-semibold ${
            r.ltv_cac_ratio >= 3
              ? "text-emerald-500"
              : r.ltv_cac_ratio >= 2
              ? "text-emerald-400"
              : "text-amber-500"
          }`}
        >
          {fmtRatio(r.ltv_cac_ratio)}
        </span>
      ),
    },
    {
      key: "repeat_rate_pct",
      header: "Repeat Rate",
      align: "right",
      render: (r) => fmtPct(r.repeat_rate_pct),
    },
    {
      key: "cumulative_revenue",
      header: "Cohort Rev",
      align: "right",
      render: (r) => fmtCurrency(r.cumulative_revenue),
    },
  ];

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-300">
          Failed to load cohort LTV data: {error}
        </div>
      )}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <KpiCard
            label="Acquired Customers"
            value={fmtNumber(summary.total_acquired_customers)}
            sublabel="Across all tracked cohorts"
          />
          <KpiCard
            label="Weighted Avg CAC"
            value={fmtCurrency(summary.weighted_cac)}
            sublabel="Blended new-customer cost"
          />
          <KpiCard
            label="30-Day LTV"
            value={fmtCurrency(summary.weighted_ltv_30d)}
            sublabel={`Payback ${fmtRatio(summary.weighted_cac > 0 ? summary.weighted_ltv_30d / summary.weighted_cac : 0)}`}
          />
          <KpiCard
            label="90-Day LTV"
            value={fmtCurrency(summary.weighted_ltv_90d)}
            sublabel={
              summary.weighted_ltv_180d
                ? `180-Day LTV: ${fmtCurrency(summary.weighted_ltv_180d)}`
                : "Matured cohorts only"
            }
          />
          <KpiCard
            label="Blended LTV : CAC"
            value={fmtRatio(summary.ltv_cac_ratio)}
            sublabel={`Cumul. LTV ${fmtCurrency(summary.weighted_ltv_total)}`}
            accent={summary.ltv_cac_ratio >= 3 ? "emerald" : "indigo"}
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Multi-cohort LTV Curves */}
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            Cumulative LTV Progression by Cohort Month
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
            Net revenue per acquired customer from Day 0 through Day 180
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curveData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="milestone" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11 }}
                  tickFormatter={(v: number) => `$${v}`}
                  axisLine={false}
                  tickLine={false}
                  width={46}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val: number, name: string) => [fmtCurrency(val), name]}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                {rows.map((r, idx) => (
                  <Line
                    key={r.cohort_month}
                    type="monotone"
                    dataKey={r.cohort_month}
                    name={r.cohort_month}
                    stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* LTV:CAC Payback Bar Chart */}
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            Cohort LTV : CAC Ratio (Target ≥ 3.0x)
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
            Cumulative LTV divided by acquisition month blended CAC
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="cohort_month" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11 }}
                  tickFormatter={(v: number) => `${v}x`}
                  axisLine={false}
                  tickLine={false}
                  width={38}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val: number, name: string) => [`${val.toFixed(2)}x`, name]}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <ReferenceLine y={3} stroke="#10b981" strokeDasharray="4 4" label={{ value: "3.0x Target", fill: "#10b981", fontSize: 10, position: "insideTopRight" }} />
                <Bar dataKey="ltv_cac_30d" name="30d LTV:CAC" fill="#0B1220" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="ltv_cac_ratio" name="Cumulative LTV:CAC" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <DataTable
        title="Monthly First-Order Cohort LTV Matrix"
        subtitle="Computed by models/05_cohort_ltv.sql — immature time windows display — until elapsed"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.cohort_month}
        searchPlaceholder="Filter cohort month..."
        searchText={(r) => r.cohort_month}
        defaultSortKey="cohort_month"
        defaultSortDir="asc"
        exportHref={api.cohortsExportUrl()}
        emptyMessage={loading ? "Loading cohorts..." : "No cohorts available."}
      />
    </div>
  );
}
