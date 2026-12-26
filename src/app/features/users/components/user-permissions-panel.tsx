"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../../components/ui/button";
import { errorMessage } from "../../../../lib/api/client";
import { useCurrentUser } from "../../../../lib/auth/use-auth";
import { usePermissions } from "../../../../hooks/use-permissions";
import { usePermissionCatalog, useSavePermissions, useUpdateUser, useUser, useUserActivity } from "../hooks";
import type { Permissions, User } from "../../../../lib/api/types";
import { Access, BranchTree } from "./branch-tree";

const ACTIONS = ["view", "create", "update", "delete"];
const TABS = ["Permissions", "Branches", "Activity"] as const;

function BranchAccess({ user, locked, onSaved }: { user: User; locked: boolean; onSaved: () => unknown }) {
  const update = useUpdateUser();
  const [draft, setDraft] = useState<Access | null>(null);
  if (user.role === "platform_admin")
    return <p className="mt-4 text-sm">Platform admins always have access to all branches.</p>;

  async function save() {
    if (!draft) return;
    try {
      await update.mutateAsync({ id: user.id, data: draft });
      await onSaved();
      setDraft(null);
      toast.success("Branch access saved");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <div className="mt-3 space-y-3">
      <BranchTree tenantId={user.tenant_id ?? ""} value={draft ?? user} onChange={setDraft} disabled={locked} />
      {!locked && (
        <Button variant="primary" disabled={!draft || update.isPending} onClick={() => void save()}>
          Save branch access
        </Button>
      )}
    </div>
  );
}

function ActivityList({ userId }: { userId: string }) {
  const [limit, setLimit] = useState(20);
  const activity = useUserActivity(userId, limit);
  if (activity.isLoading) return <p className="mt-4 text-sm">Loading…</p>;
  if (activity.isError) return <p role="alert" className="mt-4 text-sm text-red-600">{errorMessage(activity.error)}</p>;
  const rows = activity.data ?? [];
  if (!rows.length) return <p className="mt-4 text-sm">No activity recorded yet.</p>;
  return (
    <div className="mt-3">
      <ul className="divide-y divide-slate-100 text-sm dark:divide-white/10">
        {rows.map((row) => (
          <li key={row.id} className="py-2">
            <p>
              <span className="font-semibold capitalize">{row.action}</span>
              {row.description ? ` · ${row.description}` : ""}
            </p>
            <p className="text-xs text-slate-500 dark:text-white/60">
              {new Date(row.created_at).toLocaleString()}
              {row.ip_address ? ` · ${row.ip_address}` : ""}
            </p>
          </li>
        ))}
      </ul>
      {rows.length === limit && limit < 100 && (
        <button type="button" onClick={() => setLimit(limit + 20)} className="mt-2 text-sm underline">Show more</button>
      )}
    </div>
  );
}

export function UserPermissionsPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const me = useCurrentUser();
  const user = useUser(id);
  const catalog = usePermissionCatalog();
  const save = useSavePermissions(id);
  const { canUpdate } = usePermissions("users");
  const [draft, setDraft] = useState<Permissions | null>(null); // null = no unsaved changes
  const [tab, setTab] = useState<(typeof TABS)[number]>("Permissions");

  const target = user.data;
  const value = draft ?? target?.permissions ?? {};
  const locked = !canUpdate || id === me?.id || target?.role === "platform_admin";

  function toggle(module: string, action: string) {
    const set = new Set(value[module] ?? []);
    if (set.has(action)) {
      set.delete(action);
      if (action === "view") set.clear(); // no view, no other rights
    } else {
      set.add(action);
      set.add("view");
    }
    setDraft({ ...value, [module]: [...set] });
  }

  async function submit(next: Permissions | null) {
    try {
      await save.mutateAsync(next);
      await user.refetch();
      setDraft(null);
      toast.success(next ? "Permissions saved" : "Permissions reset to role defaults");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#161a5c]">
      <div className="flex items-center justify-between gap-2">
        <h2 className="truncate font-semibold">{target?.name ?? "…"}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className="p-1"><X size={16} /></button>
      </div>

      <div role="tablist" className="mt-3 flex gap-4 border-b border-slate-200 text-sm dark:border-white/10">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={tab === t ? "border-b-2 border-[#f3ad1c] pb-2 font-semibold" : "pb-2 text-slate-500"}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "Branches" && target && (
        <BranchAccess user={target} locked={!canUpdate || id === me?.id} onSaved={() => user.refetch()} />
      )}
      {tab === "Activity" && <ActivityList userId={id} />}

      {tab !== "Permissions" ? null : user.isLoading || catalog.isLoading ? (
        <p className="mt-4 text-sm">Loading…</p>
      ) : user.isError || catalog.isError ? (
        <p role="alert" className="mt-4 text-sm text-red-600">Couldn’t load permissions.</p>
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr>
              <th className="text-left font-medium">Module</th>
              {ACTIONS.map((a) => <th key={a} className="px-2 font-medium capitalize">{a}</th>)}
            </tr>
          </thead>
          <tbody>
            {Object.entries(catalog.data ?? {}).map(([module, supported]) => (
              <tr key={module} className="border-t border-slate-100 dark:border-white/10">
                <td className="py-1.5 capitalize">{module.replaceAll("_", " ")}</td>
                {ACTIONS.map((a) => (
                  <td key={a} className="text-center">
                    {supported.includes(a) && (
                      <input
                        type="checkbox"
                        aria-label={`${a} ${module}`}
                        checked={target?.role === "platform_admin" || (value[module]?.includes(a) ?? false)}
                        disabled={locked || save.isPending}
                        onChange={() => toggle(module, a)}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {tab === "Permissions" && !locked && (
        <div className="mt-4 flex gap-2">
          <Button variant="primary" disabled={!draft || save.isPending} onClick={() => void submit(draft)}>
            Save permissions
          </Button>
          <button type="button" disabled={save.isPending} onClick={() => void submit(null)} className="px-3 text-sm underline">
            Reset to role defaults
          </button>
        </div>
      )}
    </div>
  );
}