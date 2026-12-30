"use client";

import { CSSProperties, Fragment, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Columns3, Inbox, TriangleAlert } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "./button";
import { card } from "./styles";

export type Column<T> = {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Field name sent to the API for server-side sorting. */
  sortKey?: string;
  /** Value for in-browser sorting. Defaults to row[key], then row[`${key}_at`]. */
  sortValue?: (row: T) => string | number | null | undefined;
};

export type Sort = { key: string; dir: "asc" | "desc" } | null;

type DataTableProps<T> = {
  columns: Column<T>[];
  rows: T[] | undefined;
  getRowId: (row: T) => string;
  isLoading?: boolean;
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyHint?: string;
  /** Renders the right-hand actions cell; omit (or return null) for read-only tables. */
  renderActions?: (row: T) => ReactNode;
  /** Renders a narrow first column (e.g. an expand chevron) before all other columns. */
  renderExpandToggle?: (row: T) => ReactNode;
  /** Return content to show a full-width row under `row`; return null/undefined while collapsed. */
  renderExpanded?: (row: T) => ReactNode;
  /** Inline style for a data row, e.g. a tint taken from a status color. */
  rowStyle?: (row: T) => CSSProperties | undefined;
  page: number; // zero-based
  pageSize: number;
  hasNext: boolean;
  onPageChange: (page: number) => void;
  /** Omit to hide the "Rows per page" selector. */
  onPageSizeChange?: (size: number) => void;
  /** Pass both to sort on the server; omit to sort the loaded rows in the browser. */
  sort?: Sort;
  onSortChange?: (sort: Sort) => void;
};

const PAGE_SIZE_OPTIONS = [10, 20, 50];
const cellBase = "px-4 py-3.5 text-sm text-slate-700 dark:text-white/80";
const headBase = "px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-white/60";
const control = "h-8 border border-slate-200 bg-transparent px-2 text-xs dark:border-white/10 dark:bg-slate-900";

function getSortValue<T>(row: T, column: Column<T>) {
  if (column.sortValue) return column.sortValue(row);
  const record = row as Record<string, unknown>;
  return (record[column.key] ?? record[`${column.key}_at`]) as string | number | null | undefined;
}

