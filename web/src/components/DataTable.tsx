import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Search } from "lucide-react";

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  sortable?: boolean;
  sortValue?: (row: T) => number | string;
  render: (row: T) => ReactNode;
  footer?: ReactNode;
  className?: string;
}

interface DataTableProps<T> {
  title?: string;
  subtitle?: string;
  rows: T[];
  columns: ColumnDef<T>[];
  rowKey: (row: T, idx: number) => string;
  searchPlaceholder?: string;
  searchText?: (row: T) => string;
  exportHref?: string;
  onExportCsv?: () => void;
  headerRight?: ReactNode;
  defaultSortKey?: string;
  defaultSortDir?: "asc" | "desc";
  onRowClick?: (row: T) => void;
  emptyMessage?: string;
}

export function DataTable<T>({
  title,
  subtitle,
  rows,
  columns,
  rowKey,
  searchPlaceholder = "Filter rows...",
  searchText,
  exportHref,
  onExportCsv,
  headerRight,
  defaultSortKey,
  defaultSortDir = "desc",
  onRowClick,
  emptyMessage = "No matching records.",
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey || null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultSortDir);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const processed = useMemo(() => {
    let list = rows;
    if (query.trim() && searchText) {
      const q = query.trim().toLowerCase();
      list = list.filter((r) => searchText(r).toLowerCase().includes(q));
    }
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col) {
        const getter =
          col.sortValue ||
          ((r: T) => (r as Record<string, unknown>)[sortKey] as number | string | null);
        list = [...list].sort((a, b) => {
          const av = getter(a);
          const bv = getter(b);
          if (av === null || av === undefined) return 1;
          if (bv === null || bv === undefined) return -1;
          if (typeof av === "number" && typeof bv === "number") {
            return sortDir === "asc" ? av - bv : bv - av;
          }
          const cmp = String(av).localeCompare(String(bv));
          return sortDir === "asc" ? cmp : -cmp;
        });
      }
    }
    return list;
  }, [rows, query, searchText, sortKey, sortDir, columns]);

  const hasFooter = columns.some((c) => c.footer !== undefined);

  return (
    <div className="rounded-xl border border-zinc-200 dark:border-white/[0.08] bg-white dark:bg-[#121218] shadow-sm dark:shadow-none overflow-hidden">
      {(title || searchText || exportHref || onExportCsv || headerRight) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-white/[0.07] px-4 py-3.5">
          <div>
            {title && (
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{title}</h3>
            )}
            {subtitle && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {headerRight}
            {searchText && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="h-8 w-44 sm:w-56 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0b0b0f] pl-8 pr-2.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 dark:placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            )}
            {exportHref ? (
              <a
                href={exportHref}
                download
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#181822] px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#20202d] transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>
            ) : onExportCsv ? (
              <button
                type="button"
                onClick={onExportCsv}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#181822] px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#20202d] transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            ) : null}
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-white/[0.07] bg-zinc-50/90 dark:bg-[#0e0e14]">
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                const sortable = col.sortable !== false;
                return (
                  <th
                    key={col.key}
                    onClick={sortable ? () => handleSort(col.key) : undefined}
                    className={`whitespace-nowrap px-3.5 py-2.5 font-semibold text-zinc-600 dark:text-zinc-400 select-none ${
                      col.align === "right" ? "text-right" : "text-left"
                    } ${sortable ? "cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100" : ""} ${
                      col.className || ""
                    }`}
                  >
                    <span
                      className={`inline-flex items-center gap-1 ${
                        col.align === "right" ? "flex-row-reverse" : ""
                      }`}
                    >
                      {col.header}
                      {sortable &&
                        (isSorted ? (
                          sortDir === "asc" ? (
                            <ArrowUp className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-emerald-400" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-35" />
                        ))}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
            {processed.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-8 text-center text-zinc-500 dark:text-zinc-400"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              processed.map((row, idx) => (
                <tr
                  key={rowKey(row, idx)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors hover:bg-zinc-50 dark:hover:bg-white/[0.03] ${
                    onRowClick ? "cursor-pointer" : ""
                  }`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`whitespace-nowrap px-3.5 py-2.5 tabular-nums text-zinc-700 dark:text-zinc-300 ${
                        col.align === "right" ? "text-right" : "text-left"
                      } ${col.className || ""}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {hasFooter && processed.length > 0 && (
            <tfoot>
              <tr className="border-t border-zinc-200 dark:border-white/[0.1] bg-zinc-50 dark:bg-[#0e0e14] font-semibold">
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`whitespace-nowrap px-3.5 py-2.5 tabular-nums text-zinc-900 dark:text-zinc-50 ${
                      col.align === "right" ? "text-right" : "text-left"
                    }`}
                  >
                    {col.footer ?? ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
