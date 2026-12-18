"use client";

import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../../components/ui/button";
import { ConfirmDialog } from "../../../../components/ui/confirm-dialog";
import { errorMessage } from "../../../../lib/api/client";
import { useCrmOwners, useCrmUseCases, useLookupCrud } from "../hooks";

type Item = { id: string; label: string };
const input = "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-white/20 dark:bg-transparent";

function LookupManager({
  title, description, singular, path, field, items, isLoading, loadError,
}: {
  title: string; description: string; singular: string;
  path: "owners" | "use-cases"; field: "full_name" | "name";
  items: Item[] | undefined; isLoading: boolean; loadError: unknown;
}) {
  const { create, rename, remove } = useLookupCrud(path, field);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const [toDelete, setToDelete] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string, after?: () => void) {
    setError(null);
    try { await fn(); toast.success(ok); after?.(); } catch (e) { setError(errorMessage(e)); }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/15 dark:bg-[#161a5c]">
      <div>
        <h2 className="text-lg font-bold text-[#2c317b] dark:text-white">{title}</h2>
        <p className="text-xs text-slate-600 dark:text-white/70">{description}</p>
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          void run(() => create.mutateAsync(draft.trim()), `${singular} added`, () => setDraft(""));
        }}
      >
        <input className={input} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`New ${singular.toLowerCase()}…`} />
        <Button type="submit" variant="primary" icon={<Plus size={14} />} loading={create.isPending}>Add</Button>
      </form>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

      {isLoading ? <p className="text-sm text-slate-500">Loading…</p>
        : loadError ? <p className="text-sm text-red-600">{errorMessage(loadError)}</p>
        : !items?.length ? <p className="text-sm text-slate-500">Nothing here yet.</p>
        : (
          <ul className="divide-y divide-slate-100 dark:divide-white/10">
            {items.map((it) => (
              <li key={it.id} className="flex items-center gap-2 py-2 text-sm">
                {editing?.id === it.id ? (
                  <>
                    <input autoFocus className={input} value={editing.value} onChange={(e) => setEditing({ id: it.id, value: e.target.value })} />
                    <button type="button" aria-label="Save" className="p-1.5 text-green-600" onClick={() =>
                      void run(() => rename.mutateAsync({ id: it.id, value: editing.value.trim() }), `${singular} updated`, () => setEditing(null))}>
                      <Check size={16} />
                    </button>
                    <button type="button" aria-label="Cancel" className="p-1.5 text-slate-500" onClick={() => setEditing(null)}><X size={16} /></button>
                  </>
                ) : (
                  <>
                    <span className="min-w-0 flex-1">{it.label}</span>
                    <button type="button" aria-label={`Rename ${it.label}`} className="p-1.5 text-slate-600 dark:text-white/75" onClick={() => setEditing({ id: it.id, value: it.label })}><Pencil size={15} /></button>
                    <button type="button" aria-label={`Delete ${it.label}`} className="p-1.5 text-red-600" onClick={() => setToDelete(it)}><Trash2 size={15} /></button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

      <ConfirmDialog
        open={toDelete !== null}
        title={`Delete ${singular.toLowerCase()}?`}
        message={toDelete ? `“${toDelete.label}” will be removed. It cannot be deleted while organizations still use it.` : ""}
        loading={remove.isPending}
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const t = toDelete!;
          setToDelete(null);
          void run(() => remove.mutateAsync(t.id), `${singular} deleted`);
        }}
      />
    </section>
  );
}

export function UseCasesSettings() {
  const q = useCrmUseCases();
  return (
    <LookupManager
      title="Use cases" description="Potential last-mile use cases. These are the choices in the organization and bulk grids."
      singular="Use case" path="use-cases" field="name" isLoading={q.isLoading} loadError={q.error}
      items={q.data?.map((u) => ({ id: u.id, label: u.name }))}
    />
  );
}

export function OwnersSettings() {
  const q = useCrmOwners();
  return (
    <LookupManager
      title="Account owners" description="Ethiopost account owners and assignment holders. They need not be system users."
      singular="Owner" path="owners" field="full_name" isLoading={q.isLoading} loadError={q.error}
      items={q.data?.map((o) => ({ id: o.id, label: o.full_name }))}
    />
  );
}