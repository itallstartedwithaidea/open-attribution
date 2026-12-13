import { useEffect, useState } from "react";
import { Plus, Save, Trash2, Upload } from "lucide-react";
import { api, exportRowsToCsv, fmtCurrency, fmtCurrencyExact, fmtNumber, fmtPct } from "../api";
import { DataTable, type ColumnDef } from "../components/DataTable";
import type { CogsResponse, FixedCostRow, SkuCogsRow } from "../types";

interface CogsViewProps {
  onMutated: () => void;
}

export function CogsView({ onMutated }: CogsViewProps) {
  const [data, setData] = useState<CogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Global settings form
  const [defaultCogsPct, setDefaultCogsPct] = useState("26");
  const [paymentFeePct, setPaymentFeePct] = useState("2.9");
  const [paymentFeeFixed, setPaymentFeeFixed] = useState("0.30");
  const [shippingCost, setShippingCost] = useState("7.80");

  // Inline SKU edits map: sku -> draft unit_cogs string
  const [skuDrafts, setSkuDrafts] = useState<Record<string, string>>({});

  // New SKU form
  const [newSku, setNewSku] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newUnitCogs, setNewUnitCogs] = useState("");
  const [newRetail, setNewRetail] = useState("");

  // New Fixed Cost form
  const [fcName, setFcName] = useState("");
  const [fcCat, setFcCat] = useState("Operating");
  const [fcAmt, setFcAmt] = useState("");

  const flash = (text: string, type: "ok" | "err" = "ok") => {
    setNotice({ type, text });
    if (type === "ok") {
      setTimeout(() => {
        setNotice((cur) => (cur?.text === text ? null : cur));
      }, 4000);
    }
  };

  const load = () => {
    setLoading(true);
    api
      .cogs()
      .then((res) => {
        setData(res);
        setDefaultCogsPct(String(res.cost_settings.default_cogs_pct ?? 26));
        setPaymentFeePct(String(res.cost_settings.payment_fee_pct ?? 2.9));
        setPaymentFeeFixed(String(res.cost_settings.payment_fee_fixed ?? 0.3));
        setShippingCost(String(res.cost_settings.default_shipping_cost ?? 7.8));
        const drafts: Record<string, string> = {};
        for (const s of res.skus) {
          drafts[s.sku] = String(s.unit_cogs);
        }
        setSkuDrafts(drafts);
      })
      .catch((err) => {
        flash(err instanceof Error ? err.message : String(err), "err");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const parseNum = (raw: string, fallback: number): number => {
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : fallback;
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.updateCostSettings({
        default_cogs_pct: parseNum(defaultCogsPct, 26),
        payment_fee_pct: parseNum(paymentFeePct, 2.9),
        payment_fee_fixed: parseNum(paymentFeeFixed, 0.3),
        default_shipping_cost: parseNum(shippingCost, 7.5),
      });
      flash("Cost assumptions saved & SQL profit models recomputed.");
      load();
      onMutated();
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err), "err");
    }
  };

  const handleSaveSku = async (sku: string) => {
    const val = parseFloat(skuDrafts[sku]);
    if (!Number.isFinite(val) || val < 0) {
      flash(`Unit COGS for ${sku} must be a non-negative number.`, "err");
      return;
    }
    try {
      await api.updateSkuCogs(sku, { unit_cogs: val });
      flash(`Updated COGS for ${sku} to ${fmtCurrencyExact(val)} & recomputed P&L.`);
      load();
      onMutated();
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err), "err");
    }
  };

  const handleDeleteSku = async (sku: string) => {
    try {
      await api.deleteSkuCogs(sku);
      flash(`Removed SKU ${sku} & recomputed P&L.`);
      load();
      onMutated();
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err), "err");
    }
  };

  const handleAddSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSku.trim() || !newTitle.trim()) {
      flash("SKU code and product title are required.", "err");
      return;
    }
    const unitCogs = parseNum(newUnitCogs, 0);
    const retailPrice = parseNum(newRetail, 0);
    if (unitCogs < 0 || retailPrice < 0) {
      flash("Unit COGS and retail price must be non-negative.", "err");
      return;
    }
    try {
      await api.createSkuCogs({
        sku: newSku.trim().toUpperCase(),
        product_title: newTitle.trim(),
        unit_cogs: unitCogs,
        retail_price: retailPrice,
      });
      setNewSku("");
      setNewTitle("");
      setNewUnitCogs("");
      setNewRetail("");
      flash("SKU added & SQL models recomputed.");
      load();
      onMutated();
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err), "err");
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await api.uploadSkuCsv(file);
      flash(`Imported ${res.imported} SKUs from CSV & recomputed P&L.`);
      load();
      onMutated();
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err), "err");
    } finally {
      e.target.value = "";
    }
  };

  const handleAddFixedCost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fcName.trim()) {
      flash("Fixed expense name is required.", "err");
      return;
    }
    const amt = parseNum(fcAmt, 0);
    if (amt < 0) {
      flash("Monthly amount must be non-negative.", "err");
      return;
    }
    try {
      await api.createFixedCost({
        name: fcName.trim(),
        category: fcCat.trim() || "Operating",
        monthly_amount: amt,
        active: true,
      });
      setFcName("");
      setFcAmt("");
      flash("Fixed monthly cost added & P&L recomputed.");
      load();
      onMutated();
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err), "err");
    }
  };

  const handleToggleFixed = async (fc: FixedCostRow) => {
    try {
      await api.updateFixedCost(fc.id, {
        name: fc.name,
        category: fc.category,
        monthly_amount: fc.monthly_amount,
        active: !fc.active,
      });
      flash(`${fc.name} ${fc.active ? "paused" : "activated"} & P&L recomputed.`);
      load();
      onMutated();
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err), "err");
    }
  };

  const handleDeleteFixed = async (id: string) => {
    try {
      await api.deleteFixedCost(id);
      flash("Fixed cost removed & P&L recomputed.");
      load();
      onMutated();
    } catch (err) {
      flash(err instanceof Error ? err.message : String(err), "err");
    }
  };

  const totalMonthlyFixed = (data?.fixed_costs || [])
    .filter((f) => f.active)
    .reduce((acc, f) => acc + f.monthly_amount, 0);

  const skuColumns: ColumnDef<SkuCogsRow>[] = [
    {
      key: "sku",
      header: "SKU",
      render: (r) => <span className="font-mono font-semibold text-emerald-400">{r.sku}</span>,
    },
    {
      key: "product_title",
      header: "Product",
      render: (r) => <span className="font-medium text-zinc-900 dark:text-zinc-50">{r.product_title}</span>,
    },
    {
      key: "retail_price",
      header: "Retail Price",
      align: "right",
      render: (r) => fmtCurrencyExact(r.retail_price),
    },
    {
      key: "unit_cogs",
      header: "Unit COGS ($)",
      align: "right",
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <input
            type="number"
            step="0.01"
            value={skuDrafts[r.sku] ?? String(r.unit_cogs)}
            onChange={(e) => setSkuDrafts((d) => ({ ...d, [r.sku]: e.target.value }))}
            className="w-20 rounded border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-2 py-1 text-right text-xs tabular-nums text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => handleSaveSku(r.sku)}
            title="Save COGS"
            aria-label={`Save COGS for ${r.sku}`}
            className="rounded bg-emerald-600 hover:bg-emerald-500 p-1 text-white"
          >
            <Save className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => handleDeleteSku(r.sku)}
            title="Delete SKU"
            aria-label={`Delete SKU ${r.sku}`}
            className="rounded p-1 text-zinc-400 hover:text-rose-500"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      ),
    },
    {
      key: "gross_margin_pct",
      header: "Product Margin",
      align: "right",
      render: (r) => (
        <span
          className={`font-semibold ${
            r.gross_margin_pct >= 72 ? "text-emerald-500" : "text-amber-500"
          }`}
        >
          {fmtPct(r.gross_margin_pct)}
        </span>
      ),
    },
    {
      key: "units_sold",
      header: "Units Sold",
      align: "right",
      render: (r) => fmtNumber(r.units_sold),
    },
    {
      key: "total_revenue",
      header: "SKU Revenue",
      align: "right",
      render: (r) => fmtCurrency(r.total_revenue),
    },
  ];

  const fixedColumns: ColumnDef<FixedCostRow>[] = [
    {
      key: "name",
      header: "Expense Name",
      render: (r) => <span className="font-medium text-zinc-900 dark:text-zinc-50">{r.name}</span>,
      footer: "Active Monthly Total",
    },
    {
      key: "category",
      header: "Category",
      render: (r) => (
        <span className="rounded bg-zinc-100 dark:bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
          {r.category}
        </span>
      ),
    },
    {
      key: "monthly_amount",
      header: "Monthly ($)",
      align: "right",
      render: (r) => fmtCurrency(r.monthly_amount),
      footer: fmtCurrency(totalMonthlyFixed),
    },
    {
      key: "daily_prorated",
      header: "Daily Prorated",
      align: "right",
      sortValue: (r) => r.monthly_amount / 30.4375,
      render: (r) => fmtCurrencyExact(r.monthly_amount / 30.4375),
      footer: fmtCurrencyExact(totalMonthlyFixed / 30.4375),
    },
    {
      key: "active",
      header: "Status",
      align: "right",
      sortable: false,
      render: (r) => (
        <div className="inline-flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleToggleFixed(r)}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              r.active
                ? "bg-emerald-500/15 text-emerald-500"
                : "bg-zinc-500/15 text-zinc-400"
            }`}
          >
            {r.active ? "Active" : "Paused"}
          </button>
          <button
            type="button"
            onClick={() => handleDeleteFixed(r.id)}
            className="text-zinc-400 hover:text-rose-500"
            title="Delete fixed cost"
            aria-label={`Delete ${r.name}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            notice.type === "err"
              ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Global Unit Economics Settings */}
      <form
        onSubmit={handleSaveSettings}
        className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-5 shadow-sm dark:shadow-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Global P&L Cost Assumptions
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Applied automatically by <code className="font-mono">01_stg_orders.sql</code> — saving recomputes your entire P&L immediately.
            </p>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
          >
            <Save className="h-3.5 w-3.5" />
            Save & Recompute
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
              Default COGS % (Unmapped SKUs)
            </label>
            <input
              type="number"
              step="0.1"
              value={defaultCogsPct}
              onChange={(e) => setDefaultCogsPct(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-2 text-xs tabular-nums text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
              Payment Processing Fee (%)
            </label>
            <input
              type="number"
              step="0.05"
              value={paymentFeePct}
              onChange={(e) => setPaymentFeePct(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-2 text-xs tabular-nums text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
              Payment Fixed Fee ($ / order)
            </label>
            <input
              type="number"
              step="0.01"
              value={paymentFeeFixed}
              onChange={(e) => setPaymentFeeFixed(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-2 text-xs tabular-nums text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
              Default Shipping Cost ($ / order)
            </label>
            <input
              type="number"
              step="0.10"
              value={shippingCost}
              onChange={(e) => setShippingCost(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-3 py-2 text-xs tabular-nums text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>
      </form>

      {/* SKU COGS Table */}
      <DataTable
        title="Per-SKU Landed COGS Table"
        subtitle="Edit any SKU unit cost inline or bulk-upload a CSV (columns: sku, product_title, unit_cogs, retail_price)"
        rows={data?.skus || []}
        columns={skuColumns}
        rowKey={(r) => r.sku}
        searchPlaceholder="Filter SKU or product..."
        searchText={(r) => `${r.sku} ${r.product_title}`}
        defaultSortKey="total_revenue"
        defaultSortDir="desc"
        exportHref={api.cogsExportUrl()}
        emptyMessage={loading ? "Loading SKUs..." : "No SKUs configured."}
        headerRight={
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#181822] px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#20202d]">
            <Upload className="h-3.5 w-3.5" />
            Import CSV
            <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
          </label>
        }
      />

      {/* Add SKU Row */}
      <form
        onSubmit={handleAddSku}
        className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-4 shadow-sm dark:shadow-none flex flex-wrap items-end gap-3"
      >
        <div className="w-full sm:w-36">
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">New SKU</label>
          <input
            type="text"
            placeholder="AUR-RING-03"
            value={newSku}
            onChange={(e) => setNewSku(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <div className="w-full sm:flex-1 sm:min-w-[180px]">
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Product Title</label>
          <input
            type="text"
            placeholder="18k Gold Stack Ring"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <div className="w-[calc(50%-0.375rem)] sm:w-28">
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Unit COGS ($)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="24.00"
            value={newUnitCogs}
            onChange={(e) => setNewUnitCogs(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <div className="w-[calc(50%-0.375rem)] sm:w-28">
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Retail ($)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="110.00"
            value={newRetail}
            onChange={(e) => setNewRetail(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-900 dark:bg-emerald-600 hover:bg-zinc-800 dark:hover:bg-emerald-500 px-3 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Add SKU
        </button>
      </form>

      {/* Fixed Monthly Costs */}
      <DataTable
        title="Custom Fixed Monthly Costs"
        subtitle="Prorated daily into Net Profit (03_daily_pnl.sql)"
        rows={data?.fixed_costs || []}
        columns={fixedColumns}
        rowKey={(r) => r.id}
        searchPlaceholder="Filter fixed costs..."
        searchText={(r) => `${r.name} ${r.category}`}
        defaultSortKey="monthly_amount"
        defaultSortDir="desc"
        onExportCsv={() => exportRowsToCsv(data?.fixed_costs || [], "fixed_costs.csv")}
      />

      <form
        onSubmit={handleAddFixedCost}
        className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] p-4 shadow-sm dark:shadow-none flex flex-wrap items-end gap-3"
      >
        <div className="w-full sm:flex-1 sm:min-w-[200px]">
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Fixed Expense Name</label>
          <input
            type="text"
            placeholder="e.g. Retention Agency Retainer"
            value={fcName}
            onChange={(e) => setFcName(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <div className="w-[calc(50%-0.375rem)] sm:w-36">
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Category</label>
          <select
            value={fcCat}
            onChange={(e) => setFcCat(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
          >
            <option value="Payroll">Payroll</option>
            <option value="Creative">Creative</option>
            <option value="Software">Software</option>
            <option value="Fulfillment">Fulfillment</option>
            <option value="G&A">G&A</option>
            <option value="Operating">Operating</option>
          </select>
        </div>
        <div className="w-[calc(50%-0.375rem)] sm:w-36">
          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Monthly Amount ($)</label>
          <input
            type="number"
            step="1"
            min="0"
            placeholder="4500"
            value={fcAmt}
            onChange={(e) => setFcAmt(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-50 focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-900 dark:bg-emerald-600 hover:bg-zinc-800 dark:hover:bg-emerald-500 px-3 text-xs font-semibold text-white"
        >
          <Plus className="h-3.5 w-3.5" /> Add Fixed Cost
        </button>
      </form>
    </div>
  );
}
