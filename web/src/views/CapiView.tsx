import { useEffect, useState } from "react";
import { Check, Code2, Copy, Send, ShieldCheck, X } from "lucide-react";
import { api, fmtCurrencyExact, fmtNumber } from "../api";
import { DataTable, type ColumnDef } from "../components/DataTable";
import type { CapiOutboxResponse, CapiOutboxRow } from "../types";

interface CapiViewProps {
  refreshTick: number;
}

export function CapiView({ refreshTick }: CapiViewProps) {
  const [data, setData] = useState<CapiOutboxResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [selectedRow, setSelectedRow] = useState<CapiOutboxRow | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<"pixel" | "shopify_pixel" | "cart_attrs">("pixel");

  // Test event form state
  const [testEmail, setTestEmail] = useState("vip.customer@aurellejewelry.example");
  const [testPhone, setTestPhone] = useState("+14155550199");
  const [testValue, setTestValue] = useState("218.50");
  const [testCode, setTestCode] = useState("TEST_DEMO_8102");
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = (filterStatus: string = statusFilter) => {
    setLoading(true);
    setError(null);
    api
      .capiOutbox(filterStatus || undefined)
      .then((res) => {
        setData(res);
        if (res.test_event_code) setTestCode(res.test_event_code);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(statusFilter);
  }, [refreshTick, statusFilter]);

  useEffect(() => {
    if (!selectedRow) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedRow(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedRow]);

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedVal = parseFloat(testValue);
    if (!Number.isFinite(parsedVal) || parsedVal < 0) {
      setToast({ type: "err", text: "Order value must be a valid non-negative number." });
      return;
    }
    setSending(true);
    setToast(null);
    try {
      await api.sendTestCapiEvent({
        event_name: "Purchase",
        email: testEmail,
        phone: testPhone,
        value: parsedVal,
        test_event_code: testCode,
      });
      setToast({ type: "ok", text: "Test CAPI Purchase event generated & logged to outbox." });
      load(statusFilter);
    } catch (err) {
      setToast({
        type: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSending(false);
    }
  };

  const columns: ColumnDef<CapiOutboxRow>[] = [
    {
      key: "created_at",
      header: "Timestamp",
      render: (r) => <span className="font-mono text-[11px]">{r.created_at.replace("T", " ").slice(0, 19)}</span>,
    },
    {
      key: "event_name",
      header: "Event",
      render: (r) => (
        <span className="inline-flex rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
          {r.event_name}
        </span>
      ),
    },
    {
      key: "event_id",
      header: "Dedup event_id",
      render: (r) => <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-300">{r.event_id}</span>,
    },
    {
      key: "order_id",
      header: "Order",
      render: (r) => r.order_id || "—",
    },
    {
      key: "value",
      header: "Value",
      align: "right",
      sortValue: (r) => r.value ?? 0,
      render: (r) => (r.value !== null ? fmtCurrencyExact(r.value) : "—"),
    },
    {
      key: "match_keys",
      header: "Match Keys",
      sortable: false,
      render: (r) => (
        <div className="flex items-center gap-1">
          {r.has_email_hash && (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
              SHA256 em
            </span>
          )}
          {r.has_fbp && (
            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-500">
              fbp
            </span>
          )}
          {r.has_fbc && (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
              fbc
            </span>
          )}
        </div>
      ),
    },
    {
      key: "test_event_code",
      header: "Test Code",
      render: (r) => <span className="font-mono text-[11px] text-zinc-500">{r.test_event_code || "—"}</span>,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => {
        const cls =
          r.status === "sent"
            ? "bg-emerald-500/15 text-emerald-500"
            : r.status === "queued_demo"
            ? "bg-amber-500/15 text-amber-500"
            : "bg-rose-500/15 text-rose-500";
        return (
          <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>
            {r.status}
          </span>
        );
      },
    },
  ];

  const activeSnippet =
    snippetTab === "pixel"
      ? data?.snippets.pixel_tag || ""
      : snippetTab === "shopify_pixel"
      ? data?.snippets.shopify_customer_events || ""
      : data?.snippets.shopify_cart_attributes || "";

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-300">
          Failed to load CAPI outbox: {error}
        </div>
      )}
      {/* Top Row: Status + Test Event Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              Server-Side CAPI & Pixel Status
            </h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                data?.capi_live_configured
                  ? "bg-emerald-500/15 text-emerald-500"
                  : "bg-amber-500/15 text-amber-500"
              }`}
            >
              {data?.capi_live_configured ? "LIVE META CAPI" : "DEMO OUTBOX"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-zinc-50 dark:bg-[#0b0b0f] p-3 border border-zinc-200/80 dark:border-white/[0.07]">
              <div className="text-zinc-500 dark:text-zinc-400">Pixel ID</div>
              <div className="mt-1 font-mono font-semibold text-zinc-900 dark:text-zinc-50 truncate">
                {data?.pixel_id || "—"}
              </div>
            </div>
            <div className="rounded-lg bg-zinc-50 dark:bg-[#0b0b0f] p-3 border border-zinc-200/80 dark:border-white/[0.07]">
              <div className="text-zinc-500 dark:text-zinc-400">Outbox Events</div>
              <div className="mt-1 text-base font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
                {fmtNumber(data?.rows.length || 0)}
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
              First-Party Pixel Events Collected
            </div>
            <div className="flex flex-wrap gap-2">
              {Object.entries(data?.pixel_event_counts || {}).map(([ev, cnt]) => (
                <span
                  key={ev}
                  className="rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-50 dark:bg-[#0b0b0f] px-2.5 py-1 text-xs tabular-nums"
                >
                  <span className="font-mono text-emerald-400">{ev}</span>:{" "}
                  <strong className="text-zinc-900 dark:text-zinc-50">{fmtNumber(cnt)}</strong>
                </span>
              ))}
            </div>
          </div>

          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-2 border-t border-zinc-200 dark:border-white/[0.07]">
            Shopify Webhook Endpoint (HMAC verified):
            <div className="mt-1 flex items-center justify-between gap-2 rounded bg-zinc-100 dark:bg-[#0b0b0f] border border-zinc-200/80 dark:border-white/[0.07] px-2 py-1 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
              <span className="truncate">{data?.snippets.webhook_url}</span>
              <button
                type="button"
                aria-label="Copy webhook URL"
                onClick={() => handleCopy("webhook", data?.snippets.webhook_url || "")}
                className="text-zinc-400 hover:text-emerald-400"
              >
                {copiedKey === "webhook" ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Test Event Form */}
        <form
          onSubmit={handleSendTest}
          className="lg:col-span-2 rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none flex flex-col justify-between"
        >
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
              <Send className="h-4 w-4 text-emerald-400" />
              Test Server-Side Meta CAPI Purchase Event
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Hashes email & phone with SHA-256, attaches deduplication <code className="font-mono">event_id</code> + <code className="font-mono">fbp/fbc</code>, and logs to outbox (or dispatches live if Meta CAPI keys are set).
            </p>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
                  Customer Email (SHA-256 hashed)
                </label>
                <input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
                  Phone (Normalized & SHA-256 hashed)
                </label>
                <input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
                  Order Value (USD)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={testValue}
                  onChange={(e) => setTestValue(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
                  Meta test_event_code
                </label>
                <input
                  type="text"
                  value={testCode}
                  onChange={(e) => setTestCode(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <span
              className={`text-xs ${
                toast?.type === "err" ? "text-rose-500" : "text-emerald-500"
              }`}
            >
              {toast?.text || ""}
            </span>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? "Dispatching..." : "Send Test Purchase Event"}
            </button>
          </div>
        </form>
      </div>

      {/* Outbox Table */}
      <DataTable
        title="Meta CAPI Outbox & Event Log (Click any row to inspect JSON payload)"
        subtitle="Verified deduplication event_id, SHA-256 PII hashes, and HTTP response log"
        rows={data?.rows || []}
        columns={columns}
        rowKey={(r) => r.id}
        searchPlaceholder="Filter event_id, order, status..."
        searchText={(r) => `${r.event_id} ${r.order_id || ""} ${r.status} ${r.event_name}`}
        defaultSortKey="created_at"
        defaultSortDir="desc"
        exportHref={api.capiExportUrl()}
        onRowClick={(r) => setSelectedRow(r)}
        emptyMessage={loading ? "Loading CAPI outbox..." : "No CAPI events recorded yet."}
        headerRight={
          <div className="inline-flex flex-wrap rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-100 dark:bg-[#0b0b0f] p-0.5 text-xs">
            {[
              { id: "", label: "All" },
              { id: "queued_demo", label: "Demo" },
              { id: "sent", label: "Sent" },
              { id: "failed", label: "Failed" },
            ].map((st) => (
              <button
                key={st.id || "all"}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  statusFilter === st.id
                    ? "bg-white dark:bg-[#1e1e2a] text-zinc-900 dark:text-zinc-50 shadow-sm"
                    : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        }
      />

      {/* First-Party Pixel & Shopify Snippets */}
      <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
            <Code2 className="h-4 w-4 text-emerald-400" />
            Storefront & Shopify Customer Events Install Snippets
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap rounded-lg border border-zinc-200 dark:border-white/[0.08] bg-zinc-100 dark:bg-[#0b0b0f] p-0.5 text-xs">
              {[
                { id: "pixel" as const, label: "/pixel.js Tag" },
                { id: "shopify_pixel" as const, label: "Shopify Customer Events" },
                { id: "cart_attrs" as const, label: "Cart Attributes (_fbc/_fbp)" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSnippetTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    snippetTab === tab.id
                      ? "bg-white dark:bg-[#1e1e2a] text-zinc-900 dark:text-zinc-50 shadow-sm"
                      : "text-zinc-500 dark:text-zinc-400"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => handleCopy(snippetTab, activeSnippet)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/[0.1] px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#1b1b24]"
            >
              {copiedKey === snippetTab ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy
                </>
              )}
            </button>
          </div>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-white/[0.06] bg-[#08080c] p-4 text-[11px] leading-relaxed text-emerald-300 font-mono">
          {activeSnippet}
        </pre>
      </div>

      {/* Payload Inspector Modal */}
      {selectedRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setSelectedRow(null)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-zinc-200 dark:border-white/[0.12] bg-white dark:bg-[#121218] p-5 shadow-2xl max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-white/[0.08] pb-3">
              <div>
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Meta CAPI Payload Inspector — {selectedRow.event_name}
                </h4>
                <p className="text-xs font-mono text-zinc-500">{selectedRow.event_id}</p>
              </div>
              <button
                type="button"
                aria-label="Close payload inspector"
                onClick={() => setSelectedRow(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <div className="text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                  Request Payload (POST /{"{pixel_id}"}/events)
                </div>
                <pre className="overflow-x-auto rounded-lg border border-white/[0.06] bg-[#08080c] p-3.5 text-[11px] text-emerald-300 font-mono">
                  {JSON.stringify(selectedRow.payload, null, 2)}
                </pre>
              </div>
              <div>
                <div className="text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                  Response ({selectedRow.status} · HTTP {selectedRow.http_status})
                </div>
                <pre className="overflow-x-auto rounded-lg border border-white/[0.06] bg-[#08080c] p-3.5 text-[11px] text-emerald-300 font-mono">
                  {JSON.stringify(selectedRow.response, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
