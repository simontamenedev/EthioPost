import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../lib/api/client";
import { createCrudHooks } from "../../../lib/api/crud-hooks";
import type {
  CrmAction, CrmContact, CrmOrganization, CrmOrganizationDetail, CrmOrganizationPayload,CrmScoringConfig, CrmScoringConfigPayload, CrmTier,
  CrmOverview, CrmStage, CrmStageHistory,BulkCreateItem, BulkOrganizationResult, BulkUpdateItem, CrmOwner, CrmUseCase,
} from "../../../lib/api/types";
import { useMemo } from "react";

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


export function useCrmOwners() {
  return useQuery({
    queryKey: ["crm", "owners"],
    queryFn: () => api<CrmOwner[]>("/crm/owners", { query: { limit: 200 } }),
  });
}

export function useCrmUseCases() {
  return useQuery({
    queryKey: ["crm", "use-cases"],
    queryFn: () => api<CrmUseCase[]>("/crm/use-cases", { query: { limit: 200 } }),
  });
}

export function useBulkCreateOrganizations() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: BulkCreateItem[]) =>
      api<BulkOrganizationResult>("/crm/organizations/bulk", { method: "POST", json: { items } }),
    onSuccess: () => qc.invalidateQueries(), // organizations, owners, overview
  });
}

export function useBulkUpdateOrganizations() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: BulkUpdateItem[]) =>
      api<BulkOrganizationResult>("/crm/organizations/bulk", { method: "PATCH", json: { items } }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useScoringConfig() {
  return useQuery({
    queryKey: ["crm", "scoring-config"],
    queryFn: () => api<CrmScoringConfig>("/crm/scoring-config"),
    staleTime: 5 * 60_000,
  });
}

/** { tier_1: "#22C55E", ... } from the saved configuration. Empty until loaded. */
export function useTierColors(): Partial<Record<CrmTier, string>> {
  const { data } = useScoringConfig();
  return useMemo(
    () => (data ? { tier_1: data.tier_1_color, tier_2: data.tier_2_color, tier_3: data.tier_3_color } : {}),
    [data],
  );
}

export function useSaveScoringConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ config, recalculate }: { config: CrmScoringConfigPayload; recalculate: boolean }) =>
      api<CrmScoringConfig>("/crm/scoring-config", { method: "PUT", query: { recalculate }, json: config }),
    onSuccess: () => qc.invalidateQueries(), // colors, scores and tiers change everywhere
  });
}

/** Create / rename / delete for the small name lists (owners: full_name, use cases: name). */
export function useLookupCrud(path: "owners" | "use-cases", field: "full_name" | "name") {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["crm", path] });
  return {
    create: useMutation({
      mutationFn: (value: string) => api(`/crm/${path}`, { method: "POST", json: { [field]: value } }),
      onSuccess: done,
    }),
    rename: useMutation({
      mutationFn: ({ id, value }: { id: string; value: string }) =>
        api(`/crm/${path}/${id}`, { method: "PATCH", json: { [field]: value } }),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api(`/crm/${path}/${id}`, { method: "DELETE" }),
      onSuccess: done,
    }),
  };
}