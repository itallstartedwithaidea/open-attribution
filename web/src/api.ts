import type {
  AttributionLevel,
  AttributionModel,
  AttributionResponse,
  CapiOutboxResponse,
  CogsResponse,
  CohortsResponse,
  HealthResponse,
  PnlGranularity,
  PnlResponse,
  SettingsResponse,
  SummaryResponse,
} from "./types";

function extractErrorMessage(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { detail?: unknown };
    if (typeof parsed.detail === "string") return parsed.detail;
    if (Array.isArray(parsed.detail)) {
      const msgs = parsed.detail
        .map((d: { loc?: unknown[]; msg?: string }) => {
          const field = Array.isArray(d.loc) ? d.loc.slice(-1)[0] : "";
          return field ? `${String(field)}: ${d.msg || "invalid"}` : d.msg || "invalid";
        })
        .filter(Boolean);
      if (msgs.length) return msgs.join("; ");
    }
  } catch {
    // non-JSON error body
  }
  return bodyText ? `API ${status}: ${bodyText}` : `Request failed (HTTP ${status})`;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(extractErrorMessage(res.status, text));
  }
  return res.json() as Promise<T>;
}

function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const api = {
  health: () => request<HealthResponse>("/api/health"),

  summary: (startDate?: string, endDate?: string) =>
    request<SummaryResponse>(`/api/summary${qs({ start_date: startDate, end_date: endDate })}`),

  pnl: (startDate?: string, endDate?: string, granularity: PnlGranularity = "day") =>
    request<PnlResponse>(
      `/api/pnl${qs({ start_date: startDate, end_date: endDate, granularity })}`
    ),

  pnlExportUrl: (startDate?: string, endDate?: string, granularity: PnlGranularity = "day") =>
    `/api/pnl/export${qs({ start_date: startDate, end_date: endDate, granularity })}`,

  attribution: (
    startDate?: string,
    endDate?: string,
    model: AttributionModel = "last_click",
    level: AttributionLevel = "channel"
  ) =>
    request<AttributionResponse>(
      `/api/attribution${qs({ start_date: startDate, end_date: endDate, model, level })}`
    ),

  attributionExportUrl: (
    startDate?: string,
    endDate?: string,
    model: AttributionModel = "last_click",
    level: AttributionLevel = "channel"
  ) =>
    `/api/attribution/export${qs({ start_date: startDate, end_date: endDate, model, level })}`,

  cohorts: () => request<CohortsResponse>("/api/cohorts"),
  cohortsExportUrl: () => "/api/cohorts/export",

  cogs: () => request<CogsResponse>("/api/cogs"),
  cogsExportUrl: () => "/api/cogs/export",
  updateSkuCogs: (sku: string, body: { product_title?: string; unit_cogs: number; retail_price?: number }) =>
    request<{ status: string }>(`/api/cogs/skus/${encodeURIComponent(sku)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  createSkuCogs: (body: { sku: string; product_title: string; unit_cogs: number; retail_price: number }) =>
    request<{ status: string }>("/api/cogs/skus", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteSkuCogs: (sku: string) =>
    request<{ status: string }>(`/api/cogs/skus/${encodeURIComponent(sku)}`, {
      method: "DELETE",
    }),
  uploadSkuCsv: async (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/cogs/skus/bulk-csv", { method: "POST", body: fd });
    if (!res.ok) throw new Error(extractErrorMessage(res.status, await res.text()));
    return res.json() as Promise<{ status: string; imported: number }>;
  },
  createFixedCost: (body: { name: string; category: string; monthly_amount: number; active?: boolean }) =>
    request<{ status: string; id: string }>("/api/cogs/fixed-costs", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateFixedCost: (id: string, body: { name: string; category: string; monthly_amount: number; active: boolean }) =>
    request<{ status: string }>(`/api/cogs/fixed-costs/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteFixedCost: (id: string) =>
    request<{ status: string }>(`/api/cogs/fixed-costs/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  updateCostSettings: (body: {
    default_cogs_pct: number;
    payment_fee_pct: number;
    payment_fee_fixed: number;
    default_shipping_cost: number;
  }) =>
    request<{ status: string }>("/api/cogs/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  capiOutbox: (status?: string) =>
    request<CapiOutboxResponse>(`/api/capi/outbox${qs({ status, limit: 150 })}`),
  capiExportUrl: () => "/api/capi/export",
  sendTestCapiEvent: (body: {
    event_name: string;
    email: string;
    phone: string;
    value: number;
    test_event_code: string;
  }) =>
    request<{ status: string; event: unknown }>("/api/capi/test-event", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  settings: () => request<SettingsResponse>("/api/settings"),
  saveSettings: (values: Record<string, string>) =>
    request<{ status: string; saved_keys: string[] }>("/api/settings", {
      method: "PUT",
      body: JSON.stringify({ values }),
    }),
  resetDemo: () => request<{ status: string; orders: number }>("/api/demo/reset", { method: "POST" }),
  runSync: () =>
    request<{
      status: string;
      message?: string;
      results?: Record<string, { status?: string; error?: string; rows?: number; orders?: number }>;
    }>("/api/sync", { method: "POST" }),
};

export function fmtCurrency(val: number | null | undefined, compact = false): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  if (compact && Math.abs(val) >= 1_000_000) {
    return `$${(val / 1_000_000).toFixed(2)}M`;
  }
  if (compact && Math.abs(val) >= 10_000) {
    return `$${(val / 1_000).toFixed(1)}k`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: Math.abs(val) >= 1000 ? 0 : 2,
  }).format(val);
}

export function fmtCurrencyExact(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

export function fmtNumber(val: number | null | undefined, decimals = 0): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

export function fmtRatio(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `${val.toFixed(2)}x`;
}

export function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `${val.toFixed(1)}%`;
}

export function exportRowsToCsv<T extends object>(rows: T[], filename: string): void {
  if (!rows.length) return;
  const keys = Object.keys(rows[0] as Record<string, unknown>);
  const escape = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    keys.join(","),
    ...rows.map((r) => keys.map((k) => escape((r as Record<string, unknown>)[k])).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
