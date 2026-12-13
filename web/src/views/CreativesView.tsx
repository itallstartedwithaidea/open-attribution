import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Play } from "lucide-react";
import { fmtCurrency, fmtNumber, fmtPct, fmtRatio } from "../api";

interface CreativeItem {
  creative_id: string;
  channel: string;
  thumbnail: string | null;
  headline: string;
  format: string;
  media_type: string;
  duration_s: number | null;
  hook_rate_3s: number | null;
  hold_rate_15s: number | null;
  spend: number;
  revenue: number;
  roas: number;
  cpa: number | null;
  profit: number;
  purchases: number;
  ctr: number;
  verdict: "scale" | "hold" | "cut";
}

interface CreativesResponse {
  variable_margin: number;
  breakeven_roas: number | null;
  totals: { creatives: number; spend: number; revenue: number; roas: number; profit: number; purchases: number };
  items: CreativeItem[];
  daily: Array<{ date: string; spend: number; revenue: number; profit: number }>;
}

type SortKey = "profit" | "roas" | "spend";

const VERDICT: Record<string, { label: string; cls: string }> = {
  scale: { label: "Scale", cls: "bg-profit-soft text-profit" },
  hold: { label: "Hold", cls: "bg-[#F1F3F6] text-ink-soft dark:bg-white/10 dark:text-zinc-300" },
  cut: { label: "Cut", cls: "bg-loss-soft text-loss" },
};

