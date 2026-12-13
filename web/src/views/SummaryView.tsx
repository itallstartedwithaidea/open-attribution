import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Area,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { api, fmtCurrency, fmtNumber, fmtPct, fmtRatio } from "../api";
import type { AttributionModel, AttributionResponse, DailyTrendPoint, SummaryResponse } from "../types";

interface SummaryViewProps {
  data: SummaryResponse | null;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  isDark: boolean;
  startDate: string;
  endDate: string;
  refreshTick: number;
}

const INK = "#0B1220";
const PROFIT = "#0E9F6E";
const LOSS = "#E11D48";
const MUTE = "#8792A2";

const MODELS: Array<{ id: AttributionModel; label: string }> = [
  { id: "last_click", label: "Last click" },
  { id: "first_click", label: "First click" },
  { id: "linear", label: "Linear" },
  { id: "last_non_direct", label: "Last non-direct" },
];

function Delta({ value, invert = false }: { value: number | null | undefined; invert?: boolean }) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const good = invert ? value <= 0 : value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-[3px] text-[12px] font-medium tabular-nums ${
        good ? "bg-profit-soft text-profit dark:bg-emerald-500/10" : "bg-loss-soft text-loss dark:bg-rose-500/10"
      }`}
    >
      {value >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}

function Sparkline({ points, color }: { points: number[]; color: string }) {
  if (points.length < 2) return <div className="h-10" />;
  const w = 220;
  const h = 40;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const xs = points.map((_, i) => (i / (points.length - 1)) * w);
  const ys = points.map((p) => h - 3 - ((p - min) / span) * (h - 6));
  const d = xs.map((x, i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(" ");
  const id = `sp-${color.replace("#", "")}-${points.length}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-10 w-full">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.14" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="2.5" fill={color} />
    </svg>
  );
}

function rolling(trend: DailyTrendPoint[], pick: (p: DailyTrendPoint) => number, win = 5): number[] {
  const raw = trend.map(pick);
  return raw.map((_, i) => {
    const s = raw.slice(Math.max(0, i - win + 1), i + 1);
    return s.reduce((a, b) => a + b, 0) / s.length;
  });
}

