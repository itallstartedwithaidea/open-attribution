import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  DollarSign,
  Percent,
  ShoppingBag,
  Target,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { fmtCurrency, fmtNumber, fmtPct, fmtRatio } from "../api";
import { KpiCard } from "../components/KpiCard";
import type { SummaryResponse } from "../types";

interface SummaryViewProps {
  data: SummaryResponse | null;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  isDark: boolean;
}

const CHANNEL_COLORS: Record<string, string> = {
  meta: "#6366f1",
  google: "#10b981",
  tiktok: "#ec4899",
  email: "#f59e0b",
  organic: "#06b6d4",
  direct: "#71717a",
};

export function SummaryView({ data, loading, error, onRetry, isDark }: SummaryViewProps) {
  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center space-y-3">
        <p className="text-sm font-medium text-rose-600 dark:text-rose-300">
          Failed to load summary metrics: {error}
        </p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white"
          >
            Retry
          </button>
        )}
      </div>
    );
  }
  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="h-28 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] animate-pulse"
          />
        ))}
      </div>
    );
  }
  if (!data) return null;

  const { kpis, deltas, daily_trend, channels } = data;
  const axisColor = isDark ? "#71717a" : "#71717a";
  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "#e4e4e7";
  const tooltipStyle = {
    backgroundColor: isDark ? "#121218" : "#ffffff",
    borderColor: isDark ? "rgba(255,255,255,0.12)" : "#e4e4e7",
    borderRadius: "10px",
    fontSize: "12px",
    color: isDark ? "#fafafa" : "#18181b",
  };

  const paidChannels = channels.filter((c) => c.spend > 0);

  // Unit economics breakdown bars (% of Net Revenue)
  const netBase = Math.max(kpis.net_revenue, 1);
  const waterfallItems = [
    { label: "COGS", amount: kpis.cogs, pct: (kpis.cogs / netBase) * 100, color: "bg-zinc-500" },
    { label: "Shipping", amount: kpis.shipping_cost, pct: (kpis.shipping_cost / netBase) * 100, color: "bg-sky-500" },
    { label: "Payment Fees", amount: kpis.payment_fees, pct: (kpis.payment_fees / netBase) * 100, color: "bg-cyan-500" },
    { label: "Ad Spend", amount: kpis.total_ad_spend, pct: (kpis.total_ad_spend / netBase) * 100, color: "bg-indigo-500" },
    { label: "Fixed Costs", amount: kpis.fixed_costs, pct: (kpis.fixed_costs / netBase) * 100, color: "bg-amber-500" },
    {
      label: "Net Profit",
      amount: kpis.net_profit,
      pct: (kpis.net_profit / netBase) * 100,
      color: kpis.net_profit >= 0 ? "bg-emerald-500" : "bg-rose-500",
    },
  ];

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-300">
          <span>Error refreshing summary: {error}</span>
          {onRetry && (
            <button type="button" onClick={onRetry} className="font-semibold underline">
              Retry
            </button>
          )}
        </div>
      )}
      {daily_trend.length === 0 && kpis.orders === 0 && (
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-4 text-xs text-zinc-500 dark:text-zinc-400">
          No orders or ad spend recorded between <strong>{data.date_range.start_date}</strong> and{" "}
          <strong>{data.date_range.end_date}</strong>. Choose another date preset above to view data.
        </div>
      )}
      {/* Row 1: Hero Financial & Efficiency KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Net Revenue"
          value={fmtCurrency(kpis.net_revenue)}
          sublabel={`Gross ${fmtCurrency(kpis.gross_revenue, true)} · ${fmtNumber(kpis.orders)} orders`}
          delta={deltas.net_revenue}
          accent="indigo"
          icon={<DollarSign className="h-4 w-4" />}
        />
        <KpiCard
          label="Net Profit"
          value={fmtCurrency(kpis.net_profit)}
          sublabel={`Net Margin ${fmtPct(kpis.net_margin_pct)} · CM ${fmtPct(kpis.cm_pct)}`}
          delta={deltas.net_profit}
          accent={kpis.net_profit >= 0 ? "emerald" : "rose"}
          icon={<Wallet className="h-4 w-4" />}
        />
        <KpiCard
          label="MER (Blended ROAS)"
          value={fmtRatio(kpis.mer)}
          sublabel={`Ad Spend ${fmtCurrency(kpis.total_ad_spend)} (${fmtPct((kpis.total_ad_spend / netBase) * 100)} of rev)`}
          delta={deltas.mer}
          icon={<TrendingUp className="h-4 w-4" />}
        />
        <KpiCard
          label="aMER / NC-ROAS"
          value={fmtRatio(kpis.amer)}
          sublabel={`New Cust Rev ${fmtCurrency(kpis.new_revenue, true)} (${fmtPct(kpis.new_revenue_pct)})`}
          delta={deltas.amer}
          icon={<Target className="h-4 w-4" />}
        />
        <KpiCard
          label="CAC / NCPA"
          value={fmtCurrency(kpis.cac)}
          sublabel={`${fmtNumber(kpis.new_orders)} new customers acquired`}
          delta={deltas.cac}
          invertDelta
          icon={<Users className="h-4 w-4" />}
        />
        <KpiCard
          label="AOV (Net)"
          value={fmtCurrency(kpis.aov)}
          sublabel={`${fmtNumber(kpis.units_sold)} units sold · ${(kpis.units_sold / Math.max(kpis.orders, 1)).toFixed(2)} UPT`}
          delta={deltas.aov}
          icon={<ShoppingBag className="h-4 w-4" />}
        />
        <KpiCard
          label="Contribution Margin"
          value={fmtCurrency(kpis.contribution_margin)}
          sublabel={`After COGS, Ship, Fees & Ads (${fmtPct(kpis.cm_pct)})`}
          delta={deltas.contribution_margin}
          icon={<Percent className="h-4 w-4" />}
        />
        <KpiCard
          label="New vs Returning"
          value={`${fmtPct(kpis.new_revenue_pct)} / ${fmtPct(kpis.returning_revenue_pct)}`}
          sublabel={`${fmtNumber(kpis.new_orders)} new · ${fmtNumber(kpis.returning_orders)} returning orders`}
          delta={deltas.orders}
          icon={<Activity className="h-4 w-4" />}
        />
      </div>

      {/* Row 2: Main Revenue vs Ad Spend & Net Profit Chart */}
      <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Revenue vs Ad Spend & Net Profit
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Daily net revenue, total paid acquisition spend, and true bottom-line profit
            </p>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {data.date_range.start_date} → {data.date_range.end_date} ({data.date_range.days}d)
          </div>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={daily_trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fill: axisColor, fontSize: 11 }}
                tickFormatter={(v: string) => v.slice(5)}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: axisColor, fontSize: 11 }}
                tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(val: number, name: string) => [fmtCurrency(val), name]}
              />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
              <Area
                type="monotone"
                dataKey="net_revenue"
                name="Net Revenue"
                stroke="#6366f1"
                strokeWidth={2}
                fill="url(#revGrad)"
              />
              <Bar
                dataKey="total_ad_spend"
                name="Total Ad Spend"
                fill="#f59e0b"
                opacity={0.85}
                radius={[3, 3, 0, 0]}
                maxBarSize={18}
              />
              <Line
                type="monotone"
                dataKey="net_profit"
                name="Net Profit"
                stroke="#10b981"
                strokeWidth={2}
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Row 3: New vs Returning Split + Unit Economics Margin Waterfall */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            New vs Returning Customer Revenue
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
            Daily acquisition vs retention mix
          </p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={daily_trend} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  tickFormatter={(v: string) => v.slice(5)}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11 }}
                  tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val: number, name: string) => [fmtCurrency(val), name]}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Area
                  type="monotone"
                  dataKey="new_revenue"
                  name="New Customer Rev"
                  stackId="1"
                  stroke="#6366f1"
                  fill="#6366f1"
                  fillOpacity={0.65}
                />
                <Area
                  type="monotone"
                  dataKey="returning_revenue"
                  name="Returning Customer Rev"
                  stackId="1"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.65}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              P&L Unit Economics Breakdown (% of Net Revenue)
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-4">
              Where every dollar of net revenue goes before bottom-line profit
            </p>
            <div className="space-y-3">
              {waterfallItems.map((item) => (
                <div key={item.label}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {item.label}
                    </span>
                    <span className="tabular-nums text-zinc-600 dark:text-zinc-300">
                      {fmtCurrency(item.amount)}{" "}
                      <span className="text-zinc-400 dark:text-zinc-500">({item.pct.toFixed(1)}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-white/[0.06] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${item.color}`}
                      style={{ width: `${Math.max(2, Math.min(100, Math.abs(item.pct)))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-zinc-200 dark:border-white/[0.07] grid grid-cols-1 sm:grid-cols-3 gap-3">
            {paidChannels.map((ch) => (
              <div
                key={ch.channel}
                className="rounded-lg bg-zinc-50 dark:bg-[#0b0b0f] p-2.5 border border-zinc-200/80 dark:border-white/[0.07]"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: CHANNEL_COLORS[ch.channel] || "#6366f1" }}
                  />
                  <span className="text-xs font-semibold uppercase text-zinc-700 dark:text-zinc-200">
                    {ch.channel}
                  </span>
                </div>
                <div className="mt-1 text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
                  {fmtCurrency(ch.spend, true)}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  Attr {fmtRatio(ch.attributed_roas)} · Plat {fmtRatio(ch.platform_roas)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
