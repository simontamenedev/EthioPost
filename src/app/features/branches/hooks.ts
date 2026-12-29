import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../lib/api/client";
import { Branch, BranchPayload } from "../../../lib/api/types";
import { createCrudHooks } from "../../../lib/api/crud-hooks";

const branches = createCrudHooks<Branch, BranchPayload, Partial<BranchPayload>, { district_id?: string }>("branches");

export const branchKeys = branches.keys;
export const useBranches = branches.useList;
export const useBranch = branches.useOne;
export const useCreateBranch = branches.useCreate;
export const useUpdateBranch = branches.useUpdate;
export const useDeleteBranch = branches.useDelete;

type BranchPage = { items: Branch[]; total: number; page: number; page_size: number; pages: number };

export function useBranchLookup() {
  // GET /branches returns a page object, not an array.
  const params = { page_size: 1000 };
  const query = useQuery({
    queryKey: branchKeys.list({ ...params, lookup: true }),
    queryFn: ({ signal }) => api<BranchPage>("/branches", { query: params, signal }),
  });
  return useMemo(() => {
    const rows = query.data?.items ?? [];
    return {
      isLoading: query.isLoading,
      rows,
      nameOf: (id: string) => rows.find((b) => b.id === id)?.name ?? "—",
    };
  }, [query.data, query.isLoading]);
}