import { useMe } from "../dfs/hooks/useAuth";
import { useIsAdmin } from "../lib/auth/use-auth";


export type Module =
  | "agents" | "branches" | "districts" | "imports" | "fsps"
  | "service_types" | "service_type_targets"
  | "commission_rates" | "commission_rules" | "crm";

type Action = "view" | "create" | "update" | "delete";

/** Same rules as has_permission() on the backend. All these modules are platform-managed:
 *  other roles can only view, and only if they were granted "view".
 *  Without a module, falls back to the old admin check so other pages keep working. */
export function usePermissions(module?: Module) {
  const { data: me } = useMe();
  const isAdmin = useIsAdmin();

  const allowed = (action: Action): boolean => {
    if (!module) return action === "view" || isAdmin;
    if (me?.role === "platform_admin") return true;
    if (action !== "view") return false;
    return me?.permissions?.[module]?.includes("view") ?? false;
  };

  return {
    canView: allowed("view"),
    canCreate: allowed("create"),
    canUpdate: allowed("update"),
    canDelete: allowed("delete"),
  };
}
