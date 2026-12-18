"use client";

import { useMemo, useState } from "react";
import type { ZodType } from "zod";

import { useCreateCrmOrganization, useCrmOrganizations, useDeleteCrmOrganization, useTierColors, useUpdateCrmOrganization } from "../hooks";
import { crmOrgSchema, type CrmOrgFormValues } from "../schema";
import { ORG_TYPE_OPTIONS, STAGE_OPTIONS, TIER_OPTIONS, stageLabel } from "../options";
import type { CrmOrganization, CrmOrganizationPayload, CrmOrgType, CrmStage, CrmTier } from "../../../../lib/api/types";
import { Column } from "../../../../components/ui/data-table";
import { FieldConfig } from "../../../../components/ui/entity-form";
import { ResourceManager } from "../../../../components/ui/resource-manager";
import { OrganizationDetailPanel } from "./organization-detail";
import { useIsAdmin } from "../../../../lib/auth/use-auth";
import { Button } from "../../../../components/ui/button";
import { BulkOrganizationsDialog } from "./bulk-organizations";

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
const money = (v: string | null | undefined) => (v ? Number(v).toLocaleString() : "—");
const dash = (v: string | number | null | undefined) => (v == null || v === "" ? "—" : v);
const clamp = (v: string | null | undefined) =>
  v ? <p className="line-clamp-3 whitespace-pre-line" title={v}>{v}</p> : "—";
const href = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);

const NUM = "whitespace-nowrap";
const WIDE = "min-w-[14rem] max-w-[22rem]";

export function OrganizationsView() {
  const create = useCreateCrmOrganization();
  const update = useUpdateCrmOrganization();
  const remove = useDeleteCrmOrganization();
  const isAdmin = useIsAdmin();
  const [bulk, setBulk] = useState<"create" | "update" | null>(null);
  const tierColors = useTierColors();

  const LONG = "whitespace-nowrap"; // never wrap; the cell grows instead

const columns = useMemo<Column<CrmOrganization>[]>(
  () => [
    { key: "ref", header: "ID", className: "whitespace-nowrap", cell: (o) => dash(o.ref_no) },
    {
      key: "name", header: "Organization", className: "min-w-[16rem]",
      cell: (o) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-white">{o.name}</p>
          {o.blocker && <p className="mt-0.5 text-xs font-medium text-red-600">Blocked</p>}
        </div>
      ),
    },
    { key: "type", header: "Type", className: "whitespace-nowrap", cell: (o) => (o.org_type ? stageLabel(o.org_type) : "—") },
    { key: "owner", header: "Owner", className: "whitespace-nowrap min-w-[9rem]", cell: (o) => o.owner?.full_name ?? "—" },
    { key: "stage", header: "Stage", className: "whitespace-nowrap min-w-[11rem]", cell: (o) => stageLabel(o.stage) },
    {
      key: "tier", header: "Tier", className: "whitespace-nowrap",
      cell: (o) =>
        o.tier ? (
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: tierColors[o.tier] ?? "#94a3b8" }} />
            {stageLabel(o.tier)}
          </span>
        ) : "—",
    },
    { key: "score", header: "Weighted score", className: "whitespace-nowrap", cell: (o) => dash(o.weighted_score) },
    { key: "value", header: "Annual value (ETB)", className: "whitespace-nowrap", cell: (o) => money(o.annual_value_etb) },
    {
      key: "use_cases", header: "Use cases", className: "min-w-[22rem]",
      cell: (o) =>
        o.use_cases.length ? (
          <ul className="space-y-0.5">
            {o.use_cases.map((u) => (
              <li key={u.id} className="max-w-[30rem] truncate" title={u.name}>• {u.name}</li>
            ))}
          </ul>
        ) : "—",
    },
    {
      key: "next_action", header: "Next action expected", className: "min-w-[18rem]",
      cell: (o) => (o.next_action ? <span className="block max-w-[26rem] truncate" title={o.next_action}>{o.next_action}</span> : "—"),
    },
    { key: "next_date", header: "Next action date", className: "whitespace-nowrap", cell: (o) => dash(o.next_action_date) },
    {
      key: "status", header: "Status description", className: "min-w-[18rem]",
      cell: (o) => (o.status_description ? <span className="block max-w-[26rem] truncate" title={o.status_description}>{o.status_description}</span> : "—"),
    },
    { key: "last_contact", header: "Last contact person", className: "whitespace-nowrap min-w-[11rem]", cell: (o) => o.last_contact_name ?? "—" },
    {
      key: "url", header: "Website", className: "whitespace-nowrap min-w-[18rem]",
      cell: (o) =>
        o.url ? (
          <a href={href(o.url)} target="_blank" rel="noreferrer" title={o.url}
             className="block max-w-[26rem] truncate text-[#2c317b] underline dark:text-white">
            {o.url}
          </a>
        ) : "—",
    },
  ],
  [tierColors],
);

  const score = (name: keyof CrmOrgFormValues, label: string): FieldConfig<CrmOrgFormValues> => ({
    name, label, type: "number", placeholder: "1 to 5",
  });

  // Kept only because ResourceManager requires a form; it is not shown while allowCreate/allowEdit are false.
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
    <>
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
        createSchema={crmOrgSchema as unknown as ZodType<CrmOrgFormValues, CrmOrgFormValues>}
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
        toCreatePayload={(v) => ({ ...toPayload(v), stage: v.stage as CrmStage })}
        toUpdatePayload={toPayload}
        rowLabel={(o) => o.name}
        modalSize="lg"
        allowCreate={false}
        allowEdit={false}
        showStatusFilter={false}
        headerActions={
          isAdmin ? (
            <>
              <Button variant="primary" onClick={() => setBulk("create")}>Bulk add</Button>
              <Button onClick={() => setBulk("update")}>Bulk edit</Button>
            </>
          ) : undefined
        }
        rowStyle={(o) => (o.tier && tierColors[o.tier] ? { backgroundColor: `${tierColors[o.tier]}26` } : undefined)}
        renderDetail={(row, close) => <OrganizationDetailPanel key={row.id} id={row.id} onClose={close} />}
      />
      {bulk && <BulkOrganizationsDialog mode={bulk} onClose={() => setBulk(null)} />}
    </>
  );
}