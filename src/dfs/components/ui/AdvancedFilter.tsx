"use client";
import clsx from "clsx";
import { Search, SlidersHorizontal, ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { inputCls } from "./Field";
import { FilterParams } from "../../lib/query";

export type FilterGroup =
  | { kind: "options"; key: string; label: string; options: { value: string; label: string }[] }
  | { kind: "date-range"; key: string; label: string };

/** options -> selected values;  date-range -> [from, to] (either may be ""). */
export type FilterState = Record<string, string[]>;

export const countActive = (s: FilterState) =>
  Object.values(s).filter((v) => v.some((x) => x !== "")).length;

/** Group → API query params.
 *  Values inside an options group are ORed (repeated key); groups are ANDed. Date ranges use __between / __gte / __lte. */
export function filtersToParams(groups: FilterGroup[], state: FilterState): FilterParams {
  const out: FilterParams = {};
  for (const g of groups) {
    const v = state[g.key] ?? [];
    if (g.kind === "options") {
      if (v.length) out[g.key] = v;
    } else {
      const [from = "", to = ""] = v;
      if (from && to) out[`${g.key}__between`] = `${from},${to}`;
      else if (from) out[`${g.key}__gte`] = from;
      else if (to) out[`${g.key}__lte`] = to;
    }
  }
  return out;
}

const brandText = "text-[var(--brand-primary,#2c317b)] dark:text-[var(--brand-accent-on-dark,#f3ad1c)]";
const muted = "text-slate-500 dark:text-white/55";
const line = "border-slate-200 dark:border-white/10";
const field = "dark:border-white/20 dark:bg-white/5 dark:text-white dark:placeholder:text-white/45 dark:[color-scheme:dark]";

export default function AdvancedFilter({
  groups, value, onChange, className,
}: { groups: FilterGroup[]; value: FilterState; onChange: (next: FilterState) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [needle, setNeedle] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const active = countActive(value);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  // The search box narrows the option lists; groups with no match disappear.
  const visible = useMemo(() => {
    const n = needle.trim().toLowerCase();
    const result: FilterGroup[] = [];
    for (const g of groups) {
      if (g.kind === "date-range") {
        if (!n || g.label.toLowerCase().includes(n)) result.push(g);
        continue;
      }
      const options = n ? g.options.filter((o) => o.label.toLowerCase().includes(n)) : g.options;
      if (options.length) result.push({ ...g, options });
    }
    return result;
  }, [groups, needle]);

  const toggle = (key: string, v: string) => {
    const cur = value[key] ?? [];
    onChange({ ...value, [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const setRange = (key: string, idx: 0 | 1, v: string) => {
    const cur = [...(value[key] ?? ["", ""])];
    cur[idx] = v;
    onChange({ ...value, [key]: cur });
  };

  return (
    <div ref={root} className={clsx("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={clsx(
          "inline-flex h-full items-center gap-2 rounded-xl border bg-white px-4 py-2.5 text-sm font-medium text-slate-800 dark:bg-[#161a4f] dark:text-white",
          open || active
            ? "border-[var(--brand-primary,#2c317b)] dark:border-[var(--brand-accent-on-dark,#f3ad1c)]"
            : "border-slate-300 dark:border-white/20",
        )}
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
        Filters
        {active > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--brand-accent,#f3ad1c)] px-1 text-xs text-[var(--brand-on-accent,#111111)]">{active}</span>}
        <ChevronDown className={clsx("h-4 w-4 transition", open && "rotate-180")} aria-hidden />
      </button>

      {open && (
        <div role="dialog" aria-label="Advanced filters" className={clsx("absolute right-0 top-full z-30 mt-2 w-[min(26rem,92vw)] rounded-2xl border bg-white text-slate-800 shadow-xl dark:bg-[#161a4f] dark:text-white", line)}>
          <div className="flex items-start justify-between px-5 pt-5">
            <div>
              <h3 className={clsx("font-semibold", brandText)}>Advanced filters</h3>
              <p className={clsx("text-xs", muted)}>Select more than one option</p>
            </div>
            {active > 0 && <button type="button" onClick={() => onChange({})} className={clsx("text-sm font-medium underline-offset-2 hover:underline", brandText)}>Clear all</button>}
          </div>

          <div className="px-5 pt-4">
            <div className="relative">
              <Search className={clsx("pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2", muted)} aria-hidden />
              <input value={needle} onChange={(e) => setNeedle(e.target.value)} placeholder="Search filter options…" aria-label="Search filter options" className={clsx(inputCls, "pl-9", field)} />
            </div>
          </div>

          <div className="max-h-72 space-y-5 overflow-y-auto px-5 py-4">
            {visible.length === 0 && <p className={clsx("py-4 text-center text-sm", muted)}>No filter options match.</p>}
            {visible.map((g) => (
              <fieldset key={g.key}>
                <legend className={clsx("mb-2 text-xs font-medium uppercase tracking-wide", muted)}>{g.label}</legend>
                {g.kind === "options" ? (
                  <ul className="space-y-0.5">
                    {g.options.map((o) => (
                      <li key={o.value}>
                        <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-slate-100 dark:hover:bg-white/10">
                          <input type="checkbox" className="h-4 w-4 accent-[var(--brand-accent,#f3ad1c)]" checked={(value[g.key] ?? []).includes(o.value)} onChange={() => toggle(g.key, o.value)} />
                          {o.label}
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <label className={clsx("text-xs", muted)}>From<input type="date" className={clsx(inputCls, "mt-1", field)} value={value[g.key]?.[0] ?? ""} onChange={(e) => setRange(g.key, 0, e.target.value)} /></label>
                    <label className={clsx("text-xs", muted)}>To<input type="date" className={clsx(inputCls, "mt-1", field)} value={value[g.key]?.[1] ?? ""} onChange={(e) => setRange(g.key, 1, e.target.value)} /></label>
                  </div>
                )}
              </fieldset>
            ))}
          </div>

          <p className={clsx("border-t px-5 py-3 text-xs", line, muted)}>
            Options in a group are combined; groups narrow the results.
          </p>
        </div>
      )}
    </div>
  );
}