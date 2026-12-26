// features/users/hooks/index.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../lib/api/client";
import { createCrudHooks } from "../../../lib/api/crud-hooks";
import type { Activity, BranchNode, Permissions, RoleInfo, User, UserCreatePayload, UserUpdatePayload } from "../../../lib/api/types";

const users = createCrudHooks<User, UserCreatePayload, UserUpdatePayload, { role?: string }>("users");

export const userKeys = users.keys;
export const useUsers = users.useList;
export const useUser = users.useOne;
export const useCreateUser = users.useCreate;
export const useUpdateUser = users.useUpdate;
export const useDeleteUser = users.useDelete;

type Named = { id: string; name: string };

export const useRoles = () =>
  useQuery({ queryKey: ["roles"], queryFn: () => api<RoleInfo[]>("/roles") });

export const useRegionOptions = () =>
  useQuery({ queryKey: ["regions", "options"], queryFn: () => api<Named[]>("/regions?limit=200") });

/** Only platform admins pick an organization. */
export const useTenantOptions = (enabled: boolean) =>
  useQuery({ queryKey: ["tenants", "options"], queryFn: () => api<Named[]>("/tenants?limit=200"), enabled });

export const useBranchTree = (tenantId: string) =>
  useQuery({
    queryKey: ["branch-tree", tenantId],
    queryFn: () => api<BranchNode[]>(`/users/branch-tree${tenantId ? `?tenant_id=${tenantId}` : ""}`),
  });

export const useUserActivity = (userId: string, limit: number) =>
  useQuery({
    queryKey: ["users", userId, "activity", limit],
    queryFn: () => api<Activity[]>(`/users/${userId}/activity?limit=${limit}`),
  });

export const usePermissionCatalog = () =>
  useQuery({ queryKey: ["permission-catalog"], queryFn: () => api<Permissions>("/permissions/catalog") });

export function useSavePermissions(userId: string) {
  const client = useQueryClient();
  return useMutation({
    /** null = reset to the role's defaults */
    mutationFn: (permissions: Permissions | null) =>
      permissions
        ? api<{ permissions: Permissions }>(`/users/${userId}/permissions`, { method: "PUT", json: { permissions } })
        : api<{ permissions: Permissions }>(`/users/${userId}/permissions/reset`, { method: "POST", json: {} }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["users"] }),
  });
}