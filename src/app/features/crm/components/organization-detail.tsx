"use client";

import { Check } from "lucide-react";
import { DetailPanel, formatDateTime } from "../../../../components/ui/detail-panel";
import { errorMessage } from "../../../../lib/api/client";
import { useIsAdmin } from "../../../../lib/auth/use-auth";
import { useRecordAuditLogs } from "../../../../lib/hooks/audit-hooks";
import { cn } from "../../../../lib/utils";
import {
  useChangeStage, useCompleteAction, useCrmOrganization, useOrgActions, useOrgHistory, useTierColors,
} from "../hooks";
import { STAGES, stageLabel } from "../options";
import type { CrmStage } from "../../../../lib/api/types";

const FUNNEL = STAGES.filter((s) => s !== "rejected" && s !== "postponed");
const money = (v: string | null | undefined) => (v ? Number(v).toLocaleString() : null);
const today = () => new Date().toISOString().slice(0, 10);
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

function Stepper({ stage }: { stage: CrmStage }) {
  const closed = stage === "rejected" || stage === "postponed";
  const at = FUNNEL.findIndex((s) => s === stage);
  return (
    <div>
      {closed && (
        <p className="mb-2 inline-block rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
          {stageLabel(stage)}
        </p>
      )}
      <ol className="flex flex-wrap gap-1.5">
        {FUNNEL.map((s, i) => {
          const done = !closed && i < at;
          const current = !closed && i === at;
          return (
            <li
              key={s}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]",
                done && "border-green-200 bg-green-50 text-green-700",
                current && "border-[#2c317b] bg-[#2c317b] font-semibold text-white",
                !done && !current && "border-slate-200 text-slate-400",
              )}
            >
              {done && <Check size={11} />}
              {stageLabel(s)}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function OrganizationDetailPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const isAdmin = useIsAdmin();
  const { data: o, isLoading, error } = useCrmOrganization(id);
  const history = useOrgHistory(id);
  const actions = useOrgActions(id);
  const changeStage = useChangeStage();
  const toggle = useCompleteAction();
  const logs = useRecordAuditLogs("CrmOrganization" as Parameters<typeof useRecordAuditLogs>[0], id, isAdmin);
  const tierColors = useTierColors();

  const open = (actions.data ?? []).filter((a) => !a.completed_at);
  const done = (actions.data ?? []).filter((a) => a.completed_at);
  const overdue = !!o?.next_action_date && o.next_action_date < today();
  const lastChange = history.data?.[0]?.created_at;

  const actionRow = (a: NonNullable<typeof actions.data>[number]) => (
    <li key={a.id} className="flex items-start gap-2">
      <input
        type="checkbox" checked={!!a.completed_at} disabled={!isAdmin || toggle.isPending}
        onChange={(e) => toggle.mutate({ id: a.id, done: e.target.checked })} aria-label="Mark action done"
      />
      <span className={a.completed_at ? "line-through opacity-60" : ""}>
        {a.description}
        <span className="block text-xs text-black/50">
          {[
            a.assigned_to?.full_name, a.workstream?.name, a.priority && `Priority ${a.priority}`,
            a.due_date && `Due ${a.due_date}`,
          ].filter(Boolean).join(" · ")}
        </span>
      </span>
    </li>
  );

  return (
    <DetailPanel
      title={o?.name ?? "Organization"}
      subtitle={o ? `Partnership #${o.ref_no ?? "—"}${o.owner ? ` · Owner: ${o.owner.full_name}` : ""}` : "Partnership details"}
      isLoading={isLoading}
      error={error ? errorMessage(error) : null}
      onClose={onClose}
      showAudit={isAdmin}
      audit={o?.audit as never}
      logs={logs.data}
      logsLoading={logs.isLoading}
      logsError={logs.error ? errorMessage(logs.error) : null}
      items={
        o
          ? [
              {
                label: "Workflow",
                value: (
                  <div className="space-y-2">
                    <Stepper stage={o.stage} />
                    {lastChange && (
                      <p className="text-xs text-black/50">
                        {daysSince(lastChange)} day(s) in this stage · since {formatDateTime(lastChange)}
                      </p>
                    )}
                    {isAdmin && (
                      <div>
                        <select
                          className="rounded-lg border border-black/10 bg-white px-2 py-1 text-sm"
                          value={o.stage} disabled={changeStage.isPending}
                          aria-label="Move to stage"
                          onChange={(e) => changeStage.mutate({ id, to_stage: e.target.value as CrmStage })}
                        >
                          {STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}
                        </select>
                        {changeStage.error && <p className="mt-1 text-xs text-red-600">{errorMessage(changeStage.error)}</p>}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                label: "Next step",
                value: o.next_action ? (
                  <div>
                    {o.next_action}
                    <span className={cn("block text-xs", overdue ? "font-semibold text-red-600" : "text-black/50")}>
                      {o.next_action_date ? `${overdue ? "Overdue · " : "Due "}${o.next_action_date}` : "No date"}
                    </span>
                  </div>
                ) : null,
              },
              { label: "Blocker", value: o.blocker ? <span className="text-red-600">{o.blocker}</span> : null },
              { label: "Status", value: o.status_description },
              {
                label: "Pipeline",
                value: o.annual_value_etb || o.success_probability != null
                  ? `${money(o.annual_value_etb) ?? "—"} ETB × ${o.success_probability ?? "—"}% = ${money(o.weighted_value_etb) ?? "—"} ETB weighted`
                  : null,
              },
              {
                label: "Priority",
                value: o.tier ? (
                  <div>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span className="size-2.5 rounded-full" style={{ backgroundColor: tierColors[o.tier] ?? "#94a3b8" }} />
                      {stageLabel(o.tier)} · score {o.weighted_score ?? "—"}
                    </span>
                    <span className="block text-xs text-black/50">
                      Reach {o.reach_score ?? "–"} · Need {o.need_score ?? "–"} · Network {o.network_fit_score ?? "–"} · Ease {o.ease_score ?? "–"} · Revenue {o.revenue_score ?? "–"}
                    </span>
                  </div>
                ) : null,
              },
              {
                label: `Open actions (${o.open_action_count}${o.overdue_action_count ? `, ${o.overdue_action_count} overdue` : ""})`,
                value: open.length ? <ul className="space-y-1.5">{open.map(actionRow)}</ul> : null,
              },
              {
                label: `Contacts (${o.contacts.length})`,
                value: o.contacts.length ? (
                  <ul className="space-y-1">
                    {o.contacts.map((c) => (
                      <li key={c.id}>
                        {c.full_name}{c.position ? `, ${c.position}` : ""}
                        {c.is_last_contact && <span className="ml-1.5 rounded bg-sky-50 px-1.5 text-[10px] font-semibold text-sky-700">Last contact</span>}
                        <span className="block text-xs text-black/50">{[c.phone, c.email].filter(Boolean).join(" · ")}</span>
                      </li>
                    ))}
                  </ul>
                ) : null,
              },
              {
                label: "Stage history",
                value: history.data?.length ? (
                  <ol className="space-y-2 border-l border-slate-200 pl-3">
                    {history.data.map((h) => (
                      <li key={h.id} className="relative">
                        <span className="absolute -left-[17px] top-1.5 size-2 rounded-full bg-[#2c317b]" />
                        {h.from_stage ? `${stageLabel(h.from_stage)} → ` : "Started as "}
                        <strong>{stageLabel(h.to_stage)}</strong>
                        {h.note && <span className="block text-sm">{h.note}</span>}
                        <span className="block text-xs text-black/50">{formatDateTime(h.created_at)}</span>
                      </li>
                    ))}
                  </ol>
                ) : null,
              },
              { label: "Completed actions", value: done.length ? <ul className="space-y-1.5">{done.map(actionRow)}</ul> : null },
              { label: "Type", value: o.org_type ? stageLabel(o.org_type) : null },
              {
                label: "Use cases",
                value: o.use_cases.length ? (
                  <ul className="space-y-0.5">{o.use_cases.map((u) => <li key={u.id}>• {u.name}</li>)}</ul>
                ) : null,
              },
              {
                label: "Website",
                value: o.url ? (
                  <a href={/^https?:\/\//i.test(o.url) ? o.url : `https://${o.url}`} target="_blank" rel="noreferrer" className="break-all underline">
                    {o.url}
                  </a>
                ) : null,
              },
              { label: "Notes", value: o.notes },
              { label: "Created", value: formatDateTime(o.created_at) },
              { label: "Updated", value: formatDateTime(o.updated_at) },
            ]
          : []
      }
    />
  );
}