export function CreativesView({ startDate, endDate, refreshTick, isDark }: { startDate: string; endDate: string; refreshTick: number; isDark: boolean }) {
  const [data, setData] = useState<CreativesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("profit");
  const [channel, setChannel] = useState<"all" | "meta" | "tiktok">("all");

  useEffect(() => {
    let alive = true;
    setError(null);
    fetch("/api/creatives?start_date=" + startDate + "&end_date=" + endDate)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
      .then((d: CreativesResponse) => alive && setData(d))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
  }, [startDate, endDate, refreshTick]);

  const items = useMemo(() => {
    const rows = (data?.items ?? []).filter((i) => channel === "all" || i.channel === channel);
    return [...rows].sort((a, b) => b[sort] - a[sort]);
  }, [data, sort, channel]);

  if (error) return <div className="paper px-5 py-4 text-[13px] text-loss">Could not load creatives: {error}</div>;
  if (!data) return <div className="paper h-64 animate-pulse" />;

  const t = data.totals;
  const maxAbsProfit = Math.max(1, ...items.map((i) => Math.abs(i.profit)));
  const kpis: Array<[string, string, string]> = [
    ["Creative spend", fmtCurrency(t.spend, true), t.creatives + " active creatives"],
    ["Attributed revenue", fmtCurrency(t.revenue, true), fmtNumber(t.purchases) + " purchases"],
    ["Creative ROAS", fmtRatio(t.roas), "Break-even " + fmtRatio(data.breakeven_roas)],
    ["Profit after COGS", fmtCurrency(t.profit, true), fmtPct(data.variable_margin * 100) + " variable margin"],
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {kpis.map(([k, v, sub]) => (
          <div key={k} className="paper p-5">
            <div className="eyebrow">{k}</div>
            <div className="display-num mt-3 text-[30px] font-semibold leading-none text-ink dark:text-white">{v}</div>
            <div className="mt-2 text-[12px] text-ink-mute">{sub}</div>
          </div>
        ))}
      </div>

      <div className="paper p-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="eyebrow">Daily creative spend vs. attributed revenue</div>
            <div className="mt-1 text-[13px] text-ink-soft dark:text-zinc-400">Meta + TikTok creatives, after an 18% platform over-report haircut</div>
          </div>
        </div>
        <div className="mt-4 h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data.daily} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={isDark ? "#FFFFFF" : "#0B1220"} stopOpacity={0.12} />
                  <stop offset="100%" stopColor={isDark ? "#FFFFFF" : "#0B1220"} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={isDark ? "rgba(255,255,255,0.07)" : "#EEF0F3"} vertical={false} />
              <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} tick={{ fontSize: 11, fill: "#8792A2" }} axisLine={false} tickLine={false} minTickGap={32} />
              <YAxis tickFormatter={(v: number) => fmtCurrency(v, true)} tick={{ fontSize: 11, fill: "#8792A2" }} axisLine={false} tickLine={false} width={56} />
              <Tooltip formatter={(v: number) => fmtCurrency(v)} contentStyle={{ borderRadius: 12, border: isDark ? "1px solid #22252d" : "1px solid #E5E7EB", background: isDark ? "#14161b" : "#fff", color: isDark ? "#e8eaed" : "#0B1220", fontSize: 12 }} />
              <Area type="monotone" dataKey="spend" name="Spend" stroke={isDark ? "#E8EAED" : "#0B1220"} strokeWidth={1.5} fill="url(#spendFill)" />
              <Line type="monotone" dataKey="revenue" name="Revenue" stroke="#0E9F6E" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="paper overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hair px-5 py-4">
          <div>
            <div className="text-[15px] font-semibold tracking-tightish text-ink dark:text-white">Creative ledger</div>
            <div className="text-[12px] text-ink-mute">Every live ad, ranked by what it actually earned you.</div>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-full border border-hair bg-white p-[3px] dark:border-white/10 dark:bg-white/[0.04]">
              {(["all", "meta", "tiktok"] as const).map((c) => (
                <button key={c} type="button" onClick={() => setChannel(c)} className={"rounded-full px-3 py-1 text-[12px] font-medium capitalize transition " + (channel === c ? "bg-ink text-white" : "text-ink-soft dark:text-zinc-400 hover:text-ink")}>
                  {c === "all" ? "All channels" : c}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-full border border-hair bg-white p-[3px] dark:border-white/10 dark:bg-white/[0.04]">
              {(["profit", "roas", "spend"] as const).map((k) => (
                <button key={k} type="button" onClick={() => setSort(k)} className={"rounded-full px-3 py-1 text-[12px] font-medium capitalize transition " + (sort === k ? "bg-[#F1F3F6] text-ink dark:bg-white/10 dark:text-white" : "text-ink-mute hover:text-ink")}>
                  {k}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-hair dark:border-white/10 text-[11px] uppercase tracking-[0.08em] text-ink-mute">
                <th className="px-5 py-3 font-medium">Creative</th>
                <th className="px-3 py-3 text-right font-medium">Spend</th>
                <th className="px-3 py-3 text-right font-medium">Revenue</th>
                <th className="px-3 py-3 text-right font-medium">ROAS</th>
                <th className="px-3 py-3 text-right font-medium">CPA</th>
                <th className="px-3 py-3 font-medium">Profit</th>
                <th className="px-3 py-3 text-right font-medium">Hook · Hold</th>
                <th className="px-5 py-3 text-right font-medium">Call</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.creative_id + i.channel} className="border-b border-hair/70 dark:border-white/[0.06] last:border-0 hover:bg-[#FAFBFC] dark:hover:bg-white/[0.03]">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3.5">
                      <div className="relative h-[60px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-[#EEF0F3] dark:bg-white/10 ring-1 ring-black/[0.06]">
                        {i.thumbnail && <img src={i.thumbnail} alt="" className="h-full w-full object-cover object-top" loading="lazy" />}
                        {i.media_type === "VIDEO" && (
                          <span className="absolute bottom-1 right-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-white/85">
                            <Play className="h-2 w-2 fill-current" />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 max-w-[340px]">
                        <div className="line-clamp-2 font-medium leading-snug text-ink dark:text-white">{i.headline}</div>
                        <div className="mt-1 text-[12px] text-ink-mute">
                          {i.format} · {i.duration_s ? "0:" + String(Math.round(i.duration_s)).padStart(2, "0") : "Static"} · <span className="capitalize">{i.channel}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-ink-soft dark:text-zinc-400">{fmtCurrency(i.spend, true)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-ink-soft dark:text-zinc-400">{fmtCurrency(i.revenue, true)}</td>
                  <td className="px-3 py-3 text-right font-medium tabular-nums text-ink dark:text-white">{fmtRatio(i.roas)}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-ink-soft dark:text-zinc-400">{i.cpa ? fmtCurrency(i.cpa) : "—"}</td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="relative h-1.5 w-24 overflow-hidden rounded-full bg-[#EEF0F3] dark:bg-white/10">
                        <div className={"absolute inset-y-0 left-0 rounded-full " + (i.profit >= 0 ? "bg-profit" : "bg-loss")} style={{ width: Math.max(4, (Math.abs(i.profit) / maxAbsProfit) * 100) + "%" }} />
                      </div>
                      <span className={"w-16 text-right font-semibold tabular-nums " + (i.profit >= 0 ? "text-profit" : "text-loss")}>{fmtCurrency(i.profit, true)}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-ink-soft dark:text-zinc-400">
                    {i.hook_rate_3s ? fmtPct(i.hook_rate_3s) : "—"} · {i.hold_rate_15s ? fmtPct(i.hold_rate_15s) : "—"}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <span className={"inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold " + VERDICT[i.verdict].cls}>{VERDICT[i.verdict].label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
