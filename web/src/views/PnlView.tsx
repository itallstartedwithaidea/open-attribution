import { useEffect, useState } from "react";
import { api, fmtCurrency, fmtNumber, fmtPct, fmtRatio } from "../api";
import { DataTable, type ColumnDef } from "../components/DataTable";
import type { PnlGranularity, PnlResponse, PnlRow } from "../types";

interface PnlViewProps {
  startDate: string;
  endDate: string;
  refreshTick: number;
}

export function PnlView({ startDate, endDate, refreshTick }: PnlViewProps) {
  const [granularity, setGranularity] = useState<PnlGranularity>("day");
  const [data, setData] = useState<PnlResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .pnl(startDate, endDate, granularity)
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
  }, [startDate, endDate, granularity, refreshTick]);

  const totals = data?.totals;

  const columns: ColumnDef<PnlRow>[] = [
    {
      key: "period",
      header: granularity === "day" ? "Date" : granularity === "week" ? "Week Of" : "Month",
      render: (r) => <span className="font-medium text-zinc-900 dark:text-zinc-50">{r.period}</span>,
      footer: "Total",
    },
    {
      key: "orders",
      header: "Orders",
      align: "right",
      render: (r) => fmtNumber(r.orders),
      footer: totals ? fmtNumber(totals.orders) : "",
    },
    {
      key: "gross_revenue",
      header: "Gross Rev",
      align: "right",
      render: (r) => fmtCurrency(r.gross_revenue),
      footer: totals ? fmtCurrency(totals.gross_revenue) : "",
    },
    {
      key: "discounts",
      header: "Discounts",
      align: "right",
      render: (r) => <span className="text-rose-500/90">-{fmtCurrency(r.discounts)}</span>,
      footer: totals ? `-${fmtCurrency(totals.discounts)}` : "",
    },
    {
      key: "refunds",
      header: "Refunds",
      align: "right",
      render: (r) => <span className="text-rose-500/90">-{fmtCurrency(r.refunds)}</span>,
      footer: totals ? `-${fmtCurrency(totals.refunds)}` : "",
    },
    {
      key: "net_revenue",
      header: "Net Rev",
      align: "right",
      render: (r) => <span className="font-semibold text-zinc-900 dark:text-zinc-50">{fmtCurrency(r.net_revenue)}</span>,
      footer: totals ? fmtCurrency(totals.net_revenue) : "",
    },
    {
      key: "cogs",
      header: "COGS",
      align: "right",
      render: (r) => fmtCurrency(r.cogs),
      footer: totals ? fmtCurrency(totals.cogs) : "",
    },
    {
      key: "shipping_cost",
      header: "Shipping",
      align: "right",
      render: (r) => fmtCurrency(r.shipping_cost),
      footer: totals ? fmtCurrency(totals.shipping_cost) : "",
    },
    {
      key: "payment_fees",
      header: "Fees",
      align: "right",
      render: (r) => fmtCurrency(r.payment_fees),
      footer: totals ? fmtCurrency(totals.payment_fees) : "",
    },
    {
      key: "ad_spend_meta",
      header: "Meta",
      align: "right",
      render: (r) => fmtCurrency(r.ad_spend_meta),
      footer: totals ? fmtCurrency(totals.ad_spend_meta) : "",
    },
    {
      key: "ad_spend_google",
      header: "Google",
      align: "right",
      render: (r) => fmtCurrency(r.ad_spend_google),
      footer: totals ? fmtCurrency(totals.ad_spend_google) : "",
    },
    {
      key: "ad_spend_tiktok",
      header: "TikTok",
      align: "right",
      render: (r) => fmtCurrency(r.ad_spend_tiktok),
      footer: totals ? fmtCurrency(totals.ad_spend_tiktok) : "",
    },
    {
      key: "total_ad_spend",
      header: "Total Spend",
      align: "right",
      render: (r) => <span className="font-medium text-amber-600 dark:text-amber-400">{fmtCurrency(r.total_ad_spend)}</span>,
      footer: totals ? fmtCurrency(totals.total_ad_spend) : "",
    },
    {
      key: "fixed_costs",
      header: "Fixed Costs",
      align: "right",
      render: (r) => fmtCurrency(r.fixed_costs),
      footer: totals ? fmtCurrency(totals.fixed_costs) : "",
    },
    {
      key: "contribution_margin",
      header: "Contrib. Margin",
      align: "right",
      render: (r) => fmtCurrency(r.contribution_margin),
      footer: totals ? fmtCurrency(totals.contribution_margin) : "",
    },
    {
      key: "net_profit",
      header: "Net Profit",
      align: "right",
      render: (r) => (
        <span
          className={`font-semibold ${
            r.net_profit >= 0
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400"
          }`}
        >
          {fmtCurrency(r.net_profit)}
        </span>
      ),
      footer: totals ? fmtCurrency(totals.net_profit) : "",
    },
    {
      key: "net_margin_pct",
      header: "Net %",
      align: "right",
      render: (r) => fmtPct(r.net_margin_pct),
      footer: totals ? fmtPct(totals.net_margin_pct) : "",
    },
    {
      key: "mer",
      header: "MER",
      align: "right",
      render: (r) => fmtRatio(r.mer),
      footer: totals ? fmtRatio(totals.mer) : "",
    },
    {
      key: "amer",
      header: "aMER",
      align: "right",
      render: (r) => fmtRatio(r.amer),
      footer: totals ? fmtRatio(totals.amer) : "",
    },
    {
      key: "cac",
      header: "CAC",
      align: "right",
      render: (r) => fmtCurrency(r.cac),
      footer: totals ? fmtCurrency(totals.cac) : "",
    },
    {
      key: "aov",
      header: "AOV",
      align: "right",
      render: (r) => fmtCurrency(r.aov),
      footer: totals ? fmtCurrency(totals.aov) : "",
    },
  ];

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-300">
          Failed to load Profit & Loss statement: {error}
        </div>
      )}
      {/* Granularity & Summary Strip */}
      {totals && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: "Gross Revenue", val: fmtCurrency(totals.gross_revenue) },
            { label: "Net Revenue", val: fmtCurrency(totals.net_revenue) },
            { label: "COGS + Ship + Fees", val: fmtCurrency(totals.cogs + totals.shipping_cost + totals.payment_fees) },
            { label: "Total Ad Spend", val: fmtCurrency(totals.total_ad_spend) },
            { label: "Fixed Costs", val: fmtCurrency(totals.fixed_costs) },
            {
              label: "Net Profit",
              val: `${fmtCurrency(totals.net_profit)} (${fmtPct(totals.net_margin_pct)})`,
              highlight: totals.net_profit >= 0 ? "text-emerald-500" : "text-rose-500",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] px-3.5 py-3"
            >
              <div className="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                {item.label}
              </div>
              <div
                className={`mt-1 text-base font-semibold tabular-nums ${
                  item.highlight || "text-zinc-900 dark:text-zinc-50"
                }`}
              >
                {item.val}
              </div>
            </div>
          ))}
        </div>
      )}

      <DataTable
        title="Profit & Loss Statement"
        subtitle="Computed directly by DuckDB SQL models (03_daily_pnl.sql & 04_mer_ncac_daily.sql)"
        rows={data?.rows || []}
        columns={columns}
        rowKey={(r) => r.period}
        searchPlaceholder="Filter by period..."
        searchText={(r) => r.period}
        defaultSortKey="period"
        defaultSortDir="desc"
        exportHref={api.pnlExportUrl(startDate, endDate, granularity)}
        emptyMessage={loading ? "Loading P&L..." : "No P&L rows in selected range."}
        headerRight={
          <div className="inline-flex rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-100 dark:bg-[#0b0b0f] p-0.5">
            {(["day", "week", "month"] as PnlGranularity[]).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                  granularity === g
                    ? "bg-white dark:bg-[#1e1e2a] text-zinc-900 dark:text-zinc-50 shadow-sm"
                    : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        }
      />
    </div>
  );
}
