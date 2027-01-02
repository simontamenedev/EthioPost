"use client";

import {
  useEffect, useMemo, useRef, useState,
  type ClipboardEvent, type KeyboardEvent, type PointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Mail, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "../../../../components/ui/button";
import { api, errorMessage } from "../../../../lib/api/client";
import { cn } from "../../../../lib/utils";
import type {
  BulkCreateItem, BulkRowError, BulkUpdateItem, CrmOrganization, CrmScoringConfig, CrmTier,
} from "../../../../lib/api/types";
import {
  useBulkCreateOrganizations, useBulkUpdateOrganizations, useCrmOwners, useCrmUseCases,
  useScoringConfig, useTierColors,
} from "../hooks";
import { ORG_TYPE_OPTIONS, STAGE_OPTIONS, TIER_OPTIONS } from "../options";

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
type Row = { key: string; id?: string; refNo?: number | null; original?: Cells; cells: Cells };
type CellErrors = Partial<Record<ColKey | "_row", string>>;

const COLUMNS: Col[] = [
  { key: "name", label: "Name", kind: "text", w: 220 },
  { key: "org_type", label: "Type", kind: "select", w: 150, options: ORG_TYPE_OPTIONS },
  { key: "stage", label: "Stage", kind: "select", w: 170, options: STAGE_OPTIONS },
  { key: "stage_note", label: "Stage note", kind: "text", w: 160, modes: ["update"] },
  { key: "tier", label: "Tier", kind: "select", w: 100, options: TIER_OPTIONS },
  { key: "owner", label: "Owner", kind: "select", w: 170 },
  { key: "annual_value_etb", label: "Annual value (ETB)", kind: "number", w: 140 },
  { key: "success_probability", label: "Success %", kind: "number", w: 90 },
  { key: "reach_score", label: "Reach", kind: "number", w: 70 },
  { key: "need_score", label: "Need", kind: "number", w: 70 },
  { key: "network_fit_score", label: "Network fit", kind: "number", w: 90 },
  { key: "ease_score", label: "Ease", kind: "number", w: 70 },
  { key: "revenue_score", label: "Revenue", kind: "number", w: 80 },
  { key: "weighted_score", label: "Weighted score", kind: "readonly", w: 110 },
  { key: "use_cases", label: "Use cases", kind: "multi", w: 240 },
  { key: "next_action", label: "Next action expected", kind: "text", w: 260 },
  { key: "next_action_date", label: "Next action date", kind: "date", w: 150 },
  { key: "status_description", label: "Status description", kind: "text", w: 260 },
  { key: "last_contact_name", label: "Last contact person", kind: "text", w: 190 },
  { key: "blocker", label: "Blocker", kind: "text", w: 200 },
  { key: "url", label: "Website", kind: "text", w: 220 },
  { key: "notes", label: "Notes", kind: "text", w: 220 },
];

// One column fills these three scores. "Access" = network fit; swap in "ease_score" if you meant Ease.
const GROUP: ColKey[] = ["reach_score", "need_score", "network_fit_score"];
const GROUP_LABEL = "Reach + Need + Access";
const keysOf = (c: Col): ColKey[] => (c.group ? GROUP : [c.key]);

/** Columns for this mode, with Tier locked. */
const modeColumns = (mode: Mode): Col[] =>
  COLUMNS.filter((c) => !c.modes || c.modes.includes(mode))
    .map((c) => (c.key === "tier" ? { ...c, kind: "readonly" as const } : c));

/** What the grid shows: the three grouped scores become one column. */
const visibleColumns = (mode: Mode): Col[] =>
  modeColumns(mode)
    .filter((c) => !GROUP.slice(1).includes(c.key))
    .map((c) => (c.key === GROUP[0] ? { ...c, label: GROUP_LABEL, w: 170, group: true } : c));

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

function orgToCells(o: CrmOrganization): Cells {
  const s = (v: string | number | null | undefined) => (v == null ? "" : String(v));
  return {
    name: o.name, org_type: s(o.org_type), stage: o.stage, stage_note: "", tier: s(o.tier),
    owner: o.owner?.full_name ?? "", annual_value_etb: s(o.annual_value_etb),
    success_probability: s(o.success_probability), reach_score: s(o.reach_score),
    need_score: s(o.need_score), network_fit_score: s(o.network_fit_score),
    ease_score: s(o.ease_score), revenue_score: s(o.revenue_score), weighted_score: "",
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
  const all: CrmOrganization[] = [];
  for (let skip = 0; skip < MAX_ROWS; skip += 200) {
    const page = await api<CrmOrganization[]>("/crm/organizations", { query: { skip, limit: 200 } });
    all.push(...page);
    if (page.length < 200) break;
  }
  return all;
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

// ───────────────────────── dialog ─────────────────────────
export function BulkOrganizationsDialog({ mode, onClose }: { mode: Mode; onClose: () => void }) {
  const existing = useQuery({
    queryKey: ["crm", "bulk-source"], queryFn: fetchAllOrganizations,
    enabled: mode === "update", gcTime: 0, staleTime: 0,
  });
  const useCases = useCrmUseCases();
  const owners = useCrmOwners();
  const ready = !!useCases.data && !!owners.data && (mode === "create" || !!existing.data);
  const failure = existing.error ?? useCases.error ?? owners.error;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6" role="dialog" aria-modal>
      <div className="flex max-h-full w-full max-w-[96rem] flex-col rounded-2xl bg-white shadow-xl dark:bg-[#161a5c]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-white/15">
          <div>
            <h2 className="text-lg font-bold text-[#2c317b] dark:text-white">
              {mode === "create" ? "Bulk add organizations" : "Bulk edit organizations"}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-white/70">
              {mode === "create"
                ? "Type or paste from Excel. Owner and Use cases are picked from your lists. All or nothing."
                : "Edit cells or paste over them. Only changed cells are sent. All or nothing."}
              {" "}Several use cases in Excel: separate with “ | ”. Dates: yyyy-mm-dd or d/m/yyyy.
              Next action and last contact person are saved as an open action and a contact.
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="p-1 text-slate-500 hover:text-slate-900 dark:text-white/70">
            <X size={18} />
          </button>
        </div>

        {failure ? (
          <p className="p-6 text-sm text-red-600">{errorMessage(failure)}</p>
        ) : !ready ? (
          <p className="p-10 text-center text-sm text-slate-500">Loading…</p>
        ) : (
          <Grid
            mode={mode}
            onClose={onClose}
            useCaseOpts={useCases.data!.map((u) => ({ value: u.id, label: u.name }))}
            ownerOpts={owners.data!.map((o) => ({ value: o.full_name, label: o.full_name }))}
            initialRows={
              mode === "create"
                ? Array.from({ length: 10 }, blankRow)
                : existing.data!.slice(0, MAX_ROWS).map((o) => ({
                    key: newKey(), id: o.id, refNo: o.ref_no, cells: orgToCells(o), original: orgToCells(o),
                  }))
            }
          />
        )}
      </div>
    </div>
  );
}

// ───────────────────────── grid ─────────────────────────
function Grid({
  mode, onClose, initialRows, useCaseOpts, ownerOpts,
}: { mode: Mode; onClose: () => void; initialRows: Row[]; useCaseOpts: Opt[]; ownerOpts: Opt[] }) {
  const create = useBulkCreateOrganizations();
  const update = useBulkUpdateOrganizations();
  const tierColors = useTierColors();
  const scoring = useScoringConfig().data;
  const cols = useMemo(() => visibleColumns(mode), [mode]);
  const byName = useMemo(() => new Map(useCaseOpts.map((o) => [o.label.toLowerCase(), o.value])), [useCaseOpts]);
  const optionsFor = (c: Col) => (c.key === "owner" ? ownerOpts : c.options ?? []);

  const [rows, setRows] = useState<Row[]>(initialRows);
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
  const idW = mode === "update" ? 60 : 0;
  const nameLeft = 40 + idW;
  const tableW = nameLeft + (mode === "create" ? 36 : 0) + cols.reduce((n, c) => n + widthOf(c), 0);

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

  /** The text a cell shows, used by search and the formula bar. */
  const textOf = (row: Row, c: Col): string => {
    if (c.key === "weighted_score") return previewScore(row.cells, scoring);
    const v = row.cells[c.key];
    if (c.kind === "multi") return ids(v).map((i) => useCaseOpts.find((o) => o.value === i)?.label ?? i).join(" | ");
    if (c.group) return Array.from(new Set(GROUP.map((k) => row.cells[k]))).join("/");
    return optionsFor(c).find((o) => o.value === v)?.label ?? v;
  };
  const isMixed = (row: Row, c: Col) => !!c.group && new Set(GROUP.map((k) => row.cells[k])).size > 1;

  const needle = query.trim().toLowerCase();
  const matches = needle
    ? rows.flatMap((row, r) => cols.flatMap((c, ci) => (textOf(row, c).toLowerCase().includes(needle) ? [{ r, c: ci }] : [])))
    : [];
  const goTo = (n: number) => {
    if (!matches.length) return;
    const i = (n + matches.length) % matches.length;
    setHit(i);
    setActive(matches[i]);
    refs.current.get(`${matches[i].r}:${matches[i].c}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  /** spread: typing in the grouped score column sets all three scores. */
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
    const byLabel = new Map([...modeColumns(mode), ...cols.filter((x) => x.group)].map((x) => [x.label.toLowerCase(), x]));
    const header = lines[0].map((h) => byLabel.get(h.trim().toLowerCase()));
    const hasHeader = multiCell && header.filter(Boolean).length >= 2;
    if (hasHeader) lines = lines.slice(1);
    const targets: (Col | undefined)[] = hasHeader ? header : cols.slice(c);

    setRows((prev) => {
      const next = prev.map((x) => ({ ...x, cells: { ...x.cells } }));
      const startRow = hasHeader ? 0 : r;
      lines.forEach((line, i) => {
        let row = next[startRow + i];
        if (!row) {
          if (mode === "update" || next.length >= MAX_ROWS) return;
          row = blankRow();
          next.push(row);
        }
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

  const isActive = (r: Row) => (mode === "create" ? !isBlank(r.cells) : toUpdateItem(r) !== null);

  async function submit() {
    setBanner(null);
    setServerErrors({});
    const active = rows.filter(isActive);
    if (active.length === 0) {
      setBanner(mode === "create" ? "Nothing to add yet." : "No changes to save.");
      return;
    }
    const cErrors: Record<string, CellErrors> = {};
    for (const r of active) {
      const e = validate(r.cells, mode);
      if (Object.keys(e).length) cErrors[r.key] = e;
    }
    setClientErrors(cErrors);
    if (Object.keys(cErrors).length) {
      setBanner(`${Object.keys(cErrors).length} row(s) have mistakes. Fix the red cells and save again.`);
      return;
    }

    const items = mode === "create" ? active.map((r) => toCreateItem(r.cells)) : active.map((r) => toUpdateItem(r)!);
    const sentKeys = active.map((r) => r.key); // the server's "row" is the 1-based index in this list

    try {
      const res =
        mode === "create"
          ? await create.mutateAsync(items as BulkCreateItem[])
          : await update.mutateAsync(items as BulkUpdateItem[]);
      const owners = res.created_owners.length ? ` · ${res.created_owners.length} new owner(s) registered` : "";
      toast.success(`${res.organizations.length} organization(s) ${mode === "create" ? "created" : "updated"}${owners}`);
      onClose();
    } catch (err) {
      const parsed = rowErrorsFrom(err);
      if (!parsed) { setBanner(errorMessage(err)); return; }
      const map: Record<string, CellErrors> = {};
      for (const e of parsed.errors) {
        const key = sentKeys[e.row - 1];
        if (!key) continue;
        const col = SERVER_FIELD_TO_COL[e.field] ?? "_row";
        map[key] = { ...map[key], [col]: [map[key]?.[col], e.message].filter(Boolean).join("; ") };
      }
      setServerErrors(map);
      setBanner(parsed.message || "Nothing was saved. Fix the red cells and try again.");
    }
  }

  const count = rows.filter(isActive).length;
  const errorList = rows.flatMap((r, i) =>
    Object.entries({ ...clientErrors[r.key], ...serverErrors[r.key] })
      .filter(([, m]) => m)
      .map(([k, m]) => `Row ${i + 1}${r.cells.name ? ` (${r.cells.name})` : ""} · ${k === "_row" ? "row" : COLUMNS.find((c) => c.key === k)?.label ?? k}: ${m}`),
  );
  const th = "sticky top-0 z-10 border-b border-slate-200 bg-slate-50 px-2 py-1 text-left font-semibold dark:border-white/15 dark:bg-[#1d2170]";
  const frozen = "sticky z-[5] bg-white dark:bg-[#161a5c]";
  const activeRow = rows[active.r];
  const activeCol = cols[active.c];
  const box = "rounded border border-slate-300 bg-transparent px-2 py-1 dark:border-white/20";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 text-xs dark:border-white/15 dark:text-white">
        <span className={cn(box, "w-14 text-center font-semibold")}>{colLetter(active.c)}{active.r + 1}</span>
        <input
          aria-label="Formula bar"
          className={cn(box, "min-w-40 flex-1")}
          value={!activeRow || isMixed(activeRow, activeCol) ? "" : textOf(activeRow, activeCol)}
          placeholder={activeRow && isMixed(activeRow, activeCol) ? textOf(activeRow, activeCol) : undefined}
          readOnly={!activeRow || (activeCol.kind !== "text" && activeCol.kind !== "number")}
          onChange={(e) => setCell(activeRow.key, activeCol.key, e.target.value)}
        />
        <input
          ref={search} value={query} placeholder="Search (Ctrl+F)" aria-label="Search cells"
          className={cn(box, "w-52")}
          onChange={(e) => { setQuery(e.target.value); setHit(-1); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); goTo(e.shiftKey ? hit - 1 : hit + 1); }
            if (e.key === "Escape") focusCell(active.r, active.c);
          }}
        />
        {needle && (
          <span>{!matches.length ? "No matches" : hit < 0 ? `${matches.length} found` : `${hit + 1} of ${matches.length}`}</span>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto" style={{ scrollPaddingLeft: nameLeft + widthOf(cols[0]), scrollPaddingTop: 44 }}>
        <table
          className="table-fixed border-separate border-spacing-0 text-xs [&_td]:border-r [&_td]:border-slate-200 [&_th]:border-r dark:[&_td]:border-white/10"
          style={{ width: tableW }}
        >
          <colgroup>
            <col style={{ width: 40 }} />
            {mode === "update" && <col style={{ width: idW }} />}
            {cols.map((c) => <col key={c.key} style={{ width: widthOf(c) }} />)}
            {mode === "create" && <col style={{ width: 36 }} />}
          </colgroup>
          <thead>
            <tr>
              <th className={cn(th, "left-0 z-20 text-right")}>#</th>
              {mode === "update" && <th className={cn(th, "z-20")} style={{ left: 40 }}>ID</th>}
              {cols.map((c, i) => (
                <th key={c.key} className={cn(th, i === 0 && "z-20")} style={i === 0 ? { left: nameLeft } : undefined}>
                  <span className="block text-center text-[10px] font-normal text-slate-400">{colLetter(i)}</span>
                  <span className="block truncate" title={c.label}>{c.label}</span>
                  <ColumnResizer
                    width={widthOf(c)}
                    onResize={(w) => setWidths((s) => ({ ...s, [c.key]: w }))}
                    onReset={() => setWidths((s) => ({ ...s, [c.key]: c.w }))}
                  />
                </th>
              ))}
              {mode === "create" && <th className={th} />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => {
              const errs = { ...clientErrors[row.key], ...serverErrors[row.key] };
              const tierColor = tierColors[row.cells.tier as CrmTier];
              return (
                <tr key={row.key} className={cn(errs._row && "bg-red-50 dark:bg-red-500/10")}>
                  <td className={cn(frozen, "left-0 border-b border-slate-100 px-2 text-right text-slate-400 dark:border-white/10")}>{r + 1}</td>
                  {mode === "update" && (
                    <td className={cn(frozen, "border-b border-slate-100 px-2 text-slate-500 dark:border-white/10")} style={{ left: 40 }}>
                      {row.refNo ?? "—"}
                    </td>
                  )}
                  {cols.map((c, ci) => {
                    const keys = keysOf(c);
                    const err = keys.map((k) => errs[k]).find(Boolean);
                    const edited = !!row.original && c.kind !== "readonly" && keys.some((k) => c.kind === "multi"
                      ? sortedKey(row.cells[k]) !== sortedKey(row.original![k])
                      : row.cells[k].trim() !== row.original![k].trim());
                    const found = !!needle && textOf(row, c).toLowerCase().includes(needle);
                    const cls = cn(
                      "block w-full border-0 bg-transparent px-2 py-1.5 outline-none focus:bg-sky-50 focus:ring-2 focus:ring-inset focus:ring-[#2c317b] dark:focus:bg-white/10",
                      err && "bg-red-50 ring-1 ring-inset ring-red-500 dark:bg-red-500/10",
                      !err && edited && "bg-amber-50 dark:bg-amber-400/10",
                      found && "bg-yellow-200 dark:bg-yellow-500/30",
                      found && hit >= 0 && active.r === r && active.c === ci && "ring-2 ring-inset ring-orange-500",
                    );
                    const setRef = (el: HTMLElement | null) => {
                      if (el) refs.current.set(`${r}:${ci}`, el); else refs.current.delete(`${r}:${ci}`);
                    };
                    const common = {
                      ref: setRef, title: err, "aria-invalid": err ? true : undefined, className: cls,
                      onKeyDown: (e: KeyboardEvent) => onKeyDown(e, r, ci, c.kind),
                      onPaste: (e: ClipboardEvent) => onPaste(e, r, ci),
                    };
                    const val = row.cells[c.key];
                    const opts = optionsFor(c);
                    const mixed = isMixed(row, c);
                    return (
                      <td
                        key={c.key} onFocus={() => setActive({ r, c: ci })}
                        className={cn("border-b border-slate-100 p-0 dark:border-white/10", ci === 0 && frozen)}
                        style={ci === 0 ? { left: nameLeft } : undefined}
                      >
                        {c.kind === "readonly" ? (
                          <div
                            ref={setRef} tabIndex={0} aria-readonly
                            onKeyDown={common.onKeyDown} onPaste={common.onPaste}
                            className={cn(cls, "min-h-7 cursor-default truncate font-medium text-slate-600 dark:text-white/70")}
                            style={c.key === "tier" && tierColor ? { backgroundColor: `${tierColor}33` } : undefined}
                            title={c.key === "tier" ? "Tier cannot be edited here" : "Calculated from the five scores"}
                          >
                            {textOf(row, c) || "—"}
                          </div>
                        ) : c.kind === "multi" ? (
                          <UseCasePicker
                            value={val} options={useCaseOpts} invalid={!!err} title={err} className={cls}
                            onChange={(v) => setCell(row.key, c.key, v)} setRef={setRef}
                            onPaste={common.onPaste} onKeyDown={common.onKeyDown}
                          />
                        ) : c.kind === "select" ? (
                          <select {...common} value={val} onChange={(e) => setCell(row.key, c.key, e.target.value)}>
                            <option value="">—</option>
                            {val && !opts.some((o) => o.value === val) && (
                              <option value={val}>{c.key === "owner" ? `${val} (new)` : val}</option>
                            )}
                            {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        ) : c.kind === "date" ? (
                          <input {...common} type="date" value={val} onChange={(e) => setCell(row.key, c.key, e.target.value)} />
                        ) : (
                          <input
                            {...common} type="text" inputMode={c.kind === "number" ? "decimal" : undefined}
                            value={mixed ? "" : val} placeholder={mixed ? textOf(row, c) : undefined}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setCell(row.key, c.key, e.target.value)}
                          />
                        )}
                        {c.key === "blocker" && val.trim() && (
                          <a
                            href={blockerMailto(row.cells)}
                            className="flex items-center gap-1 px-2 pb-1 text-[11px] font-medium text-[#2c317b] hover:underline dark:text-sky-300"
                          >
                            <Mail size={11} /> Email for intervention
                          </a>
                        )}
                      </td>
                    );
                  })}
                  {mode === "create" && (
                    <td className="border-b border-slate-100 dark:border-white/10">
                      <button
                        type="button" aria-label={`Remove row ${r + 1}`}
                        onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== row.key) : rs))}
                        className="p-1.5 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>

        {mode === "create" && rows.length < MAX_ROWS && (
          <div className="sticky left-0 flex w-fit gap-2 p-2">
            <Button icon={<Plus size={14} />} onClick={() => addRows(1)}>Add row</Button>
            <Button onClick={() => addRows(10)}>Add 10 rows</Button>
          </div>
        )}
        {mode === "update" && rows.length >= MAX_ROWS && (
          <p className="p-2 text-xs text-slate-500">Showing the first {MAX_ROWS} organizations.</p>
        )}
      </div>

      {(banner || errorList.length > 0) && (
        <div role="alert" className="mx-5 mb-2 max-h-32 overflow-y-auto rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-200">
          {banner && <p className="font-semibold">{banner}</p>}
          {errorList.length > 0 && <ul className="mt-1 list-disc pl-4">{errorList.map((m, i) => <li key={i}>{m}</li>)}</ul>}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 dark:border-white/15">
        <p className="text-xs text-slate-600 dark:text-white/70">
          {count} row(s) will be {mode === "create" ? "created" : "updated"}
          {mode === "update" && " · changed cells are highlighted"}
        </p>
        <div className="flex gap-2">
          <Button onClick={onClose} disabled={pending}>Cancel</Button>
          <Button variant="primary" loading={pending} disabled={count === 0} onClick={() => void submit()}>
            {mode === "create" ? `Create ${count || ""}`.trim() : `Save ${count || ""}`.trim()}
          </Button>
        </div>
      </div>
    </>
  );
}