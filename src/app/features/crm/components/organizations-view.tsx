"use client";

import { useMemo } from "react";

import { useCreateCrmOrganization, useCrmOrganizations, useDeleteCrmOrganization, useUpdateCrmOrganization } from "../hooks";
import { crmOrgSchema, type CrmOrgFormValues } from "../schema";
import { ORG_TYPE_OPTIONS, STAGE_OPTIONS, TIER_OPTIONS, stageLabel } from "../options";
import type { CrmOrganization, CrmOrganizationPayload, CrmOrgType, CrmStage, CrmTier } from "../../../../lib/api/types";
import { Column } from "../../../../components/ui/data-table";
import { FieldConfig } from "../../../../components/ui/entity-form";
import { ResourceManager } from "../../../../components/ui/resource-manager";
import { OrganizationDetailPanel } from "./organization-detail";

const str = (v: string) => v || null;
const int = (v: string) => (v === "" ? null : Number(v));

const toPayload = (v: CrmOrgFormValues): CrmOrganizationPayload => ({
  name: v.name,
  org_type: (v.org_type || null) as CrmOrgType | null,
  tier: (v.tier || null) as CrmTier | null,
  annual_value_etb: int(v.annual_value_etb),
  success_probability: int(v.success_probability),
  reach_score: int(v.reach_score),
  need_score: int(v.need_score),
  network_fit_score: int(v.network_fit_score),
  ease_score: int(v.ease_score),
  revenue_score: int(v.revenue_score),
  status_description: str(v.status_description),
  blocker: str(v.blocker),
  url: str(v.url),
  notes: str(v.notes),
});

const emptyValues: CrmOrgFormValues = {
  name: "", org_type: "", stage: "prospect", tier: "", annual_value_etb: "", success_probability: "",
  reach_score: "", need_score: "", network_fit_score: "", ease_score: "", revenue_score: "",
  status_description: "", blocker: "", url: "", notes: "",
};

const text = (v: string | number | null | undefined) => (v == null ? "" : String(v));

export function OrganizationsView() {
  const create = useCreateCrmOrganization();
  const update = useUpdateCrmOrganization();
  const remove = useDeleteCrmOrganization();

  const columns = useMemo<Column<CrmOrganization>[]>(
    () => [
      {
        key: "name",
        header: "Organization",
        cell: (o) => (
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">{o.name}</p>
            {o.blocker && <p className="mt-0.5 line-clamp-1 text-xs text-red-600">Blocked: {o.blocker}</p>}
          </div>
        ),
      },
      { key: "type", header: "Type", cell: (o) => (o.org_type ? stageLabel(o.org_type) : "—") },
      { key: "stage", header: "Stage", cell: (o) => stageLabel(o.stage) },
      { key: "tier", header: "Tier", cell: (o) => (o.tier ? stageLabel(o.tier) : "—") },
      { key: "score", header: "Score", cell: (o) => o.weighted_score ?? "—" },
      {
        key: "value", header: "Annual value (ETB)",
        cell: (o) => (o.annual_value_etb ? Number(o.annual_value_etb).toLocaleString() : "—"),
      },
    ],
    [],
  );

  const score = (name: keyof CrmOrgFormValues, label: string): FieldConfig<CrmOrgFormValues> => ({
    name, label, type: "number", placeholder: "1 to 5",
  });

  const fields = useMemo<FieldConfig<CrmOrgFormValues>[]>(
    () => [
      { name: "name", label: "Name", placeholder: "e.g. Commercial Bank of Ethiopia" },
      { name: "org_type", label: "Type", type: "select", options: ORG_TYPE_OPTIONS, placeholder: "Select a type" },
      { name: "stage", label: "Stage", type: "select", options: STAGE_OPTIONS, placeholder: "Select a stage" },
      { name: "tier", label: "Tier (set automatically once all five scores exist)", type: "select", options: TIER_OPTIONS, placeholder: "Select a tier" },
      { name: "annual_value_etb", label: "Annual value (ETB)", type: "number", placeholder: "0" },
      { name: "success_probability", label: "Success probability (%)", type: "number", placeholder: "0 to 100" },
      score("reach_score", "Reach"),
      score("need_score", "Need"),
      score("network_fit_score", "Network fit"),
      score("ease_score", "Ease"),
      score("revenue_score", "Revenue"),
      { name: "url", label: "Website", placeholder: "https://…" },
      { name: "status_description", label: "Status", type: "textarea", placeholder: "Where things stand" },
      { name: "blocker", label: "Blocker", type: "textarea", placeholder: "What is in the way" },
      { name: "notes", label: "Notes", type: "textarea", placeholder: "Optional notes" },
    ],
    [],
  );

  return (
    <ResourceManager<CrmOrganization, CrmOrgFormValues, CrmOrganizationPayload, Partial<CrmOrganizationPayload>>
      title="Partnerships"
      description="Organizations in the partnership pipeline, from first contact to operating."
      singular="organization"
      searchPlaceholder="Search organizations…"
      columns={columns}
      useList={useCrmOrganizations}
      createMutation={create}
      updateMutation={update}
      deleteMutation={remove}
      createSchema={crmOrgSchema}
      fields={fields}
      emptyValues={emptyValues}
      toFormValues={(o) => ({
        name: o.name, org_type: o.org_type ?? "", stage: o.stage, tier: o.tier ?? "",
        annual_value_etb: text(o.annual_value_etb), success_probability: text(o.success_probability),
        reach_score: text(o.reach_score), need_score: text(o.need_score),
        network_fit_score: text(o.network_fit_score), ease_score: text(o.ease_score),
        revenue_score: text(o.revenue_score), status_description: o.status_description ?? "",
        blocker: o.blocker ?? "", url: o.url ?? "", notes: o.notes ?? "",
      })}
      // stage is sent on create only; the backend rejects it on PATCH so history can't be bypassed
      toCreatePayload={(v) => ({ ...toPayload(v), stage: v.stage as CrmStage })}
      toUpdatePayload={toPayload}
      rowLabel={(o) => o.name}
      modalSize="lg"
      renderDetail={(row, close) => <OrganizationDetailPanel key={row.id} id={row.id} onClose={close} />}
    />
  );
}