export function SummaryView({ data, loading, error, onRetry, isDark, startDate, endDate, refreshTick }: SummaryViewProps) {
  const [comparison, setComparison] = useState<AttributionResponse | null>(null);

  useEffect(() => {
    if (!startDate || !endDate) return;
    let active = true;
    api
      .attribution(startDate, endDate, "last_click", "channel")
      .then((res) => active && setComparison(res))
      .catch(() => active && setComparison(null));
    return () => {
      active = false;
    };
  }, [startDate, endDate, refreshTick]);

  if (error && !data) {
    return (
      <div className="paper flex items-center justify-between p-6 text-[13px]">
        <span className="text-loss">Couldn’t load metrics: {error}</span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="rounded-full bg-ink px-4 py-1.5 text-[12px] font-medium text-white">
            Retry
          </button>
        )}
      </div>
    );
  }
  if (loading && !data) {
    return <div className="paper h-[220px] animate-pulse" />;
  }
  if (!data) return null;

  const { kpis, deltas, daily_trend, channels } = data;
  const netBase = Math.max(kpis.net_revenue, 1);
  const axis = isDark ? "#6B7280" : MUTE;
  const grid = isDark ? "rgba(255,255,255,0.06)" : "#EEF0F3";
  const tooltipStyle = {
    backgroundColor: isDark ? "#12151C" : "#FFFFFF",
    border: `1px solid ${isDark ? "rgba(255,255,255,0.1)" : "#E5E7EB"}`,
    borderRadius: 12,
    boxShadow: "0 8px 24px -6px rgba(16,24,40,0.12)",
    fontSize: 12,
    color: isDark ? "#E8EAED" : INK,
    padding: "8px 12px",
  };

  const hero = [
    {
      label: "Net profit",
      value: fmtCurrency(kpis.net_profit),
      foot: `${fmtPct(kpis.net_margin_pct)} net margin`,
      delta: deltas.net_profit,
      spark: rolling(daily_trend, (p) => p.net_profit),
      color: kpis.net_profit >= 0 ? PROFIT : LOSS,
    },
    {
      label: "MER",
      value: fmtRatio(kpis.mer),
      foot: `${fmtCurrency(kpis.total_ad_spend, true)} total ad spend`,
      delta: deltas.mer,
      spark: rolling(daily_trend, (p) => p.mer),
      color: INK,
    },
    {
      label: "Contribution margin",
      value: fmtCurrency(kpis.contribution_margin),
      foot: `${fmtPct(kpis.cm_pct)} of net revenue`,
      delta: deltas.contribution_margin,
      spark: rolling(daily_trend, (p) => p.contribution_margin),
      color: INK,
    },
    {
      label: "Blended ROAS",
      value: fmtRatio(kpis.blended_roas),
      foot: `aMER ${fmtRatio(kpis.amer)} on new customers`,
      delta: deltas.blended_roas ?? deltas.mer,
      spark: rolling(daily_trend, (p) => p.mer),
      color: INK,
    },
  ];

  const secondary = [
    { label: "Net revenue", value: fmtCurrency(kpis.net_revenue, true), delta: deltas.net_revenue },
    { label: "Orders", value: fmtNumber(kpis.orders), delta: deltas.orders },
    { label: "CAC", value: fmtCurrency(kpis.cac), delta: deltas.cac, invert: true },
    { label: "AOV", value: fmtCurrency(kpis.aov), delta: deltas.aov },
    { label: "New customer revenue", value: fmtPct(kpis.new_revenue_pct), delta: null },
  ];

  // Waterfall: revenue → costs → profit
  const steps = [
    { name: "Net revenue", v: kpis.net_revenue, kind: "total" as const },
    { name: "COGS", v: -kpis.cogs, kind: "cost" as const },
    { name: "Shipping", v: -kpis.shipping_cost, kind: "cost" as const },
    { name: "Fees", v: -kpis.payment_fees, kind: "cost" as const },
    { name: "Ad spend", v: -kpis.total_ad_spend, kind: "cost" as const },
    { name: "Fixed", v: -kpis.fixed_costs, kind: "cost" as const },
    { name: "Net profit", v: kpis.net_profit, kind: "result" as const },
  ];
  let running = 0;
  const waterfall = steps.map((s) => {
    if (s.kind === "total") {
      running = s.v;
      return { name: s.name, base: 0, amount: s.v, kind: s.kind };
    }
    if (s.kind === "result") return { name: s.name, base: Math.min(0, s.v), amount: Math.abs(s.v), kind: s.kind, neg: s.v < 0 };
    const next = running + s.v;
    const row = { name: s.name, base: next, amount: -s.v, kind: s.kind };
    running = next;
    return row;
  });

  // 4-model attribution matrix
  const cmp = comparison?.model_comparison;
  const matrixChannels = (cmp?.last_click || []).map((r) => r.channel).filter((ch) => (channels.find((c) => c.channel === ch)?.spend ?? 0) > 0);
  const platformRoas = new Map(channels.map((c) => [c.channel, c.platform_roas]));
  const spendBy = new Map(channels.map((c) => [c.channel, c.spend]));
  const roasOf = (m: AttributionModel, ch: string) => cmp?.[m]?.find((r) => r.channel === ch)?.attributed_roas ?? null;
  const maxRoas = Math.max(
    1,
    ...matrixChannels.flatMap((ch) => [platformRoas.get(ch) ?? 0, ...MODELS.map((m) => roasOf(m.id, ch) ?? 0)])
  );

  return (
    <div className="space-y-6">
      {error && (
        <div className="paper flex items-center justify-between px-5 py-3 text-[13px] text-loss">
          <span>Refresh failed: {error}</span>
          {onRetry && <button type="button" onClick={onRetry} className="font-medium underline">Retry</button>}
        </div>
      )}

      {/* Hero P&L command band */}
      <section className="paper overflow-hidden">
        <div className="grid grid-cols-1 divide-y divide-[#EEF0F3] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x dark:divide-white/[0.06]">
          {hero.map((k, i) => (
            <div key={k.label} className={`flex flex-col gap-3 p-6 ${i === 0 ? "bg-gradient-to-b from-[#F4FBF8] to-white dark:from-emerald-500/[0.04] dark:to-transparent" : ""}`}>
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-ink-soft dark:text-zinc-400">{k.label}</span>
                <Delta value={k.delta} />
              </div>
              <div className="display-num font-display text-[40px] font-semibold leading-none text-ink dark:text-white">{k.value}</div>
              <Sparkline points={k.spark} color={k.color} />
              <div className="text-[12px] text-ink-mute tabular-nums">{k.foot}</div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-y-3 border-t border-[#EEF0F3] bg-[#FBFCFD] px-6 py-4 sm:grid-cols-5 dark:border-white/[0.06] dark:bg-white/[0.02]">
          {secondary.map((s) => (
            <div key={s.label} className="flex items-baseline gap-2">
              <span className="text-[12px] text-ink-mute">{s.label}</span>
              <span className="text-[14px] font-semibold tabular-nums text-ink dark:text-white">{s.value}</span>
              {s.delta !== null && s.delta !== undefined && (
                <span className={`text-[11px] tabular-nums ${(s.invert ? s.delta <= 0 : s.delta >= 0) ? "text-profit" : "text-loss"}`}>
                  {s.delta >= 0 ? "+" : ""}
                  {s.delta.toFixed(1)}%
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Waterfall */}
        <section className="paper p-6 lg:col-span-3">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-[15px] font-semibold tracking-tightish">Where every revenue dollar goes</h3>
              <p className="mt-1 text-[13px] text-ink-mute">Net revenue → every real cost → what you actually keep</p>
            </div>
            <span className="rounded-full border border-[#E5E7EB] px-2.5 py-1 text-[11px] font-medium tabular-nums text-ink-soft dark:border-white/10 dark:text-zinc-300">
              {fmtPct((kpis.net_profit / netBase) * 100)} kept
            </span>
          </div>
          <div className="mt-6 h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={waterfall} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid stroke={grid} vertical={false} />
                <XAxis dataKey="name" tick={{ fill: axis, fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: axis, fontSize: 11 }} axisLine={false} tickLine={false} width={48} tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`} />
                <Tooltip
                  cursor={{ fill: isDark ? "rgba(255,255,255,0.03)" : "rgba(11,18,32,0.03)" }}
                  contentStyle={tooltipStyle}
                  formatter={(val: number, name: string) => (name === "base" ? [null, null] : [fmtCurrency(val), "Amount"])}
                />
                <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
                <Bar dataKey="amount" stackId="w" radius={[6, 6, 6, 6]} isAnimationActive={false}>
                  {waterfall.map((w) => (
                    <Cell
                      key={w.name}
                      fill={
                        w.kind === "total"
                          ? isDark ? "#E8EAED" : INK
                          : w.kind === "result"
                            ? ("neg" in w && w.neg ? LOSS : PROFIT)
                            : isDark ? "#3A404C" : "#D5DAE1"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Trend */}
        <section className="paper p-6 lg:col-span-2">
          <h3 className="text-[15px] font-semibold tracking-tightish">Revenue, spend & profit</h3>
          <p className="mt-1 text-[13px] text-ink-mute">Daily, {data.date_range.days} days</p>
          <div className="mt-4 flex gap-4 text-[12px] text-ink-soft dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-ink dark:bg-white" />Revenue</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#C9CFD8]" />Ad spend</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-profit" />Profit</span>
          </div>
          <div className="mt-4 h-[244px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={daily_trend} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revInk" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={isDark ? "#E8EAED" : INK} stopOpacity={0.08} />
                    <stop offset="100%" stopColor={isDark ? "#E8EAED" : INK} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={grid} vertical={false} />
                <XAxis dataKey="date" tick={{ fill: axis, fontSize: 11 }} tickFormatter={(v: string) => v.slice(5)} axisLine={false} tickLine={false} minTickGap={28} />
                <YAxis tick={{ fill: axis, fontSize: 11 }} tickFormatter={(v: number) => `$${Math.round(v / 1000)}k`} axisLine={false} tickLine={false} width={40} />
                <Tooltip contentStyle={tooltipStyle} formatter={(val: number, name: string) => [fmtCurrency(val), name]} />
                <Bar dataKey="total_ad_spend" name="Ad spend" fill={isDark ? "#3A404C" : "#DCE0E6"} radius={[3, 3, 0, 0]} maxBarSize={8} isAnimationActive={false} />
                <Area type="monotone" dataKey="net_revenue" name="Revenue" stroke={isDark ? "#E8EAED" : INK} strokeWidth={1.75} fill="url(#revInk)" isAnimationActive={false} />
                <Line type="monotone" dataKey="net_profit" name="Profit" stroke={PROFIT} strokeWidth={1.75} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* 4-model attribution matrix */}
      <section className="paper overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 px-6 pb-4 pt-6">
          <div>
            <h3 className="text-[15px] font-semibold tracking-tightish">Four attribution models, one truth table</h3>
            <p className="mt-1 text-[13px] text-ink-mute">ROAS by channel under each model, next to what the ad platform claims</p>
          </div>
          <span className="text-[12px] text-ink-mute">Higher than platform → platform under-reports. Lower → over-claims.</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-y border-[#EEF0F3] bg-[#FBFCFD] text-left text-[11px] font-medium uppercase tracking-[0.06em] text-ink-mute dark:border-white/[0.06] dark:bg-white/[0.02]">
                <th className="px-6 py-2.5 font-medium">Channel</th>
                <th className="px-4 py-2.5 text-right font-medium">Spend</th>
                <th className="px-4 py-2.5 font-medium">Platform</th>
                {MODELS.map((m) => (
                  <th key={m.id} className="px-4 py-2.5 font-medium">{m.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF0F3] dark:divide-white/[0.05]">
              {matrixChannels.length === 0 && (
                <tr><td colSpan={7} className="px-6 py-8 text-center text-ink-mute">Loading model comparison…</td></tr>
              )}
              {matrixChannels.map((ch) => {
                const plat = platformRoas.get(ch) ?? null;
                return (
                  <tr key={ch} className="transition hover:bg-[#FBFCFD] dark:hover:bg-white/[0.02]">
                    <td className="px-6 py-3.5 font-medium capitalize text-ink dark:text-white">{ch.replace(/_/g, " ")}</td>
                    <td className="px-4 py-3.5 text-right tabular-nums text-ink-soft dark:text-zinc-300">{fmtCurrency(spendBy.get(ch) ?? 0, true)}</td>
                    <td className="px-4 py-3.5">
                      <RoasCell value={plat} max={maxRoas} tone="platform" />
                    </td>
                    {MODELS.map((m) => {
                      const v = roasOf(m.id, ch);
                      return (
                        <td key={m.id} className="px-4 py-3.5">
                          <RoasCell value={v} max={maxRoas} tone={plat !== null && v !== null ? (v >= plat ? "up" : "down") : "neutral"} />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function RoasCell({ value, max, tone }: { value: number | null; max: number; tone: "platform" | "up" | "down" | "neutral" }) {
  if (value === null) return <span className="text-ink-mute">—</span>;
  const color = tone === "platform" ? "#C9CFD8" : tone === "up" ? PROFIT : tone === "down" ? LOSS : INK;
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-11 tabular-nums font-medium text-ink dark:text-white">{value.toFixed(2)}x</span>
      <span className="h-1 w-16 overflow-hidden rounded-full bg-[#EEF0F3] dark:bg-white/[0.06]">
        <span className="block h-full rounded-full" style={{ width: `${Math.min(100, (value / max) * 100)}%`, background: color }} />
      </span>
    </div>
  );
}
