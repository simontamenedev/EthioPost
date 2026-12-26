"use client";
import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { branchesApi, regionsApi, tenantsApi } from "../../../../dfs/hooks/resources";
import { useMe } from "../../../../dfs/hooks/useAuth";
import { can } from "../../../../dfs/lib/permissions";
import type { Branch } from "../../../../dfs/lib/schemas";
import AdvancedFilter, { type FilterGroup, type FilterState, filtersToParams } from "../../../../dfs/components/ui/AdvancedFilter";
import { Button } from "../../../../dfs/components/ui/Button";
import { PageHeader } from "../../../../dfs/components/ui/Card";
import { type Column, DataTable, RowActions } from "../../../../dfs/components/ui/DataTable";
import { inputCls } from "../../../../dfs/components/ui/Field";
import { ConfirmModal } from "../../../../dfs/components/ui/Modal";
import BranchMap from "../../../../dfs/components/ui/BranchMap";
import BranchForm from "../../../../dfs/features/branches/BranchForm";
import BranchDetail from "../../../../dfs/features/branches/BranchDetail";
import { useDebounced } from "../../../../dfs/hooks/useDebounce";

const PAGE_SIZE = 10;

type ModalState =
  | { type: "create" } | { type: "edit"; branch: Branch }
  | { type: "view"; id: string } | { type: "delete"; branch: Branch } | null;

const ActiveBadge = ({ active }: { active: boolean }) => (
  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${active ? "bg-emerald-100 text-emerald-800" : "bg-black/10 text-black/60"}`}>
    {active ? "Active" : "Inactive"}
  </span>
);

export default function BranchesView() {
  const { data: me } = useMe();
  const isPlatform = me?.role === "platform_admin";
  const canCreate = can(me, "branches", "create");
  const canUpdate = can(me, "branches", "update");
  const canDelete = can(me, "branches", "delete");

  const [q, setQ] = useState("");
  const [sort, setSort] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [filters, setFilters] = useState<FilterState>({});
  const [modal, setModal] = useState<ModalState>(null);
  const search = useDebounced(q);

  const regions = regionsApi.useAll(!me?.region_id);
  const tenants = tenantsApi.useAll(isPlatform);
  const allBranches = branchesApi.useAll(true); // for the map: every branch, not just this page

  const groups = useMemo<FilterGroup[]>(() => [
    ...(me?.region_id ? [] : [{ kind: "options" as const, key: "region_id", label: "Region", options: (regions.data ?? []).map((r) => ({ value: r.id, label: r.name })) }]),
    ...(isPlatform ? [{ kind: "options" as const, key: "tenant_name", label: "Organization", options: (tenants.data ?? []).map((t) => ({ value: t.name, label: t.name })) }] : []),
  ], [me?.region_id, isPlatform, regions.data, tenants.data]);

  const list = branchesApi.useList({
    q: search, sort: sort || undefined, page, page_size: pageSize, filters: filtersToParams(groups, filters),
  });
  const remove = branchesApi.useRemove();

  const columns: Column<Branch>[] = [
    { header: "Branch", sortKey: "name", cell: (b) => <div><p className="font-medium">{b.name}</p><p className="text-xs text-black/50">{b.code}{b.name_am ? ` · ${b.name_am}` : ""}</p></div> },
    { header: "Organization", sortKey: "tenant_name", cell: (b) => b.tenant_name, hidden: !isPlatform },
    { header: "Region", sortKey: "region_name", cell: (b) => b.region_name || "—" },
    { header: "Phone", sortKey: "phone", cell: (b) => b.phone ?? "—" },
    { header: "Status", sortKey: "is_active", cell: (b) => <ActiveBadge active={b.is_active} /> },
  ];

  // Any change to what is being searched resets to the first page.
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  const close = () => setModal(null);

  return (
    <div className="p-4 md:p-8">
      <PageHeader
        title="Branches"
        subtitle={isPlatform ? "Across every organization" : "Your organization's branches"}
        action={canCreate && <Button onClick={() => setModal({ type: "create" })}><Plus className="h-4 w-4" aria-hidden />Add branch</Button>}
      />

      <BranchMap branches={allBranches.data ?? []} loading={allBranches.isLoading} />

      <div className="mb-4 flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-black/40" aria-hidden />
          <input value={q} onChange={(e) => reset(setQ)(e.target.value)} placeholder="Search branches…" aria-label="Search branches" className={`${inputCls} rounded-xl py-2.5 pl-10`} />
        </div>
        <AdvancedFilter groups={groups} value={filters} onChange={reset(setFilters)} />
      </div>

      <DataTable
        rows={list.data?.items}
        total={list.data?.total ?? 0}
        page={list.data?.page ?? page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        sort={sort}
        onSortChange={reset(setSort)}
        columns={columns}
        loading={list.isLoading}
        fetching={list.isFetching && !list.isLoading}
        error={list.error?.message}
        empty="No branches match."
        onRowClick={(b) => setModal({ type: "view", id: b.id })}
        actions={(b) => (
          <RowActions
            onView={() => setModal({ type: "view", id: b.id })}
            onEdit={canUpdate ? () => setModal({ type: "edit", branch: b }) : undefined}
            onDelete={canDelete ? () => setModal({ type: "delete", branch: b }) : undefined}
          />
        )}
      />

      {modal?.type === "create" && <BranchForm onClose={close} />}
      {modal?.type === "edit" && <BranchForm branch={modal.branch} onClose={close} />}
      {modal?.type === "view" && <BranchDetail id={modal.id} onClose={close} onEdit={canUpdate ? () => {
        const row = list.data?.items.find((x) => x.id === modal.id);
        if (row) setModal({ type: "edit", branch: row });
      } : undefined} />}
      {modal?.type === "delete" && (
        <ConfirmModal
          onClose={close}
          title="Delete branch?"
          message={`“${modal.branch.name}” (${modal.branch.code}) will be removed. Branches that still have agents can’t be deleted.`}
          loading={remove.isPending}
          error={remove.error?.message}
          onConfirm={() => remove.mutate(modal.branch.id, { onSuccess: close })}
        />
      )}
    </div>
  );
}