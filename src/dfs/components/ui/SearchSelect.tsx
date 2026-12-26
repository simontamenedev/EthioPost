"use client";
import clsx from "clsx";
import { ArrowDown, ArrowUp, ChevronDown, Search } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useDebounced } from "../../hooks/useDebounce";
import { inputCls } from "./Field";
import { Pagination } from "./Pagination";

export type ListParams = { q: string; sort: string; page: number; page_size: number };
type ListResult<T> = {
  data?: { items: T[]; total: number };
  isLoading: boolean;
  error?: { message: string } | null;
};

type Props<T extends { id: string }> = {
  value: string;                 // selected id ("" = none)
  selectedLabel?: string;        // the selected row may not be on the current page
  onChange: (id: string | null, item: T | null) => void;
  useList: (p: ListParams) => ListResult<T>;
  getLabel: (item: T) => string;
  getSubLabel?: (item: T) => string | null | undefined;
  getMeta?: (item: T) => string | null | undefined;
  sortOptions?: { value: string; label: string }[]; // first one is the default
  placeholder?: string;
  searchPlaceholder?: string;
  clearLabel?: string;
  disabled?: boolean;
};

const PANEL_MIN_WIDTH = 340;
const PANEL_MAX_HEIGHT = 480;
const GAP = 4;
const MARGIN = 8;

export default function SearchSelect<T extends { id: string }>({
  value, selectedLabel, onChange, useList, getLabel, getSubLabel, getMeta,
  sortOptions, placeholder = "Choose…", searchPlaceholder = "Search…", clearLabel = "Clear selection",
  disabled = false,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sortKey, setSortKey] = useState(sortOptions?.[0]?.value ?? "");
  const [desc, setDesc] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const search = useDebounced(q);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const list = useList({
    q: search, sort: sortKey ? (desc ? `-${sortKey}` : sortKey) : "", page, page_size: pageSize,
  });

  const close = useCallback(() => { setOpen(false); setQ(""); setPage(1); }, []);

  // If the field becomes disabled while open, close it.
  useEffect(() => { if (disabled && open) close(); }, [disabled, open, close]);

  // Place the panel under the trigger (or above it when there is more room), clamped to the viewport.
  const place = useCallback(() => {
    const el = anchor.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - MARGIN;
    const above = r.top - MARGIN;
    const up = below < 320 && above > below;
    const width = Math.min(Math.max(r.width, PANEL_MIN_WIDTH), window.innerWidth - MARGIN * 2);
    const left = Math.min(Math.max(MARGIN, r.left), window.innerWidth - width - MARGIN);
    setPos({
      left, width,
      maxHeight: Math.min(PANEL_MAX_HEIGHT, (up ? above : below) - GAP),
      ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true); // capture: also fires when the modal body scrolls
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, place]);

  // Close when clicking outside the trigger and the (portalled) panel.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !panel.current?.contains(t)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);

  const pick = (item: T | null) => { onChange(item?.id ?? null, item); close(); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // preventDefault stops the native <dialog> from also closing the modal on Escape.
    if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(); }
    // Enter inside the dropdown's inputs must not submit the surrounding form.
    if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault();
  };

  return (
    <div onKeyDown={onKeyDown}>
      <div ref={anchor} className="relative">
        {open ? (
          // The trigger becomes the search box, so there is only one input.
          <>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-black/40" aria-hidden />
            <input
              autoFocus value={q} aria-label={searchPlaceholder}
              placeholder={value && selectedLabel ? selectedLabel : searchPlaceholder}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
              className={`${inputCls} pl-9 pr-9`}
            />
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 rotate-180 text-black/40" aria-hidden />
          </>
        ) : (
          <button
            type="button" aria-expanded={false} disabled={disabled} onClick={() => setOpen(true)}
            className={`${inputCls} flex items-center justify-between text-left disabled:cursor-not-allowed disabled:opacity-60`}
          >
            <span className={value ? "" : "text-black/40"}>{value ? selectedLabel || "Selected" : placeholder}</span>
            <ChevronDown className="h-4 w-4 text-black/40" aria-hidden />
          </button>
        )}
      </div>

      {open && pos && createPortal(
        <div
          ref={panel} style={pos}
          className="fixed z-50 flex flex-col rounded-xl border border-black/10 bg-white p-3 shadow-lg"
        >
          {sortOptions && sortOptions.length > 0 && (
            <div className="mb-2 flex shrink-0 items-center gap-2 text-sm">
              <span className="text-black/50">Sort by</span>
              <select
                aria-label="Sort by" value={sortKey}
                onChange={(e) => { setSortKey(e.target.value); setPage(1); }}
                className="flex-1 rounded-lg border border-black/10 bg-white px-2 py-1.5"
              >
                {sortOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <button
                type="button" onClick={() => { setDesc(!desc); setPage(1); }}
                aria-label={desc ? "Descending" : "Ascending"} title={desc ? "Descending" : "Ascending"}
                className="rounded-lg border border-black/10 p-2 hover:bg-black/5"
              >
                {desc ? <ArrowDown className="h-4 w-4" aria-hidden /> : <ArrowUp className="h-4 w-4" aria-hidden />}
              </button>
            </div>
          )}

          {/* The only scrollable area. */}
          <ul className="min-h-24 flex-1 overflow-y-auto">
            {list.isLoading && <li className="p-3 text-sm text-black/50">Loading…</li>}
            {list.error && <li role="alert" className="p-3 text-sm text-red-700">{list.error.message}</li>}
            {!list.isLoading && list.data?.items.length === 0 && <li className="p-3 text-sm text-black/50">No results.</li>}
            {list.data?.items.map((it, i) => (
              <li key={it.id}>
                <button
                  type="button" onClick={() => pick(it)}
                  className={clsx("flex w-full gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-black/5", it.id === value && "bg-black/5")}
                >
                  <span className="w-8 tabular-nums text-black/40">{(page - 1) * pageSize + i + 1}</span>
                  <span className="flex-1">
                    <span className="block font-medium">{getLabel(it)}</span>
                    {getSubLabel?.(it) && <span className="block text-xs text-black/50">{getSubLabel(it)}</span>}
                  </span>
                  {getMeta?.(it) && <span className="text-xs text-black/50">{getMeta(it)}</span>}
                </button>
              </li>
            ))}
          </ul>

          <div className="shrink-0">
            <Pagination
              page={page} pageSize={pageSize} total={list.data?.total ?? 0}
              onPageChange={setPage}
              onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
            />
            {value && <button type="button" onClick={() => pick(null)} className="mt-2 text-xs underline">{clearLabel}</button>}
          </div>
        </div>,
        anchor.current?.closest("dialog") ?? document.body, // inside the modal's top layer
      )}
    </div>
  );
}