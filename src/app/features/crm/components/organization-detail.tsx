"use client";

import { DetailPanel, formatDateTime } from "../../../../components/ui/detail-panel";
import { errorMessage } from "../../../../lib/api/client";
import { useIsAdmin } from "../../../../lib/auth/use-auth";
import { useRecordAuditLogs } from "../../../../lib/hooks/audit-hooks";
import {
  useChangeStage, useCompleteAction, useCrmOrganization, useOrgActions, useOrgHistory,
} from "../hooks";
import { STAGE_OPTIONS, stageLabel } from "../options";
import type { CrmStage } from "../../../../lib/api/types";

export function OrganizationDetailPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const isAdmin = useIsAdmin();
  const { data: o, isLoading, error } = useCrmOrganization(id);
  const history = useOrgHistory(id);
  const actions = useOrgActions(id);
  const changeStage = useChangeStage();
  const toggle = useCompleteAction();
  const logs = useRecordAuditLogs("CrmOrganization", id, isAdmin);

  return (
    <DetailPanel
      title={o?.name ?? "Organization"}
      subtitle="Partnership details"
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
                label: "Stage",
                value: isAdmin ? (
                  <div>
                    <select
                      className="rounded-lg border border-black/10 bg-white px-2 py-1 text-sm"
                      value={o.stage}
                      disabled={changeStage.isPending}
                      onChange={(e) => changeStage.mutate({ id, to_stage: e.target.value as CrmStage })}
                    >
                      {STAGE_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                    {changeStage.error && <p className="mt-1 text-xs text-red-600">{errorMessage(changeStage.error)}</p>}
                  </div>
                ) : stageLabel(o.stage),
              },
              { label: "Type", value: o.org_type ? stageLabel(o.org_type) : null },
              { label: "Tier", value: o.tier ? stageLabel(o.tier) : null },
              { label: "Weighted score", value: o.weighted_score },
              {
                label: "Annual value (ETB)",
                value: o.annual_value_etb ? Number(o.annual_value_etb).toLocaleString() : null,
              },
              { label: "Success probability", value: o.success_probability != null ? `${o.success_probability}%` : null },
              {
                label: "Scores",
                value: `Reach ${o.reach_score ?? "–"} · Need ${o.need_score ?? "–"} · Network ${o.network_fit_score ?? "–"} · Ease ${o.ease_score ?? "–"} · Revenue ${o.revenue_score ?? "–"}`,
              },
              { label: "Status", value: o.status_description },
              { label: "Blocker", value: o.blocker },
              { label: "Use cases", value: o.use_cases.map((u) => u.name).join(", ") || null },
              {
                label: "Contacts",
                value: o.contacts.length ? (
                  <ul className="space-y-1">
                    {o.contacts.map((c) => (
                      <li key={c.id}>
                        {c.full_name}{c.position ? `, ${c.position}` : ""}
                        <span className="block text-xs text-black/50">{[c.phone, c.email].filter(Boolean).join(" · ")}</span>
                      </li>
                    ))}
                  </ul>
                ) : null,
              },
              {
                label: `Actions (${o.open_action_count} open, ${o.overdue_action_count} overdue)`,
                value: actions.data?.length ? (
                  <ul className="space-y-1">
                    {actions.data.map((a) => (
                      <li key={a.id} className="flex items-start gap-2">
                        <input
                          type="checkbox" checked={!!a.completed_at} disabled={!isAdmin || toggle.isPending}
                          onChange={(e) => toggle.mutate({ id: a.id, done: e.target.checked })}
                          aria-label="Mark action done"
                        />
                        <span className={a.completed_at ? "line-through opacity-60" : ""}>
                          {a.description}
                          {a.due_date && <span className="block text-xs text-black/50">Due {a.due_date}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null,
              },
              {
                label: "Stage history",
                value: history.data?.length ? (
                  <ul className="space-y-1 text-sm">
                    {history.data.map((h) => (
                      <li key={h.id}>
                        {h.from_stage ? `${stageLabel(h.from_stage)} → ` : "Started as "}
                        <strong>{stageLabel(h.to_stage)}</strong>
                        <span className="block text-xs text-black/50">{formatDateTime(h.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null,
              },
              { label: "Website", value: o.url },
              { label: "Notes", value: o.notes },
              { label: "Created", value: formatDateTime(o.created_at) },
              { label: "Updated", value: formatDateTime(o.updated_at) },
            ]
          : []
      }
    />
  );
}