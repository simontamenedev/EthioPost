import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../lib/api/client";
import { createCrudHooks } from "../../../lib/api/crud-hooks";
import type {
  CrmAction, CrmContact, CrmOrganization, CrmOrganizationDetail, CrmOrganizationPayload,
  CrmOverview, CrmStage, CrmStageHistory,
} from "../../../lib/api/types";

type OrgFilters = { stage?: string; tier?: string; org_type?: string; owner_id?: string; use_case_id?: string };

const orgs = createCrudHooks<CrmOrganization, CrmOrganizationPayload, Partial<CrmOrganizationPayload>, OrgFilters>(
  "crm/organizations",
);

export const crmOrgKeys = orgs.keys;
export const useCrmOrganizations = orgs.useList;
// The detail endpoint returns contacts and action counts on top of the list shape.
export const useCrmOrganization = orgs.useOne as unknown as (
  id: string,
) => ReturnType<typeof orgs.useOne> & { data?: CrmOrganizationDetail };
export const useCreateCrmOrganization = orgs.useCreate;
export const useUpdateCrmOrganization = orgs.useUpdate;
export const useDeleteCrmOrganization = orgs.useDelete;

export function useOrgHistory(id: string) {
  return useQuery({
    queryKey: ["crm", "history", id],
    queryFn: () => api<CrmStageHistory[]>(`/crm/organizations/${id}/history`),
  });
}

export function useOrgActions(id: string) {
  return useQuery({
    queryKey: ["crm", "actions", id],
    queryFn: () => api<CrmAction[]>("/crm/actions", { query: { organization_id: id, limit: 50 } }),
  });
}

export function useChangeStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, to_stage }: { id: string; to_stage: CrmStage }) =>
      api<CrmOrganization>(`/crm/organizations/${id}/stage`, { method: "POST", json: { to_stage } }),
    onSuccess: () => qc.invalidateQueries(), // list, detail, history and overview all change
  });
}

export function useCompleteAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) =>
      api<CrmAction>(`/crm/actions/${id}/${done ? "complete" : "reopen"}`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useAddContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ organization_id, ...body }: Omit<CrmContact, "id">) =>
      api<CrmContact>(`/crm/organizations/${organization_id}/contacts`, { method: "POST", json: body }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useCrmOverview() {
  return useQuery({
    queryKey: ["crm", "overview"],
    queryFn: () => api<CrmOverview>("/crm/overview"),
  });
}