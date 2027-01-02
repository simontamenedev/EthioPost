"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, History, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";

import { Button } from "../../../../components/ui/button";
import { api, errorMessage } from "../../../../lib/api/client";
import { useIsAdmin } from "../../../../lib/auth/use-auth";
import { cn } from "../../../../lib/utils";

type Action = "create" | "update" | "delete";

type Entry = {
  id: string;
  at: string;
  user: string;
  action: Action;
  kind: string;
  record: string;
  changes: { field: string; old: unknown; new: unknown }[];
};

type Page = { items: Entry[]; total: number };

const ACTION = {
  create: { label: "Added", verb: "added", icon: Plus, dot: "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300" },
  update: { label: "Changed", verb: "changed", icon: Pencil, dot: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300" },
  delete: { label: "Deleted", verb: "deleted", icon: Trash2, dot: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300" },
};

const MODELS = [
  ["CrmOrganization", "Organizations"],
  ["CrmContact", "Contacts"],
  ["CrmAction", "Next actions"],
  ["CrmAccountOwner", "Owners"],
  ["CrmUseCase", "Use cases"],
  ["CrmWorkstream", "Workstreams"],
  ["CrmScoringConfig", "Scoring settings"],
];

const words = (k: string) => k.replace(/_id$/, "").replace(/_/g, " ");

const show = (v: unknown) =>
  v == null || v === "" ? "empty" : typeof v === "object" ? JSON.stringify(v) : String(v);

function dayLabel(at: string): string {
  const d = new Date(at);
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** Consecutive entries from the same day share one heading. */
function byDay(entries: Entry[]) {
  const groups: { day: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const day = dayLabel(e.at);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(e);
    else groups.push({ day, items: [e] });
  }
  return groups;
}

function HistoryItem({ entry: e }: { entry: Entry }) {
  const [all, setAll] = useState(false);
  const a = ACTION[e.action];
  const Icon = a?.icon ?? History;
  const changes = all ? e.changes : e.changes.slice(0, 3);

  return (
    <li className="relative pb-4 pl-10 last:pb-1">
      <span className={cn("absolute left-0 top-0 flex size-7 items-center justify-center rounded-full", a?.dot ?? "bg-slate-100")}>
        <Icon size={13} />
      </span>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="break-words text-[13px]">
          <b>{e.user}</b> {a?.verb ?? e.action}{" "}
          <span className="text-slate-500 dark:text-white/60">{e.kind}</span>{" "}
          <b>{e.record}</b>
        </p>
        <time className="text-slate-500 dark:text-white/60" title={new Date(e.at).toLocaleString()}>
          {new Date(e.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
        </time>
      </div>

      {changes.length > 0 && (
        <ul className="mt-1.5 space-y-1 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-white/5">
          {changes.map((c) => (
            <li key={c.field} className="flex flex-wrap items-center gap-1.5 break-all">
              <span className="font-semibold capitalize">{words(c.field)}</span>
              {e.action === "update" && (
                <>
                  <span className="rounded bg-red-50 px-1.5 text-red-700 line-through dark:bg-red-500/15 dark:text-red-300">
                    {show(c.old)}
                  </span>
                  <span aria-label="changed to">→</span>
                </>
              )}
              <span className="rounded bg-green-50 px-1.5 text-green-700 dark:bg-green-500/15 dark:text-green-300">
                {show(c.new)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {e.changes.length > 3 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 font-medium text-[#2c317b] hover:underline dark:text-sky-300">
          {all ? "Show less" : `Show ${e.changes.length - 3} more`}
        </button>
      )}
    </li>
  );
}

export function OrganizationsAuditLog() {
  const isAdmin = !!useIsAdmin();

  const [open, setOpen] = useState(true);
  const [action, setAction] = useState("");
  const [model, setModel] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [sizeInput, setSizeInput] = useState("25");

  const log = useQuery({
    queryKey: ["crm", "audit-logs", action, model, page, size],
    queryFn: () =>
      api<Page>("/crm/audit-logs", {
        query: { page, page_size: size, ...(action && { action }), ...(model && { model }) },
      }),
    enabled: open && isAdmin,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

  if (!isAdmin) return null;

  const entries = log.data?.items ?? [];
  const total = log.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / size));

  const select = "rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-white/20 dark:bg-[#161a5c]";

  const validSize = (value: string) => {
    const n = Number(value);
    return value.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= 500;
  };

  const handleSizeChange = (value: string) => {
    setSizeInput(value);
    if (validSize(value)) {
      setSize(Number(value));
      setPage(1);
    }
  };

  return (
    <section
      className={cn(
        "flex flex-col rounded-xl border border-slate-200 bg-white text-xs shadow-sm dark:border-white/15 dark:bg-[#161a5c] dark:text-white",
        open && "", // fills the screen below the top bar
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1 text-sm font-bold text-[#2c317b] dark:text-white"
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <History size={14} /> History
        </button>

        {open && (
          <div className="flex flex-wrap gap-2">
            <select aria-label="Filter by action" className={select} value={action}
              onChange={(e) => { setAction(e.target.value); setPage(1); }}>
              <option value="">All actions</option>
              {Object.entries(ACTION).map(([v, a]) => <option key={v} value={v}>{a.label}</option>)}
            </select>
            <select aria-label="Filter by record type" className={select} value={model}
              onChange={(e) => { setModel(e.target.value); setPage(1); }}>
              <option value="">All records</option>
              {MODELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <button type="button" aria-label="Refresh" className={select} onClick={() => void log.refetch()}>
              <RefreshCw size={12} className={cn(log.isFetching && "animate-spin")} />
            </button>
          </div>
        )}
      </div>

      {open && (
        <div className="min-h-0 flex-1 overflow-auto border-t border-slate-200 dark:border-white/15">
          {log.error ? (
            <p className="p-4 text-red-600">{errorMessage(log.error)}</p>
          ) : log.isPending ? (
            <p className="p-4 text-slate-500">Loading…</p>
          ) : entries.length === 0 ? (
            <p className="p-4 text-slate-500">No activity matches these filters.</p>
          ) : (
            byDay(entries).map((g) => (
              <div key={g.items[0].id}>
                <h3 className="sticky top-0 z-10 bg-white px-4 py-2 font-semibold text-slate-500 dark:bg-[#161a5c] dark:text-white/60">
                  {g.day}
                </h3>
                {/* the line behind the dots */}
                <ol className="relative mx-4 before:absolute before:bottom-2 before:left-3.5 before:top-2 before:w-px before:bg-slate-200 dark:before:bg-white/15">
                  {g.items.map((e) => <HistoryItem key={e.id} entry={e} />)}
                </ol>
              </div>
            ))
          )}
        </div>
      )}

      {open && total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 dark:border-white/15">
          <span>
            {(page - 1) * size + 1} to {Math.min(page * size, total)} of {total}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              Rows:
              <input
                type="number" min={1} max={500} step={1} aria-label="Rows per page"
                value={sizeInput}
                onChange={(e) => handleSizeChange(e.target.value)}
                onBlur={() => { if (!validSize(sizeInput)) setSizeInput(String(size)); }}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                className="w-20 rounded border border-slate-300 bg-transparent px-2 py-1 outline-none focus:border-blue-500 dark:border-white/20 dark:bg-[#161a5c]"
              />
            </label>
            <Button disabled={page <= 1} onClick={() => setPage(1)}>First</Button>
            <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>Page {page} of {pages}</span>
            <Button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            <Button disabled={page >= pages} onClick={() => setPage(pages)}>Last</Button>
          </div>
        </div>
      )}
    </section>
  );
}