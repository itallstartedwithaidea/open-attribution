import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";

interface KpiCardProps {
  label: string;
  value: string;
  sublabel?: string;
  delta?: number | null;
  invertDelta?: boolean; // e.g., lower CAC or spend is positive
  accent?: "default" | "emerald" | "indigo" | "amber" | "rose";
  icon?: ReactNode;
}

export function KpiCard({
  label,
  value,
  sublabel,
  delta,
  invertDelta = false,
  accent = "default",
  icon,
}: KpiCardProps) {
  const hasDelta = delta !== undefined && delta !== null && !Number.isNaN(delta);
  const isPositive = hasDelta ? (invertDelta ? delta <= 0 : delta >= 0) : true;

  const accentBorder = {
    default: "border-zinc-200 dark:border-white/[0.08] hover:border-zinc-300 dark:hover:border-white/[0.14]",
    emerald: "border-emerald-500/30 dark:border-emerald-500/25 hover:border-emerald-500/45",
    indigo: "border-emerald-500/35 dark:border-emerald-500/30 hover:border-emerald-500/50",
    amber: "border-amber-500/30 dark:border-amber-500/25 hover:border-amber-500/45",
    rose: "border-rose-500/30 dark:border-rose-500/25 hover:border-rose-500/45",
  }[accent];

  return (
    <div
      className={`rounded-xl border ${accentBorder} bg-white dark:bg-[#121218] p-4 shadow-sm dark:shadow-none transition-colors`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          {label}
        </span>
        {icon && <span className="text-zinc-400 dark:text-zinc-500">{icon}</span>}
      </div>

      <div className="mt-2 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 tabular-nums">
          {value}
        </span>
        {hasDelta && (
          <span
            className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
              isPositive
                ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                : "bg-rose-500/12 text-rose-600 dark:text-rose-400"
            }`}
          >
            {delta >= 0 ? (
              <ArrowUpRight className="h-3 w-3" />
            ) : (
              <ArrowDownRight className="h-3 w-3" />
            )}
            {Math.abs(delta).toFixed(1)}%
          </span>
        )}
      </div>

      {sublabel && (
        <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
          {sublabel}
        </div>
      )}
    </div>
  );
}
