"use client";

import {
  memo, useDeferredValue, useEffect, useMemo, useRef, useState,
  type ClipboardEvent, type KeyboardEvent, type PointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Download, Mail, Maximize2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "../../../../components/ui/button";
import { api, errorMessage } from "../../../../lib/api/client";
import { cn } from "../../../../lib/utils";
import type {
  BulkCreateItem, BulkRowError, BulkUpdateItem, CrmOrganization, CrmScoringConfig, CrmTier,
} from "../../../../lib/api/types";
import {
  useBulkCreateOrganizations, useBulkUpdateOrganizations, useCrmOwners, useCrmUseCases,
  useDeleteCrmOrganization, useScoringConfig, useTierColors,
} from "../hooks";
import { ORG_TYPE_OPTIONS, STAGE_OPTIONS, TIER_OPTIONS } from "../options";
import { useIsAdmin } from "../../../../lib/auth/use-auth";
import { OrganizationDetailPanel } from "./organization-detail";
import { exportOrganizations, type ExportFormat } from "./export-organizations";

type Mode = "create" | "update";
type Kind = "text" | "number" | "select" | "multi" | "date" | "readonly";
type Opt = { value: string; label: string };

const KEYS = [
  "name", "org_type", "stage", "stage_note", "tier", "owner", "annual_value_etb", "success_probability",
  "reach_score", "need_score", "network_fit_score", "ease_score", "revenue_score", "weighted_score",
  "use_cases", "next_action", "next_action_date", "status_description", "last_contact_name",
  "blocker", "url", "notes",
] as const;
type ColKey = (typeof KEYS)[number];
type Col = { key: ColKey; label: string; kind: Kind; w: number; options?: Opt[]; modes?: Mode[]; group?: boolean };
type Cells = Record<ColKey, string>; // use_cases = use-case ids joined by "|" ("!name" = unknown name)
type Row = { key: string; id?: string; refNo?: number | null; original?: Cells; cells: Cells; src?: CrmOrganization };
type CellErrors = Partial<Record<ColKey | "_row", string>>;

const COLUMNS: Col[] = [
  { key: "name", label: "Organization / Platform", kind: "text", w: 220 },
  { key: "org_type", label: "Type of Organization", kind: "select", w: 150, options: ORG_TYPE_OPTIONS },
  { key: "use_cases", label: "Potential Last-Mile Use Cases", kind: "multi", w: 240 },
  { key: "owner", label: "Business/Account Owner-Ethiopost", kind: "select", w: 180 },
  { key: "reach_score", label: "Reach", kind: "number", w: 70 },
  { key: "need_score", label: "Need", kind: "number", w: 70 },
  { key: "network_fit_score", label: "Network fit", kind: "number", w: 90 },
  { key: "ease_score", label: "Access", kind: "number", w: 70 },
  { key: "revenue_score", label: "Revenue Potential/Funding Capacity", kind: "number", w: 150 },
  { key: "weighted_score", label: "Weighted Score", kind: "readonly", w: 110 },
  { key: "annual_value_etb", label: "Potential Annual Value of Partner's business ETB", kind: "number", w: 180 },
  { key: "tier", label: "Priority Tier", kind: "select", w: 100, options: TIER_OPTIONS },
  { key: "stage", label: "CRM Stage", kind: "select", w: 170, options: STAGE_OPTIONS },
  { key: "status_description", label: "Status Description", kind: "text", w: 260 },
  { key: "last_contact_name", label: "Last Contact Person of Partner", kind: "text", w: 190 },
  { key: "next_action", label: "Next Action expected from Ethiopost", kind: "text", w: 260 },
  { key: "next_action_date", label: "Next Action Date", kind: "date", w: 150 },
  { key: "blocker", label: "Blocker/Challenges", kind: "text", w: 200 },
  { key: "url", label: "URL/other references", kind: "text", w: 220 },
  // not shown in the sheet
  { key: "stage_note", label: "Stage note", kind: "text", w: 160, modes: ["update"] },
  { key: "success_probability", label: "Success %", kind: "number", w: 90 },
  { key: "notes", label: "Notes", kind: "text", w: 220 },
];

// One column fills these four scores ("Access" = ease_score).
const GROUP: ColKey[] = ["reach_score", "need_score", "network_fit_score", "ease_score"];
const GROUP_LABEL = "Reach+Need+Network+Access Score";
const HIDDEN: ColKey[] = ["stage_note", "success_probability", "notes"];
const keysOf = (c: Col): ColKey[] => (c.group ? GROUP : [c.key]);

/** Columns for this mode, with Tier locked. */
const modeColumns = (mode: Mode): Col[] =>
  COLUMNS.filter((c) => !c.modes || c.modes.includes(mode))
    .map((c) => (c.key === "tier" ? { ...c, kind: "readonly" as const } : c));

/** What the grid shows: hidden columns removed, the four grouped scores become one column. */
const visibleColumns = (mode: Mode): Col[] =>
  modeColumns(mode)
    .filter((c) => !HIDDEN.includes(c.key) && !GROUP.slice(1).includes(c.key))
    .map((c) => (c.key === GROUP[0] ? { ...c, label: GROUP_LABEL, w: 180, group: true } : c));

const NUM_FIELDS = [
  "annual_value_etb", "success_probability", "reach_score", "need_score",
  "network_fit_score", "ease_score", "revenue_score",
] as const;
const SCORE_KEYS = ["reach_score", "need_score", "network_fit_score", "ease_score", "revenue_score"] as const;
const TEXT_FIELDS = ["status_description", "blocker", "url", "notes"] as const;
const SERVER_FIELD_TO_COL: Record<string, ColKey> = {
  owner_id: "owner", use_case_ids: "use_cases", name: "name",
  next_action: "next_action", next_action_date: "next_action_date", last_contact_name: "last_contact_name",
};
const MAX_ROWS = 500;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

let seq = 0;
const newKey = () => `r${++seq}`;
const blankCells = () => Object.fromEntries(KEYS.map((k) => [k, ""])) as Cells;
const blankRow = (): Row => ({ key: newKey(), cells: blankCells() });
const isBlank = (c: Cells) =>
  KEYS.every((k) => (k === "stage" ? ["", "prospect"].includes(c[k].trim()) : c[k].trim() === ""));
const num = (v: string) => (v.trim() === "" ? null : Number(v));
const ids = (v: string) => v.split("|").filter(Boolean);
const goodIds = (v: string) => ids(v).filter((x) => !x.startsWith("!"));
const sortedKey = (v: string) => [...ids(v)].sort().join("|");
/** Header matching ignores case, spaces, line breaks and punctuation. */
const headerKey = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");

function orgToCells(o: CrmOrganization): Cells {
  const s = (v: string | number | null | undefined) => (v == null ? "" : String(v));
  return {
    name: o.name, org_type: s(o.org_type), stage: o.stage, stage_note: "", tier: s(o.tier),
    owner: o.owner?.full_name ?? "", annual_value_etb: s(o.annual_value_etb),
    success_probability: s(o.success_probability), reach_score: s(o.reach_score),
    need_score: s(o.need_score), network_fit_score: s(o.network_fit_score),
    ease_score: s(o.ease_score), revenue_score: s(o.revenue_score), weighted_score: s(o.weighted_score),
    use_cases: o.use_cases.map((u) => u.id).join("|"),
    next_action: s(o.next_action), next_action_date: s(o.next_action_date),
    status_description: s(o.status_description), last_contact_name: s(o.last_contact_name),
    blocker: s(o.blocker), url: s(o.url), notes: s(o.notes),
  };
}

/** Weighted score preview from the five scores and the saved weights (the server computes the real one). */
function previewScore(c: Cells, cfg: CrmScoringConfig | undefined): string {
  if (!cfg) return "—";
  const w: Record<(typeof SCORE_KEYS)[number], number> = {
    reach_score: Number(cfg.reach_weight), need_score: Number(cfg.need_weight),
    network_fit_score: Number(cfg.network_fit_weight), ease_score: Number(cfg.ease_weight),
    revenue_score: Number(cfg.revenue_weight),
  };
  let total = 0;
  for (const k of SCORE_KEYS) {
    const v = c[k].trim();
    const n = Number(v);
    if (!v || !Number.isInteger(n) || n < 1 || n > 5) return "—";
    total += n * w[k];
  }
  return total.toFixed(2);
}

/** "bank", "Bank", "Humanitarian NGO" -> option value; anything else is kept as typed. */
function normalizeSelect(options: Opt[], raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return "";
  const hit = options.find(
    (o) => o.value.toLowerCase() === v || o.label.toLowerCase() === v || o.value === v.replace(/[\s-]+/g, "_"),
  );
  return hit ? hit.value : raw.trim();
}

/** yyyy-mm-dd stays; d/m/yyyy, d-m-yyyy and d.m.yyyy (day first) become yyyy-mm-dd. */
function normalizeDate(raw: string): string {
  const v = raw.trim();
  if (!v || ISO_DATE.test(v)) return v;
  const m = v.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : v;
}

/** Pasted text -> ids. A whole cell can be one name; several names are separated by "|" or new lines. */
function parseUseCases(raw: string, byName: Map<string, string>): string {
  const t = raw.trim();
  if (!t) return "";
  const whole = byName.get(t.toLowerCase());
  if (whole) return whole;
  return t.split(/\r?\n|\|/).map((s) => s.trim()).filter(Boolean)
    .map((s) => byName.get(s.toLowerCase()) ?? `!${s}`).join("|");
}

function validate(cells: Cells, mode: Mode): CellErrors {
  const e: CellErrors = {};
  if (!cells.name.trim()) e.name = "Name is required";
  else if (cells.name.length > 200) e.name = "Max 200 characters";
  for (const c of COLUMNS) {
    if (c.kind === "select" && c.options && cells[c.key].trim() && !c.options.some((o) => o.value === cells[c.key].trim())) {
      e[c.key] = `Unknown ${c.label.toLowerCase()}`;
    }
  }
  if (mode === "update" && !cells.stage.trim()) e.stage = "Select a stage";
  const range = (k: ColKey, min: number, max: number, int: boolean) => {
    const v = cells[k].trim();
    if (!v) return;
    const n = Number(v);
    if (Number.isNaN(n) || (int && !Number.isInteger(n)) || n < min || n > max) {
      e[k] = int ? `${min} to ${max}` : "Must be 0 or more";
    }
  };
  range("annual_value_etb", 0, Infinity, false);
  range("success_probability", 0, 100, true);
  for (const k of SCORE_KEYS) range(k, 1, 5, true);
  const unknown = ids(cells.use_cases).filter((x) => x.startsWith("!")).map((x) => x.slice(1));
  if (unknown.length) e.use_cases = `Unknown use case: ${unknown.join(", ")}`;

  const date = cells.next_action_date.trim();
  if (date && (!ISO_DATE.test(date) || Number.isNaN(Date.parse(date)))) e.next_action_date = "Use a valid date (yyyy-mm-dd)";
  else if (date && !cells.next_action.trim()) e.next_action = "Required when a date is set";
  if (cells.last_contact_name.trim().length > 150) e.last_contact_name = "Max 150 characters";
  return e;
}

function toCreateItem(c: Cells): BulkCreateItem {
  const orNull = (v: string) => v.trim() || null;
  return {
    name: c.name.trim(),
    org_type: orNull(c.org_type) as BulkCreateItem["org_type"],
    stage: (c.stage.trim() || "prospect") as BulkCreateItem["stage"],
    tier: orNull(c.tier) as BulkCreateItem["tier"],
    owner_name: orNull(c.owner),
    annual_value_etb: num(c.annual_value_etb),
    success_probability: num(c.success_probability),
    reach_score: num(c.reach_score), need_score: num(c.need_score),
    network_fit_score: num(c.network_fit_score), ease_score: num(c.ease_score),
    revenue_score: num(c.revenue_score),
    status_description: orNull(c.status_description), blocker: orNull(c.blocker),
    url: orNull(c.url), notes: orNull(c.notes),
    use_case_ids: goodIds(c.use_cases),
    next_action: orNull(c.next_action),
    next_action_date: orNull(c.next_action_date),
    last_contact_name: orNull(c.last_contact_name),
  };
}

/** Only the fields the user changed (the backend uses exclude_unset). */
function toUpdateItem(row: Row): BulkUpdateItem | null {
  const { cells: c, original: o } = row;
  if (!o || !row.id) return null;
  const changed = (k: ColKey) => c[k].trim() !== o[k].trim();
  const item: Record<string, unknown> = { id: row.id };
  let dirty = false;
  const set = (k: string, v: unknown) => { item[k] = v; dirty = true; };

  if (changed("name")) set("name", c.name.trim());
  if (changed("org_type")) set("org_type", c.org_type.trim() || null);
  if (changed("tier")) set("tier", c.tier.trim() || null);
  if (changed("stage")) {
    set("stage", c.stage.trim());
    if (c.stage_note.trim()) item.stage_note = c.stage_note.trim();
  }
  if (changed("owner")) {
    if (c.owner.trim()) set("owner_name", c.owner.trim()); // registered if new
    else set("owner_id", null);
  }
  for (const k of NUM_FIELDS) if (changed(k)) set(k, num(c[k]));
  for (const k of TEXT_FIELDS) if (changed(k)) set(k, c[k].trim() || null);
  if (sortedKey(c.use_cases) !== sortedKey(o.use_cases)) set("use_case_ids", goodIds(c.use_cases));
  // text and date are always sent together: the server edits the earliest open action
  if (changed("next_action") || changed("next_action_date")) {
    set("next_action", c.next_action.trim() || null);
    set("next_action_date", c.next_action_date.trim() || null);
  }
  if (changed("last_contact_name")) set("last_contact_name", c.last_contact_name.trim() || null);
  return dirty ? (item as BulkUpdateItem) : null;
}

/** The 422 body is { detail: { message, errors: [...] } }. Adjust the path to match your ApiError. */
function rowErrorsFrom(err: unknown): { message: string; errors: BulkRowError[] } | null {
  const e = err as any;
  const detail = e?.detail ?? e?.body?.detail ?? e?.data?.detail ?? e?.response?.data?.detail;
  if (detail && Array.isArray(detail.errors)) return { message: detail.message ?? "", errors: detail.errors };
  return null;
}

async function fetchAllOrganizations(): Promise<CrmOrganization[]> {
  const get = (skip: number, limit = 200) =>
    api<CrmOrganization[]>("/crm/organizations", { query: { skip, limit } });
  const first = await get(0);
  if (first.length < 200) return first;
  const rest = await Promise.all([get(200), get(400, MAX_ROWS - 400)]); // in parallel
  return first.concat(...rest);
}

/** Opens a pre-filled draft in the user's email app. Nothing is saved or sent automatically. */
function blockerMailto(c: Cells): string {
  const stage = STAGE_OPTIONS.find((o) => o.value === c.stage)?.label ?? c.stage;
  const subject = `Intervention needed: ${c.name.trim() || "organization"}`;
  const body = [
    "Hello,",
    "",
    "We need your help with a blocker.",
    "",
    `Organization: ${c.name || "—"}`,
    `Owner: ${c.owner || "—"}`,
    `Stage: ${stage || "—"}`,
    `Blocker: ${c.blocker.trim()}`,
    `Next action: ${c.next_action || "—"} ${c.next_action_date}`.trim(),
    "",
    "Thank you.",
  ].join("\r\n");
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ───────────────────────── spreadsheet helpers ─────────────────────────
function colLetter(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : colLetter(Math.floor(i / 26) - 1) + colLetter(i % 26);
}

/** Excel-style keys: where should focus go? null = leave the key to the browser. */
function nextCell(
  e: KeyboardEvent, r: number, c: number, kind: Kind, lastRow: number, lastCol: number,
): [number, number] | null {
  if (e.altKey) return null;
  if (e.key === "Enter") return [r + (e.shiftKey ? -1 : 1), c];
  if (e.shiftKey || !e.key.startsWith("Arrow")) return null;
  const jump = e.ctrlKey || e.metaKey;
  if (kind === "date" && !jump) return null;
  if (!jump && (kind === "text" || kind === "number") && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    const el = e.target as HTMLInputElement;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const all = start === 0 && end === el.value.length;
    const edge = e.key === "ArrowLeft" ? end === 0 : start === el.value.length;
    if (!all && !edge) return null; // still moving the caret inside the text
  }
  if (e.key === "ArrowUp") return [jump ? 0 : r - 1, c];
  if (e.key === "ArrowDown") return [jump ? lastRow : r + 1, c];
  if (e.key === "ArrowLeft") return [r, jump ? 0 : c - 1];
  return [r, jump ? lastCol : c + 1];
}

function ColumnResizer({ width, onResize, onReset }: {
  width: number; onResize: (w: number) => void; onReset: () => void;
}) {
  const start = (e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const x = e.clientX;
    el.setPointerCapture(e.pointerId);
    const move = (ev: globalThis.PointerEvent) => onResize(Math.max(60, width + ev.clientX - x));
    const stop = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("lostpointercapture", stop);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("lostpointercapture", stop);
  };
  return (
    <span
      onPointerDown={start} onDoubleClick={onReset} title="Drag to resize, double-click to reset"
      className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize touch-none hover:bg-[#2c317b]"
    />
  );
}

// ───────────────────────── use-case picker (checkbox list) ─────────────────────────
function UseCasePicker({
  value, options, onChange, invalid, title, setRef, onPaste, onKeyDown, className,
}: {
  value: string; options: Opt[]; onChange: (v: string) => void; invalid: boolean; title?: string;
  setRef: (el: HTMLElement | null) => void; onPaste: (e: ClipboardEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void; className: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btn = useRef<HTMLButtonElement | null>(null);
  const pop = useRef<HTMLDivElement | null>(null);
  const selected = ids(value);
  const labelOf = (id: string) => options.find((o) => o.value === id)?.label ?? id.replace(/^!/, "");
  const unknown = selected.filter((x) => x.startsWith("!"));

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("mousedown", outside);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const toggle = (id: string) =>
    onChange((selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]).join("|"));

  return (
    <>
      <button
        type="button"
        ref={(el) => { btn.current = el; setRef(el); }}
        title={title ?? selected.map(labelOf).join("\n")}
        aria-haspopup="listbox" aria-expanded={open} aria-invalid={invalid || undefined}
        onPaste={onPaste}
        onKeyDown={onKeyDown}
        onClick={() => {
          const r = btn.current!.getBoundingClientRect();
          setPos({ top: Math.min(r.bottom + 2, window.innerHeight - 270), left: Math.min(r.left, window.innerWidth - 340) });
          setOpen((o) => !o);
        }}
        className={cn(className, "flex items-center justify-between gap-1 text-left")}
      >
        <span className={cn("truncate", selected.length === 0 && "text-slate-400")}>
          {selected.length === 0 ? "—" : selected.length === 1 ? labelOf(selected[0]) : `${selected.length} selected`}
        </span>
        <ChevronDown size={12} className="shrink-0 text-slate-400" />
      </button>
      {open && createPortal(
        <div
          ref={pop}
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-[70] max-h-64 w-80 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 text-xs shadow-xl dark:border-white/20 dark:bg-[#1d2170] dark:text-white"
        >
          {unknown.map((u) => (
            <button key={u} type="button" onClick={() => toggle(u)} className="mb-1 flex w-full items-start gap-2 rounded bg-red-50 px-1.5 py-1 text-left text-red-700">
              <X size={12} className="mt-0.5 shrink-0" /> Unknown: {u.slice(1)} (click to remove)
            </button>
          ))}
          {options.length === 0 && <p className="p-1 text-slate-500">No use cases yet. Add them in CRM Settings.</p>}
          {options.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-white/10">
              <input type="checkbox" className="mt-0.5 accent-[#2c317b]" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />
              <span>{o.label}</span>
            </label>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

// ───────────────────────── sheet ─────────────────────────
const BLANK_ROWS = 5;

/** Fresh server data + your unsaved edits. Keeps row order and unsaved new rows. */
function mergeRows(prev: Row[], orgs: CrmOrganization[], canEdit: boolean): Row[] {
  const server = new Map(orgs.map((o) => [o.id, o]));
  const known = new Set(prev.map((r) => r.id));
  const kept = prev.filter((r) => r.id && server.has(r.id)).map((r) => {
    const o = server.get(r.id!)!;
    if (r.src === o) return r;
    const fresh = orgToCells(o);
    const cells = { ...fresh };
    for (const k of KEYS) if (k !== "weighted_score" && r.cells[k] !== r.original![k]) cells[k] = r.cells[k];
    return { ...r, refNo: o.ref_no, cells, original: fresh, src: o };
  });
  const added = orgs.filter((o) => !known.has(o.id)).map((o): Row => ({
    key: newKey(), id: o.id, refNo: o.ref_no, cells: orgToCells(o), original: orgToCells(o), src: o,
  }));
  const drafts = prev.filter((r) => !r.id);
  if (canEdit) {
    let blanks = drafts.filter((r) => isBlank(r.cells)).length;
    while (blanks++ < BLANK_ROWS) drafts.push(blankRow());
  }
  return [...kept, ...added, ...drafts];
}

export function OrganizationsSheet() {
  const orgs = useQuery({
    queryKey: ["crm", "bulk-source"], queryFn: fetchAllOrganizations,
    refetchInterval: 30_000, refetchOnWindowFocus: true, staleTime: 20_000,
  });
  const useCases = useCrmUseCases();
  const owners = useCrmOwners();
  const canEdit = !!useIsAdmin();

  // include use cases already on organizations so their names always resolve
  const useCaseOpts = useMemo(() => {
    const names = new Map<string, string>();
    orgs.data?.forEach((o) => o.use_cases.forEach((u) => names.set(u.id, u.name)));
    useCases.data?.forEach((u) => names.set(u.id, u.name));
    return Array.from(names, ([value, label]) => ({ value, label }));
  }, [orgs.data, useCases.data]);
  const ownerOpts = useMemo(
    () => (owners.data ?? []).map((o) => ({ value: o.full_name, label: o.full_name })),
    [owners.data],
  );

  if (!orgs.data || !useCases.data || !owners.data) {
    const failure = orgs.error ?? useCases.error ?? owners.error;
    return <p className="p-10 text-center text-sm text-slate-500">{failure ? errorMessage(failure) : "Loading…"}</p>;
  }

  return (
    <div className="flex h-[calc(100vh-12rem)] min-h-96 flex-col overflow-hidden rounded-xl shadow-sm border border-slate-200 bg-white dark:border-white/15 dark:bg-[#161a5c]">
      <Grid
        orgs={orgs.data}
        refetch={() => orgs.refetch()}
        canEdit={canEdit}
        useCaseOpts={useCaseOpts}
        ownerOpts={ownerOpts}
      />
    </div>
  );
}

// ───────────────────────── row (re-renders only when its own data changes) ─────────────────────────
type TextCtx = { useCaseOpts: Opt[]; ownerOpts: Opt[]; scoring: CrmScoringConfig | undefined };

const isMixed = (row: Row, c: Col) => !!c.group && new Set(GROUP.map((k) => row.cells[k])).size > 1;

/** The text a cell shows. Used by the grid, search, formula bar and export. */
function textOf(row: Row, c: Col, { useCaseOpts, ownerOpts, scoring }: TextCtx): string {
  if (c.key === "weighted_score") {
    const same = row.original && SCORE_KEYS.every((k) => row.cells[k] === row.original![k]);
    return same ? row.cells.weighted_score || "—" : previewScore(row.cells, scoring);
  }
  const v = row.cells[c.key];
  if (c.key === "use_cases") return ids(v).map((i) => useCaseOpts.find((o) => o.value === i)?.label ?? i).join(" | ");
  if (c.group) return isMixed(row, c) ? GROUP.map((k) => row.cells[k]).join("/") : v;
  const options = c.key === "owner" ? ownerOpts : c.options ?? [];
  return options.find((o) => o.value === v)?.label ?? v;
}

/** Builds the full option list only once the cell is hovered or focused: thousands fewer DOM nodes. */
function SelectCell({ value, options, isOwner, ...props }: {
  value: string; options: Opt[]; isOwner: boolean; setRef: (el: HTMLElement | null) => void;
  onChange: (v: string) => void; onKeyDown: (e: KeyboardEvent) => void; onPaste: (e: ClipboardEvent) => void;
  className: string; title?: string; invalid: boolean;
}) {
  const [full, setFull] = useState(false);
  const load = () => setFull(true);
  const known = options.find((o) => o.value === value);
  const current = known ?? (value ? { value, label: isOwner ? `${value} (new)` : value } : null);
  const list = full ? (known || !current ? options : [current, ...options]) : current ? [current] : [];
  return (
    <select
      ref={props.setRef} value={value} title={props.title} aria-invalid={props.invalid || undefined}
      className={props.className} onPointerEnter={load} onPointerDown={load} onFocus={load}
      onChange={(e) => props.onChange(e.target.value)} onKeyDown={props.onKeyDown} onPaste={props.onPaste}
    >
      <option value="">—</option>
      {list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

type RowActions = {
  setCell: (rowKey: string, col: ColKey, value: string) => void;
  onKeyDown: (e: KeyboardEvent, r: number, c: number, kind: Kind) => void;
  onPaste: (e: ClipboardEvent, r: number, c: number) => void;
  setRef: (id: string, el: HTMLElement | null) => void;
  focus: (r: number, c: number) => void;
  open: (id: string) => void;
  remove: (row: Row) => void;
  cancelRemove: () => void;
};

const frozen = "sticky z-[5] bg-white dark:bg-[#161a5c]";
const ID_W = 112;

const SheetRow = memo(function SheetRow({
  row, r, cols, ctx, clientError, serverError, tierColor, needle, hitCol, confirming, canEdit, actions,
}: {
  row: Row; r: number; cols: Col[]; ctx: TextCtx; clientError?: CellErrors; serverError?: CellErrors;
  tierColor?: string; needle: string; hitCol: number; confirming: boolean; canEdit: boolean; actions: RowActions;
}) {
  const errs: CellErrors = { ...clientError, ...serverError };
  return (
    <tr className={cn(errs._row && "bg-red-50 dark:bg-red-500/10")} style={tierColor && !errs._row ? { backgroundColor: `${tierColor}26` } : undefined}>
      <td className={cn(frozen, "left-0 border-b border-slate-100 px-2 text-slate-500 dark:border-white/10")}>
        <div className="flex items-center justify-between gap-1">
          <span>{row.id ? row.refNo ?? "—" : "New"}</span>
          <span className="flex">
            {row.id && (
              <button type="button" aria-label="Open details" title="Open details" onClick={() => actions.open(row.id!)} className="p-1 hover:text-[#2c317b]">
                <Maximize2 size={12} />
              </button>
            )}
            {canEdit && (
              <button type="button" aria-label={`Delete ${row.cells.name || "new row"}`} onClick={() => actions.remove(row)} onBlur={actions.cancelRemove} className="p-1 hover:text-red-600">
                {confirming ? <span className="font-semibold text-red-600">Sure?</span> : <Trash2 size={12} />}
              </button>
            )}
          </span>
        </div>
      </td>
      {cols.map((c, ci) => {
        const keys = keysOf(c);
        const err = keys.map((k) => errs[k]).find(Boolean);
        const edited = !!row.original && c.kind !== "readonly" && keys.some((k) => c.kind === "multi"
          ? sortedKey(row.cells[k]) !== sortedKey(row.original![k])
          : row.cells[k].trim() !== row.original![k].trim());
        const found = !!needle && textOf(row, c, ctx).toLowerCase().includes(needle);
        const cls = cn(
          "block w-full border-0 bg-transparent px-2 py-1.5 outline-none focus:bg-sky-50 focus:ring-2 focus:ring-inset focus:ring-[#2c317b] dark:focus:bg-white/10",
          err && "bg-red-50 ring-1 ring-inset ring-red-500 dark:bg-red-500/10",
          !err && edited && "bg-amber-50 dark:bg-amber-400/10",
          found && "bg-yellow-200 dark:bg-yellow-500/30",
          found && hitCol === ci && "ring-2 ring-inset ring-orange-500",
        );
        const setRef = (el: HTMLElement | null) => actions.setRef(`${r}:${ci}`, el);
        const onKeyDown = (e: KeyboardEvent) => actions.onKeyDown(e, r, ci, c.kind);
        const onPaste = (e: ClipboardEvent) => actions.onPaste(e, r, ci);
        const onChange = (v: string) => actions.setCell(row.key, c.key, v);
        const val = row.cells[c.key];
        const mixed = isMixed(row, c);
        return (
          <td
            key={c.key} onFocus={() => actions.focus(r, ci)}
            className={cn("border-b border-slate-100 p-0 dark:border-white/10", ci === 0 && frozen)}
            style={ci === 0 ? { left: ID_W } : undefined}
          >
            {c.kind === "readonly" ? (
              <div
                ref={setRef} tabIndex={0} aria-readonly onKeyDown={onKeyDown} onPaste={onPaste}
                className={cn(cls, "min-h-7 cursor-default truncate font-medium text-slate-600 dark:text-white/70")}
                style={c.key === "tier" && tierColor ? { backgroundColor: `${tierColor}33` } : undefined}
                title={c.key === "tier" ? "Tier cannot be edited here" : textOf(row, c, ctx)}
              >
                {textOf(row, c, ctx) || "—"}
              </div>
            ) : c.kind === "multi" ? (
              <UseCasePicker
                value={val} options={ctx.useCaseOpts} invalid={!!err} title={err} className={cls}
                onChange={onChange} setRef={setRef} onPaste={onPaste} onKeyDown={onKeyDown}
              />
            ) : c.kind === "select" ? (
              <SelectCell
                value={val} options={c.key === "owner" ? ctx.ownerOpts : c.options ?? []} isOwner={c.key === "owner"}
                invalid={!!err} title={err} className={cls}
                onChange={onChange} setRef={setRef} onPaste={onPaste} onKeyDown={onKeyDown}
              />
            ) : c.kind === "date" ? (
              <input ref={setRef} type="date" value={val} title={err} className={cls} onKeyDown={onKeyDown} onPaste={onPaste} onChange={(e) => onChange(e.target.value)} />
            ) : (
              <input
                ref={setRef} type="text" inputMode={c.kind === "number" ? "decimal" : undefined}
                title={err} aria-invalid={err ? true : undefined} className={cls}
                value={mixed ? "" : val} placeholder={mixed ? textOf(row, c, ctx) : undefined}
                onFocus={(e) => e.target.select()} onKeyDown={onKeyDown} onPaste={onPaste}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
            {c.key === "blocker" && val.trim() && (
              <a href={blockerMailto(row.cells)} className="flex items-center gap-1 px-2 pb-1 text-[11px] font-medium text-[#2c317b] hover:underline dark:text-sky-300">
                <Mail size={11} /> Email for intervention
              </a>
            )}
          </td>
        );
      })}
    </tr>
  );
});

// ───────────────────────── grid ─────────────────────────
function Grid({
  orgs, refetch, canEdit, useCaseOpts, ownerOpts,
}: {
  orgs: CrmOrganization[]; refetch: () => Promise<unknown>; canEdit: boolean; useCaseOpts: Opt[]; ownerOpts: Opt[];
}) {
  const create = useBulkCreateOrganizations();
  const update = useBulkUpdateOrganizations();
  const tierColors = useTierColors();
  const scoring = useScoringConfig().data;
  const cols = useMemo(
    () => visibleColumns("update").map((c) => (canEdit ? c : { ...c, kind: "readonly" as const })),
    [canEdit],
  );
  const byName = useMemo(() => new Map(useCaseOpts.map((o) => [o.label.toLowerCase(), o.value])), [useCaseOpts]);
  const optionsFor = (c: Col) => (c.key === "owner" ? ownerOpts : c.options ?? []);

  const [rows, setRows] = useState<Row[]>(() => mergeRows([], orgs, canEdit));
  useEffect(() => { setRows((prev) => mergeRows(prev, orgs, canEdit)); }, [orgs, canEdit]);
  const remove = useDeleteCrmOrganization();
  const [detail, setDetail] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [clientErrors, setClientErrors] = useState<Record<string, CellErrors>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, CellErrors>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const refs = useRef(new Map<string, HTMLElement>());
  const pending = create.isPending || update.isPending;

  const [widths, setWidths] = useState<Partial<Record<ColKey, number>>>({});
  const [active, setActive] = useState({ r: 0, c: 0 });
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState(-1);
  const search = useRef<HTMLInputElement | null>(null);
  const widthOf = (c: Col) => widths[c.key] ?? c.w;
  const nameLeft = ID_W;
  const tableW = nameLeft + cols.reduce((n, c) => n + widthOf(c), 0);

  useEffect(() => {
    const find = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", find);
    return () => window.removeEventListener("keydown", find);
  }, []);

  const ctx = useMemo<TextCtx>(() => ({ useCaseOpts, ownerOpts, scoring }), [useCaseOpts, ownerOpts, scoring]);

  // search runs after typing has painted, so the box never stutters
  const needle = useDeferredValue(query).trim().toLowerCase();
  const matches = useMemo(
    () => needle
      ? rows.flatMap((row, r) => cols.flatMap((c, ci) => (textOf(row, c, ctx).toLowerCase().includes(needle) ? [{ r, c: ci }] : [])))
      : [],
    [needle, rows, cols, ctx],
  );

  // draw the first rows at once, then the rest in small batches
  const [shown, setShown] = useState(40);
  useEffect(() => {
    if (shown >= rows.length) return;
    const t = setTimeout(() => setShown((n) => n + 60), 16);
    return () => clearTimeout(t);
  }, [shown, rows.length]);
  const goTo = (n: number) => {
    if (!matches.length) return;
    const i = (n + matches.length) % matches.length;
    setHit(i);
    setActive(matches[i]);
    refs.current.get(`${matches[i].r}:${matches[i].c}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  /** spread: typing in the grouped score column sets all four scores. */
  const setCell = (rowKey: string, col: ColKey, value: string, spread = true) => {
    const keys = spread && col === GROUP[0] ? GROUP : [col];
    const patch = Object.fromEntries(keys.map((k) => [k, value]));
    setRows((rs) => rs.map((r) => (r.key === rowKey ? { ...r, cells: { ...r.cells, ...patch } } : r)));
    const cleared = Object.fromEntries(keys.map((k) => [k, undefined]));
    const clear = (s: Record<string, CellErrors>) => (s[rowKey] ? { ...s, [rowKey]: { ...s[rowKey], ...cleared } } : s);
    setServerErrors(clear);
    setClientErrors(clear);
  };

  const focusCell = (r: number, c: number) => refs.current.get(`${r}:${c}`)?.focus();

  function onKeyDown(e: KeyboardEvent, r: number, c: number, kind: Kind) {
    const col = cols[c];
    // Ctrl+D: copy the cell above
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      if (r > 0 && col.kind !== "readonly") {
        keysOf(col).forEach((k) => setCell(rows[r].key, k, rows[r - 1].cells[k], false));
      }
      return;
    }
    // F2: put the cursor at the end of the text
    if (e.key === "F2" && (kind === "text" || kind === "number")) {
      const el = e.target as HTMLInputElement;
      el.setSelectionRange(el.value.length, el.value.length);
      return;
    }
    const to = nextCell(e, r, c, kind, rows.length - 1, cols.length - 1);
    if (to) { e.preventDefault(); focusCell(to[0], to[1]); }
  }

  /** Paste a block copied from Excel, starting at the focused cell. A header row maps columns by name. */
  function onPaste(e: ClipboardEvent, r: number, c: number) {
    const text = e.clipboardData.getData("text");
    const multiCell = /[\t\n]/.test(text.replace(/\r?\n$/, ""));
    const kind = cols[c]?.kind;
    const special = kind === "multi" || kind === "date";
    if (!multiCell && !special) return; // plain single value into a text cell: normal paste
    e.preventDefault();
    let lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((l) => l.split("\t"));
    if (!multiCell) lines = [[text.trim()]];

    // headers may use the separate score names or the combined one
    const byLabel = new Map(
      [...modeColumns("update"), ...cols.filter((x) => x.group)].map((x) => [headerKey(x.label), x]),
    );
    const header = lines[0].map((h) => byLabel.get(headerKey(h)));
    const hasHeader = multiCell && header.filter(Boolean).length >= 2;
    if (hasHeader) lines = lines.slice(1);
    const targets: (Col | undefined)[] = hasHeader ? header : cols.slice(c);

    setRows((prev) => {
      const next = [...prev];
      const startRow = hasHeader ? 0 : r;
      lines.forEach((line, i) => {
        let row = next[startRow + i];
        if (!row) {
          if (next.length >= MAX_ROWS) return;
          row = blankRow();
          next.push(row);
        }
        row = next[startRow + i] = { ...row, cells: { ...row.cells } };
        line.forEach((val, j) => {
          const col = targets[j];
          if (!col || col.kind === "readonly") return;
          const clean =
            col.kind === "select" ? normalizeSelect(optionsFor(col), val)
            : col.kind === "multi" ? parseUseCases(val, byName)
            : col.kind === "date" ? normalizeDate(val)
            : val.trim();
          for (const k of keysOf(col)) row.cells[k] = clean;
        });
      });
      return next;
    });
    setClientErrors({});
    setServerErrors({});
  }

  const addRows = (n: number) =>
    setRows((rs) => [...rs, ...Array.from({ length: Math.min(n, MAX_ROWS - rs.length) }, blankRow)]);

  const activeCache = useRef(new WeakMap<Row, boolean>());
  const isActive = (r: Row) => {
    let v = activeCache.current.get(r);
    if (v === undefined) {
      v = r.id ? toUpdateItem(r) !== null : !isBlank(r.cells);
      activeCache.current.set(r, v);
    }
    return v;
  };

  async function submit() {
    setBanner(null);
    setServerErrors({});
    const edits = rows.filter((r) => r.id && isActive(r));
    const drafts = rows.filter((r) => !r.id && isActive(r));
    const cErrors: Record<string, CellErrors> = {};
    for (const r of [...edits, ...drafts]) {
      const e = validate(r.cells, r.id ? "update" : "create");
      if (Object.keys(e).length) cErrors[r.key] = e;
    }
    setClientErrors(cErrors);
    if (Object.keys(cErrors).length) {
      setBanner(`${Object.keys(cErrors).length} row(s) have mistakes. Fix the red cells and save again.`);
      return;
    }

    let sentKeys: string[] = []; // the server's "row" is the 1-based index in the list just sent
    let saved = "";
    try {
      if (edits.length) {
        sentKeys = edits.map((r) => r.key);
        await update.mutateAsync(edits.map((r) => toUpdateItem(r)!));
        const done = new Set(sentKeys);
        setRows((rs) => rs.map((r) => {
          if (!done.has(r.key)) return r;
          const cells = { ...r.cells, stage_note: "" };
          return { ...r, cells, original: { ...cells } };
        }));
        saved = `${edits.length} updated`;
      }
      if (drafts.length) {
        sentKeys = drafts.map((r) => r.key);
        await create.mutateAsync(drafts.map((r) => toCreateItem(r.cells)));
        const done = new Set(sentKeys);
        setRows((rs) => rs.filter((r) => !done.has(r.key))); // they come back from the server with an ID
        saved = [saved, `${drafts.length} added`].filter(Boolean).join(", ");
      }
      toast.success(saved);
    } catch (err) {
      const prefix = saved ? `Your edits were saved (${saved}), but the new rows were not. ` : "";
      const parsed = rowErrorsFrom(err);
      if (!parsed) { setBanner(prefix + errorMessage(err)); return; }
      const map: Record<string, CellErrors> = {};
      for (const e of parsed.errors) {
        const key = sentKeys[e.row - 1];
        if (!key) continue;
        const col = SERVER_FIELD_TO_COL[e.field] ?? "_row";
        map[key] = { ...map[key], [col]: [map[key]?.[col], e.message].filter(Boolean).join("; ") };
      }
      setServerErrors(map);
      setBanner(prefix + (parsed.message || "Nothing was saved. Fix the red cells and try again."));
    } finally {
      await refetch();
    }
  }

  function closeDetail() {
    setDetail(null);
    void refetch(); // show anything changed in the panel
  }
  useEffect(() => {
    if (!detail) return;
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") closeDetail(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [detail]);

  function discard() {
    setRows(mergeRows([], orgs, canEdit));
    setClientErrors({});
    setServerErrors({});
    setBanner(null);
  }

  async function deleteRow(row: Row) {
    if (!row.id) { setRows((rs) => rs.filter((x) => x.key !== row.key)); return; }
    if (confirmId !== row.id) { setConfirmId(row.id); return; }
    setConfirmId(null);
    try {
      await remove.mutateAsync(row.id);
      await refetch();
    } catch (err) {
      setBanner(errorMessage(err));
    }
  }

  const count = rows.filter(isActive).length;
  useEffect(() => {
    if (!count) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [count]);

  const errorList = rows.flatMap((r) =>
    Object.entries({ ...clientErrors[r.key], ...serverErrors[r.key] })
      .filter(([, m]) => m)
      .map(([k, m]) => `${r.cells.name || "New row"} · ${k === "_row" ? "row" : COLUMNS.find((c) => c.key === k)?.label ?? k}: ${m}`),
  );
  const [exporting, setExporting] = useState(false);
  async function exportAs(format: ExportFormat) {
    setExporting(true);
    try {
      const numeric: ColKey[] = ["annual_value_etb", "weighted_score", "revenue_score"];
      await exportOrganizations(format, {
        headers: ["ID", ...cols.map((c) => c.label)],
        rows: rows.filter((row) => row.id || !isBlank(row.cells)).map((row) => [
          row.refNo ?? "New",
          ...cols.map((c) => {
            const t = textOf(row, c, ctx);
            if (t === "—") return "";
            return numeric.includes(c.key) && t !== "" && !Number.isNaN(Number(t)) ? Number(t) : t;
          }),
        ]),
      });
    } catch (err) {
      setBanner(`Export failed: ${errorMessage(err)}`);
    } finally {
      setExporting(false);
    }
  }

  // one stable object for all rows; it always calls the latest handlers
  const handlers = useRef<RowActions>(null!);
  handlers.current = {
    setCell,
    onKeyDown,
    onPaste,
    setRef: (id, el) => { if (el) refs.current.set(id, el); else refs.current.delete(id); },
    focus: (r, c) => setActive({ r, c }),
    open: setDetail,
    remove: (row) => void deleteRow(row),
    cancelRemove: () => setConfirmId(null),
  };
  const actions = useMemo<RowActions>(() => ({
    setCell: (...a) => handlers.current.setCell(...a),
    onKeyDown: (...a) => handlers.current.onKeyDown(...a),
    onPaste: (...a) => handlers.current.onPaste(...a),
    setRef: (...a) => handlers.current.setRef(...a),
    focus: (...a) => handlers.current.focus(...a),
    open: (...a) => handlers.current.open(...a),
    remove: (...a) => handlers.current.remove(...a),
    cancelRemove: () => handlers.current.cancelRemove(),
  }), []);

  const th = "sticky top-0 z-10 border-b border-slate-200 bg-slate-50 px-2 py-1 text-left align-bottom font-semibold dark:border-white/15 dark:bg-[#1d2170]";
  const activeRow = rows[active.r];
  const activeCol = cols[active.c];
  const box = "rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-white/20";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 text-xs dark:border-white/15 dark:text-white">
        <span className={cn(box, "min-w-16 text-center font-semibold")}>{colLetter(active.c)} · {activeRow?.refNo ?? "New"}</span>
        <input
          aria-label="Formula bar"
          className={cn(box, "min-w-40 flex-1")}
          value={!activeRow || isMixed(activeRow, activeCol) ? "" : textOf(activeRow, activeCol, ctx)}
          placeholder={activeRow && isMixed(activeRow, activeCol) ? textOf(activeRow, activeCol, ctx) : undefined}
          readOnly={!activeRow || (activeCol.kind !== "text" && activeCol.kind !== "number")}
          onChange={(e) => setCell(activeRow.key, activeCol.key, e.target.value)}
        />
        <input
          ref={search} value={query} placeholder="Search, then Tab (Ctrl+F)" aria-label="Search cells"
          className={cn(box, "w-52")}
          onChange={(e) => { setQuery(e.target.value); setHit(-1); }}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === "Tab") && matches.length) {
              e.preventDefault();
              goTo(e.shiftKey ? (hit < 0 ? -1 : hit - 1) : hit + 1);
            }
            if (e.key === "Escape") focusCell(active.r, active.c);
          }}
        />
        {needle && (
          <span>{!matches.length ? "No matches" : hit < 0 ? `${matches.length} found` : `${hit + 1} of ${matches.length}`}</span>
        )}
        <button type="button" aria-label="Previous match" disabled={!matches.length} onClick={() => goTo(hit < 0 ? -1 : hit - 1)} className={box}><ChevronUp size={12} /></button>
        <button type="button" aria-label="Next match" disabled={!matches.length} onClick={() => goTo(hit + 1)} className={box}><ChevronDown size={12} /></button>
        <span className="flex items-center gap-1">
          <Download size={12} />
          {([["xlsx", "Excel"], ["pdf", "PDF"], ["csv", "CSV"]] as const).map(([f, label]) => (
            <button key={f} type="button" disabled={exporting} onClick={() => void exportAs(f)} className={cn(box, "disabled:opacity-50")}>
              {label}
            </button>
          ))}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto" style={{ scrollPaddingLeft: nameLeft + widthOf(cols[0]), scrollPaddingTop: 80 }}>
        <fieldset disabled={pending} className="min-w-0">
        <table
          className="table-fixed border-separate border-spacing-0 text-xs [&_td]:border-r [&_td]:border-slate-200 [&_th]:border-r dark:[&_td]:border-white/10"
          style={{ width: tableW }}
        >
          <colgroup>
            <col style={{ width: ID_W }} />
            {cols.map((c) => <col key={c.key} style={{ width: widthOf(c) }} />)}
          </colgroup>
          <thead>
            <tr>
              <th className={cn(th, "left-0 z-20")}>ID</th>
              {cols.map((c, i) => (
                <th key={c.key} className={cn(th, i === 0 && "z-20")} style={i === 0 ? { left: nameLeft } : undefined}>
                  <span className="block text-center text-[10px] font-normal text-slate-400">{colLetter(i)}</span>
                  <span className="block whitespace-normal break-words leading-tight" title={c.label}>{c.label}</span>
                  <ColumnResizer
                    width={widthOf(c)}
                    onResize={(w) => setWidths((s) => ({ ...s, [c.key]: w }))}
                    onReset={() => setWidths((s) => ({ ...s, [c.key]: c.w }))}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((row, r) => (
              <SheetRow
                key={row.key} row={row} r={r} cols={cols} ctx={ctx} actions={actions} canEdit={canEdit}
                clientError={clientErrors[row.key]} serverError={serverErrors[row.key]}
                tierColor={tierColors[row.cells.tier as CrmTier]} needle={needle}
                hitCol={hit >= 0 && active.r === r ? active.c : -1}
                confirming={!!row.id && confirmId === row.id}
              />
            ))}
          </tbody>
        </table>
        </fieldset>

        {canEdit && rows.length < MAX_ROWS && (
          <div className="sticky left-0 flex w-fit gap-2 p-2">
            <Button icon={<Plus size={14} />} onClick={() => addRows(1)}>Add row</Button>
            <Button onClick={() => addRows(10)}>Add 10 rows</Button>
          </div>
        )}
        {orgs.length >= MAX_ROWS && (
          <p className="p-2 text-xs text-slate-500">Showing the first {MAX_ROWS} organizations.</p>
        )}
      </div>

      {(banner || errorList.length > 0) && (
        <div role="alert" className="mx-5 mb-2 max-h-32 overflow-y-auto rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-200">
          {banner && <p className="font-semibold">{banner}</p>}
          {errorList.length > 0 && <ul className="mt-1 list-disc pl-4">{errorList.map((m, i) => <li key={i}>{m}</li>)}</ul>}
        </div>
      )}

      {canEdit && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 dark:border-white/15">
          <p className="text-xs text-slate-600 dark:text-white/70">
            {count ? `${count} unsaved row(s), changed cells are highlighted` : "All changes saved"}
          </p>
          <div className="flex gap-2">
            <Button onClick={discard} disabled={pending || !count}>Discard</Button>
            <Button variant="primary" loading={pending} disabled={!count} onClick={() => void submit()}>
              {`Save ${count || ""}`.trim()}
            </Button>
          </div>
        </div>
      )}

      {detail && createPortal(
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40"
          onMouseDown={(e) => { if (e.target === e.currentTarget) closeDetail(); }}
        >
          <div className="h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl dark:bg-[#161a5c] [&>*]:min-h-full [&>*]:w-full [&>*]:max-w-none">
            <OrganizationDetailPanel key={detail} id={detail} onClose={closeDetail} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}