"use client";

import { CSSProperties, useCallback, useState, type ReactNode } from "react";
import { ChevronRight, Eye, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { DefaultValues, FieldValues } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { Badge } from "./badge";
import { Button } from "./button";
import { ConfirmDialog } from "./confirm-dialog";
import { DataTable, type Column, type Sort } from "./data-table";
import { EntityForm, type FieldConfig } from "./entity-form";
import { Modal } from "./modal";
import { focusRing, inputBase } from "./styles";
import { ListParams, Status } from "../../lib/api/types";
import { useDebouncedValue } from "../../lib/hooks/use-debounced-value";
import { errorMessage } from "../../lib/api/client";
import { cn } from "../../lib/utils";
import { usePermissions, type Module } from "../../hooks/use-permissions";

const DEFAULT_PAGE_SIZE = 10;

type QueryLike<TRow> = {
  data: TRow[] | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => unknown;
};
type MutationLike<V> = { mutateAsync: (variables: V) => Promise<unknown>; isPending: boolean };

type ResourceManagerProps<TRow extends { id: string }, TForm extends FieldValues, TCreate, TUpdate> = {
  title: string;
  description: string;
  /** "district" → "Add district", "District created" … */
  singular: string;
  searchPlaceholder?: string;
  /** permission module, e.g. "districts" */
  module?: Module;

  columns: Column<TRow>[];
  useList: (params: ListParams) => QueryLike<TRow>;
  createMutation: MutationLike<TCreate>;
  updateMutation: MutationLike<{ id: string; data: TUpdate }>;
  deleteMutation: MutationLike<string>;

  createSchema: z.ZodType<TForm, TForm>;
  updateSchema?: z.ZodType<TForm, TForm>;
  fields: FieldConfig<TForm>[];
  emptyValues: DefaultValues<TForm>;
  toFormValues: (row: TRow) => DefaultValues<TForm>;
  toCreatePayload: (values: TForm) => TCreate;
  toUpdatePayload: (values: TForm) => TUpdate;

  rowLabel: (row: TRow) => string;
  /** e.g. stop an admin deleting their own account */
  canDeleteRow?: (row: TRow) => boolean;
  toolbarExtra?: ReactNode;
  /** Rendered between the page header and the toolbar (e.g. KPI cards and charts). */
  summary?: ReactNode;

  /** Change this value to jump back to the first page (e.g. when an outside filter changes). */
  resetPageKey?: unknown;
  /** width of the add/edit modal */
  modalSize?: "sm" | "md" | "lg";
  /** When provided, a "View" action appears and the detail slides in beside the table. */
  renderDetail?: (row: TRow, close: () => void) => ReactNode;
  /** When provided, a chevron in the first column toggles a collapsible full-width row under each table row. */
  renderExpanded?: (row: TRow) => ReactNode;
  /** Inline style for a table row (e.g. a tint from a status color). */
  rowStyle?: (row: TRow) => CSSProperties | undefined;

  /** false hides the single "Add …" button (default true). */
  allowCreate?: boolean;
  /** false hides the pencil icon in the actions column (default true). */
  allowEdit?: boolean;
  /** Extra buttons in the page header for users who can create (e.g. Bulk add / Bulk edit). */
  headerActions?: ReactNode;
  /** false hides the Active/Inactive filter (default true). */
  showStatusFilter?: boolean;
};

type ModalState<TRow> = { mode: "create" } | { mode: "edit"; row: TRow } | null;

export function ResourceManager<TRow extends { id: string }, TForm extends FieldValues, TCreate, TUpdate>({
  title, description, singular, searchPlaceholder = "Search…", module,
  columns, useList, createMutation, updateMutation, deleteMutation,
  createSchema, updateSchema, fields, emptyValues, toFormValues, toCreatePayload, toUpdatePayload,
  rowLabel, canDeleteRow, toolbarExtra, summary, resetPageKey,
  modalSize = "md", renderDetail, renderExpanded, rowStyle,
  allowCreate = true, allowEdit = true, headerActions, showStatusFilter = true,
}: ResourceManagerProps<TRow, TForm, TCreate, TUpdate>) {
  const { canCreate, canUpdate, canDelete } = usePermissions(module);

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  // Reset to the first page when an external filter changes (no effect needed).
  const [prevResetKey, setPrevResetKey] = useState(resetPageKey);
  if (prevResetKey !== resetPageKey) {
    setPrevResetKey(resetPageKey);
    setPage(0);
  }
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status | "">("");
  const q = useDebouncedValue(search.trim());

  const [modal, setModal] = useState<ModalState<TRow>>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<TRow | null>(null);

  // `viewing` keeps the row so the panel content survives the closing animation;
  // `detailOpen` drives the animation itself.
  const [viewing, setViewing] = useState<TRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // Rows whose collapsible sub-row is open (only used with `renderExpanded`).
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const [sort, setSort] = useState<Sort>(null);
  const sortKey = columns.find((c) => c.key === sort?.key)?.sortKey;
  // only pages whose columns have a sortKey sort on the server
  const serverSortable = columns.some((c) => c.sortKey);
  // API format: "name" = ascending, "-name" = descending
  const sortParam = sortKey ? `${sort?.dir === "desc" ? "-" : ""}${sortKey}` : undefined;

  // Ask for one extra row to know whether a next page exists.
  const query = useList({
    skip: page * pageSize,
    limit: pageSize + 1,
    q: q || undefined,
    status: status || undefined,
    sort: sortParam,
  });
  const rows = query.data?.slice(0, pageSize);
  const hasNext = (query.data?.length ?? 0) > pageSize;

  const closeModal = useCallback(() => {
    setModal(null);
    setServerError(null);
  }, []);

  const openDetail = useCallback((row: TRow) => {
    setViewing(row);
    setDetailOpen(true);
  }, []);
  const closeDetail = useCallback(() => setDetailOpen(false), []);

  async function handleSubmit(values: TForm) {
    setServerError(null);
    try {
      if (modal?.mode === "edit") {
        await updateMutation.mutateAsync({ id: modal.row.id, data: toUpdatePayload(values) });
        toast.success(`${capitalize(singular)} updated`);
      } else {
        await createMutation.mutateAsync(toCreatePayload(values));
        toast.success(`${capitalize(singular)} created`);
      }
      closeModal();
    } catch (error) {
      setServerError(errorMessage(error));
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    try {
      await deleteMutation.mutateAsync(toDelete.id);
      toast.success(`${capitalize(singular)} deleted`);
      if (viewing?.id === toDelete.id) setDetailOpen(false);
      // deleted the only row on this page → step back one page
      if (page > 0 && rows?.length === 1) setPage(page - 1);
      setToDelete(null);
    } catch (error) {
      toast.error(errorMessage(error));
      setToDelete(null);
    }
  }

  const mode = modal?.mode ?? "create";
  const visibleFields = fields.filter((f) => !f.modes || f.modes.includes(mode));
  const schema = mode === "edit" ? (updateSchema ?? createSchema) : createSchema;

  // The expand chevron lives in its own first column, so it no longer counts as an action.
  const showActions = canUpdate || canDelete || !!renderDetail;
  const viewOnly = !canCreate && !canUpdate && !canDelete;
  const isViewing = (row: TRow) => detailOpen && viewing?.id === row.id;

  return (
    <div className="w-full space-y-5 px-5 py-8 sm:px-8 lg:px-10">
      {/* Page header: title + description on the left, primary actions on the right */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[#2c317b] dark:text-white">{title}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-white/70">{description}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {canCreate && (
            <>
              {headerActions}
              {allowCreate && (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setModal({ mode: "create" })}>
                  Add {singular}
                </Button>
              )}
            </>
          )}
          {viewOnly && <Badge tone="blue">View only</Badge>}
        </div>
      </div>

      {/* Optional summary (KPI cards, charts) above the toolbar */}
      {summary}

      {/* Toolbar: search grows, filter has a fixed width, same height for both */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-sm sm:flex-1">
          <Search
            size={16}
            aria-hidden
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-white/40"
          />
          <input
            aria-label={`Search ${title.toLowerCase()}`}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            placeholder={searchPlaceholder}
            className={cn(inputBase, "h-10 pl-10")}
          />
        </div>
        {showStatusFilter && (
          <div className="w-full sm:w-44">
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => { setStatus(e.target.value as Status | ""); setPage(0); }}
              className={cn(inputBase, "h-10")}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        )}
        {toolbarExtra && <div>{toolbarExtra}</div>}
      </div>

      {/* Table on the left; the detail panel slides in on the right and pushes the table narrower.
          On small screens it expands below the table instead. */}
      <div className="flex flex-col lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <DataTable
            columns={columns}
            rows={rows}
            rowStyle={rowStyle}
            getRowId={(r) => r.id}
            isLoading={query.isLoading}
            isError={query.isError}
            errorMessage={query.error?.message}
            onRetry={() => void query.refetch()}
            emptyTitle={q || status ? "No matches" : `No ${title.toLowerCase()} yet`}
            emptyHint={
              q || status
                ? "Try a different search or filter."
                : canCreate
                  ? allowCreate ? `Use “Add ${singular}” to create the first one.` : "Use Bulk add to create the first ones."
                  : undefined
            }
            page={page}
            pageSize={pageSize}
            hasNext={hasNext}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(0); }}
            sort={sort}
            onSortChange={serverSortable ? (next) => { setSort(next); setPage(0); } : undefined}
            renderExpandToggle={
              renderExpanded
                ? (row) => (
                    <button
                      type="button"
                      aria-label={`${expandedIds.has(row.id) ? "Hide" : "Show"} breakdown for ${rowLabel(row)}`}
                      aria-expanded={expandedIds.has(row.id)}
                      onClick={() => toggleExpanded(row.id)}
                      className={cn("p-2 text-slate-600 transition hover:bg-slate-100 dark:text-white/75 dark:hover:bg-white/10", focusRing)}
                    >
                      <ChevronRight
                        size={16}
                        className={cn("transition-transform motion-reduce:transition-none", expandedIds.has(row.id) && "rotate-90")}
                      />
                    </button>
                  )
                : undefined
            }
            renderExpanded={
              renderExpanded
                ? (row) => (expandedIds.has(row.id) ? renderExpanded(row) : null)
                : undefined
            }
            renderActions={
              showActions
                ? (row) => (
                    <div className="flex justify-end gap-1">
                      {renderDetail && (
                        <button
                          type="button"
                          aria-label={`View ${rowLabel(row)}`}
                          aria-pressed={isViewing(row)}
                          onClick={() => openDetail(row)}
                          className={cn(
                            "p-2 text-slate-600 transition hover:bg-slate-100 dark:text-white/75 dark:hover:bg-white/10",
                            isViewing(row) && "bg-slate-100 dark:bg-white/10",
                            focusRing,
                          )}
                        >
                          <Eye size={16} />
                        </button>
                      )}
                      {canUpdate && allowEdit && (
                        <button
                          type="button"
                          aria-label={`Edit ${rowLabel(row)}`}
                          onClick={() => setModal({ mode: "edit", row })}
                          className={cn("p-2 text-slate-600 transition hover:bg-slate-100 dark:text-white/75 dark:hover:bg-white/10", focusRing)}
                        >
                          <Pencil size={16} />
                        </button>
                      )}
                      {canDelete && (canDeleteRow?.(row) ?? true) && (
                        <button
                          type="button"
                          aria-label={`Delete ${rowLabel(row)}`}
                          onClick={() => setToDelete(row)}
                          className={cn("p-2 text-red-600 transition hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10", focusRing)}
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  )
                : undefined
            }
          />
        </div>

        {renderDetail && (
          <div
            aria-hidden={!detailOpen}
            // Once the close transition finishes, drop the row so the panel unmounts.
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget && !detailOpen) setViewing(null);
            }}
            className={cn(
              "shrink-0 overflow-clip transition-[width,max-height,margin,opacity,visibility] duration-300 ease-in-out motion-reduce:transition-none lg:self-stretch",
              detailOpen
                ? "visible mt-5 max-h-[250vh] opacity-100 lg:ml-5 lg:mt-0 lg:max-h-none lg:w-[32rem]"
                : "invisible mt-0 max-h-0 opacity-0 lg:ml-0 lg:max-h-none lg:w-0",
            )}
          >
            {/* Force whatever the detail renders to fill the full width and height of the panel. */}
            {viewing && (
              <div className="h-full w-full [&>*]:h-full [&>*]:w-full [&>*]:max-w-none">
                {renderDetail(viewing, closeDetail)}
              </div>
            )}
          </div>
        )}
      </div>

      <Modal
        open={modal !== null}
        onClose={closeModal}
        title={mode === "edit" ? `Edit ${singular}` : `Add ${singular}`}
        description={mode === "edit" ? "Update the details and save your changes." : `Fill in the details to create a new ${singular}.`}
        size={modalSize}
      >
        {modal && (
          <EntityForm<TForm>
            key={modal.mode === "edit" ? modal.row.id : "create"}
            schema={schema}
            fields={visibleFields}
            defaultValues={modal.mode === "edit" ? toFormValues(modal.row) : emptyValues}
            onSubmit={handleSubmit}
            onCancel={closeModal}
            submitLabel={modal.mode === "edit" ? "Save changes" : `Create ${singular}`}
            serverError={serverError}
          />
        )}
      </Modal>

      <ConfirmDialog
        open={toDelete !== null}
        title={`Delete ${singular}?`}
        message={toDelete ? `“${rowLabel(toDelete)}” will be removed. This can’t be undone from the dashboard.` : ""}
        loading={deleteMutation.isPending}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}