export function DataTable<T>({
  columns, rows, getRowId, isLoading, isError, errorMessage, onRetry,
  emptyTitle = "Nothing here yet", emptyHint, renderActions, renderExpandToggle, renderExpanded,
  rowStyle, page, pageSize, hasNext, onPageChange, onPageSizeChange,
  sort: serverSort, onSortChange,
}: DataTableProps<T>) {
  const [localSort, setLocalSort] = useState<Sort>(null);
  const isServerSort = Boolean(onSortChange);
  const sort = isServerSort ? (serverSort ?? null) : localSort;
  // Storing hidden keys means every column is selected by default.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [pickerOpen, setPickerOpen] = useState(false);

  const visibleColumns = columns.filter((c) => !hidden.has(c.key));
  const hasActions = Boolean(renderActions);
  const hasToggle = Boolean(renderExpandToggle);
  // +1 for the "#" column
  const colSpan = visibleColumns.length + 1 + (hasActions ? 1 : 0) + (hasToggle ? 1 : 0);

  const sortColumn = visibleColumns.find((c) => c.key === sort?.key);
  const sortedRows =
    !isServerSort && rows && sort && sortColumn
      ? [...rows].sort((a, b) => {
          const x = getSortValue(a, sortColumn);
          const y = getSortValue(b, sortColumn);
          // empty values always go last
          if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
          const result = String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
          return sort.dir === "asc" ? result : -result;
        })
      : rows;

  // server: asc ↔ desc. browser: asc → desc → original order
  function toggleSort(key: string) {
    let next: Sort = { key, dir: "asc" };
    if (sort?.key === key) {
      if (sort.dir === "asc") next = { key, dir: "desc" };
      else if (!isServerSort) next = null;
    }
    (onSortChange ?? setLocalSort)(next);
  }

  function toggleColumn(key: string) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className={cn(card, "overflow-hidden")}>
      <div className="border-b border-slate-200 px-4 py-2 dark:border-white/10">
        <div className="flex justify-end">
          <Button size="sm" icon={<Columns3 size={15} />} aria-expanded={pickerOpen} onClick={() => setPickerOpen((open) => !open)}>
            Columns
          </Button>
        </div>
        {pickerOpen && (
          <div className="flex flex-wrap justify-end gap-4 pt-2">
            {columns.map((c) => {
              const checked = !hidden.has(c.key);
              return (
                <label key={c.key} className="flex items-center gap-2 text-sm text-slate-700 dark:text-white/80">
                  <input
                    type="checkbox"
                    checked={checked}
                    // keep at least one column visible
                    disabled={checked && visibleColumns.length === 1}
                    onChange={() => toggleColumn(c.key)}
                  />
                  {c.header}
                </label>
              );
            })}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/5">
              {hasToggle && (
                <th scope="col" className="w-px py-3 pl-3 pr-0">
                  <span className="sr-only">Expand</span>
                </th>
              )}
              <th scope="col" className={cn(headBase, "w-px")}>#</th>
              {visibleColumns.map((c) => {
                const dir = sort?.key === c.key ? sort.dir : undefined;
                const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}
                    className={cn(headBase, c.className)}
                  >
                    {isServerSort && !c.sortKey ? (
                      c.header
                    ) : (
                      <button type="button" onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 uppercase">
                        {c.header}
                        <Icon size={13} aria-hidden className={dir ? undefined : "opacity-40"} />
                      </button>
                    )}
                  </th>
                );
              })}
              {hasActions && <th scope="col" className={cn(headBase, "w-px text-right")}>Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/10">
            {isLoading &&
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={`sk-${i}`} aria-hidden>
                  {Array.from({ length: colSpan }).map((__, j) => (
                    <td key={j} className="px-4 py-4"><div className="h-4 w-full max-w-[160px] animate-pulse bg-slate-200 dark:bg-white/10" /></td>
                  ))}
                </tr>
              ))}

            {!isLoading && isError && (
              <tr>
                <td colSpan={colSpan} className="px-4 py-12 text-center">
                  <TriangleAlert className="mx-auto text-red-500" size={26} />
                  <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-white">Couldn’t load data</p>
                  <p className="mt-1 text-xs text-slate-600 dark:text-white/70">{errorMessage}</p>
                  {onRetry && <Button size="sm" className="mt-4" onClick={onRetry}>Try again</Button>}
                </td>
              </tr>
            )}

            {!isLoading && !isError && rows?.length === 0 && (
              <tr>
                <td colSpan={colSpan} className="px-4 py-12 text-center">
                  <Inbox className="mx-auto text-slate-400 dark:text-white/40" size={28} />
                  <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-white">
                    {page > 0 ? "No rows on this page" : emptyTitle}
                  </p>
                  {page > 0 ? (
                    <Button size="sm" className="mt-4" onClick={() => onPageChange(0)}>Go to first page</Button>
                  ) : (
                    emptyHint && <p className="mt-1 text-xs text-slate-600 dark:text-white/70">{emptyHint}</p>
                  )}
                </td>
              </tr>
            )}

            {!isLoading && !isError && sortedRows?.map((row, index) => {
              const expanded = renderExpanded?.(row);
              const style = rowStyle?.(row);
              return (
                <Fragment key={getRowId(row)}>
                  <tr
                    style={style}
                    className={cn(
                      "transition-colors",
                      // an inline tint overrides hover:bg-*, so tinted rows darken slightly instead
                      style ? "hover:brightness-95 dark:hover:brightness-110" : "hover:bg-slate-50 dark:hover:bg-white/5",
                    )}
                  >
                    {hasToggle && <td className="w-px py-3.5 pl-3 pr-0">{renderExpandToggle?.(row)}</td>}
                    <td className={cn(cellBase, "w-px tabular-nums")}>{page * pageSize + index + 1}</td>
                    {visibleColumns.map((c) => (
                      <td key={c.key} className={cn(cellBase, c.className)}>{c.cell(row)}</td>
                    ))}
                    {hasActions && <td className={cn(cellBase, "text-right")}>{renderActions?.(row)}</td>}
                  </tr>
                  {expanded && (
                    <tr className="bg-slate-50/60 dark:bg-white/[0.03]">
                      <td colSpan={colSpan} className="px-4 py-4">{expanded}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 dark:border-white/10">
        <p className="text-xs text-slate-600 dark:text-white/70">
          Page {page + 1}{rows && rows.length > 0 ? ` · ${page * pageSize + 1}–${page * pageSize + rows.length}` : ""}
        </p>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-white/70">
          {onPageSizeChange && (
            <label className="flex items-center gap-2">
              Rows per page
              <select value={pageSize} onChange={(e) => onPageSizeChange(Number(e.target.value))} className={control}>
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </label>
          )}
          <form
            key={page}
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const value = Number(new FormData(e.currentTarget).get("page"));
              if (Number.isInteger(value) && value >= 1) onPageChange(value - 1);
            }}
          >
            <label className="flex items-center gap-2">
              Go to page
              <input name="page" type="number" min={1} defaultValue={page + 1} className={cn(control, "w-16")} />
            </label>
            <button type="submit" className={control}>Go</button>
          </form>
          <div className="flex gap-2">
            <Button size="sm" aria-label="Previous page" icon={<ChevronLeft size={15} />} disabled={page === 0} onClick={() => onPageChange(page - 1)}>Prev</Button>
            <Button size="sm" aria-label="Next page" disabled={!hasNext} onClick={() => onPageChange(page + 1)}>
              Next <ChevronRight size={15} />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}