"use client";

import { useMemo } from "react";
import { RoleBadge, StatusBadge } from "../../../../components/ui/badge";
import type { Column } from "../../../../components/ui/data-table";
import type { FieldConfig } from "../../../../components/ui/entity-form";
import { ResourceManager } from "../../../../components/ui/resource-manager";
import { useCurrentUser } from "../../../../lib/auth/use-auth";
import { STATUS_OPTIONS } from "../../../../lib/options";
import { formatDate } from "../../../../lib/utils";
import { useCreateUser, useDeleteUser, useRoles, useTenantOptions, useUpdateUser, useUsers } from "../hooks";
import { BRANCH_ROLES, userCreateSchema, userUpdateSchema, type UserFormValues } from "../schema";
import type { User, UserCreatePayload, UserUpdatePayload } from "../../../../lib/api/types";
import { BranchTree } from "./branch-tree";
import { UserPermissionsPanel } from "./user-permissions-panel";

const columns: Column<User>[] = [
  {
    key: "name",
    header: "User",
    cell: (u) => (
      <div>
        <p className="font-semibold text-slate-900 dark:text-white">{u.name}</p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-white/60">@{u.username}</p>
      </div>
    ),
  },
  { key: "email", header: "Email", cell: (u) => u.email },
  { key: "role", header: "Role", cell: (u) => <RoleBadge role={u.role} /> },
  {
    key: "scope",
    header: "Branch access",
    cell: (u) =>
      u.branch_scope === "selected" ? `${u.branch_ids.length} selected` : u.branch_scope === "region" ? `${u.region_ids.length} region(s)` : "All",
  },
  { key: "status", header: "Status", cell: (u) => <StatusBadge status={u.status} /> },
  { key: "created", header: "Created", cell: (u) => formatDate(u.created_at) },
];

const toUpdatePayload = (v: UserFormValues): UserUpdatePayload => {
  const scoped = BRANCH_ROLES.includes(v.role);

  return {
    name: v.name,
    username: v.username,
    email: v.email,
    role: v.role,
    status: v.status,
    branch_scope: scoped ? v.branch_scope : "all",
    region_ids: scoped && v.branch_scope === "region" ? v.region_ids : [],
    branch_ids: scoped && v.branch_scope === "selected" ? v.branch_ids : [],
    ...(v.password ? { password: v.password } : {}),
  };
};

export function UsersView() {
  const me = useCurrentUser();
  const create = useCreateUser();
  const update = useUpdateUser();
  const remove = useDeleteUser();
  const roles = useRoles();
  const isPlatform = me?.role === "platform_admin";
  const tenants = useTenantOptions(isPlatform);

  const fields = useMemo<FieldConfig<UserFormValues>[]>(
    () => [
      { name: "name", label: "Full name", placeholder: "e.g. Abebe Kebede", autoComplete: "off" },
      { name: "username", label: "Username", placeholder: "e.g. abebe" },
      { name: "email", label: "Email", type: "email", placeholder: "name@example.com" },
      { name: "password", label: "Password", type: "password", placeholder: "At least 8 characters", autoComplete: "new-password", modes: ["create"] },
      { name: "password", label: "New password", type: "password", placeholder: "Leave blank to keep the current one", autoComplete: "new-password", modes: ["edit"] },
      {
        name: "role",
        label: "Role",
        type: "select",
        placeholder: "Select role",
        hint: "Changing the role resets permissions to that role's defaults.",
        options: (roles.data ?? []).filter((r) => r.assignable).map((r) => ({ value: r.role, label: r.label })),
      },
      ...(isPlatform
        ? [{
            name: "tenant_id" as const,
            label: "Organization (optional)",
            type: "select" as const,
            placeholder: "No organization",
            options: (tenants.data ?? []).map((t) => ({ value: t.id, label: t.name })),
            visible: (values: UserFormValues) => values.role !== "platform_admin",
          }]
        : []),
      {
        name: "branch_ids",
        label: "Branch access",
        type: "custom",
        visible: (values) => BRANCH_ROLES.includes(values.role),
        render: ({ values, set }) => (
          <BranchTree
            tenantId={values.tenant_id}
            value={values}
            onChange={(next) => {
              set("branch_scope", next.branch_scope);
              set("region_ids", next.region_ids);
              set("branch_ids", next.branch_ids);
            }}
          />
        ),
      },
      { name: "status", label: "Status", type: "select", options: STATUS_OPTIONS, placeholder: "Select status" },
    ],
    [roles.data, tenants.data, isPlatform],
  );

  return (
    <ResourceManager<User, UserFormValues, UserCreatePayload, UserUpdatePayload>
      module="users"
      title="Users"
      description="Manage accounts, roles, branch access and permissions."
      singular="user"
      searchPlaceholder="Search name, username or email…"
      columns={columns}
      useList={useUsers}
      createMutation={create}
      updateMutation={update}
      deleteMutation={remove}
      createSchema={userCreateSchema}
      updateSchema={userUpdateSchema}
      fields={fields}
      emptyValues={{
        name: "", username: "", email: "", password: "", role: "user", status: "active",
        tenant_id: "", branch_scope: "all", region_ids: [], branch_ids: [],
      }}
      toFormValues={(u) => ({
        name: u.name, username: u.username, email: u.email, password: "", role: u.role, status: u.status,
        tenant_id: u.tenant_id ?? "", branch_scope: u.branch_scope,
        region_ids: u.region_ids, branch_ids: u.branch_ids,
      })}
      toCreatePayload={(v) => ({
        ...toUpdatePayload(v),
        password: v.password,
        tenant_id: v.tenant_id || null,
      } as UserCreatePayload)}
      toUpdatePayload={(v) => ({
        ...toUpdatePayload(v),
        ...(isPlatform ? { tenant_id: v.tenant_id || null } : {}),
      })}
      rowLabel={(u) => u.name}
      canDeleteRow={(u) => u.id !== me?.id}
      modalSize="md"
      renderDetail={(row, close) => <UserPermissionsPanel key={row.id} id={row.id} onClose={close} />}
    />
  );
}