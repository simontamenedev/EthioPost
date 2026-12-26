"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useBranchTree } from "../hooks";
import type { BranchNode, BranchScope } from "../../../../lib/api/types";

export type Access = { branch_scope: BranchScope; region_ids: string[]; branch_ids: string[] };

/** Nothing ticked = all branches. Whole regions = region scope. Single branches = selected scope. */
export function BranchTree({
  tenantId, value, onChange, disabled,
}: { tenantId: string; value: Access; onChange: (next: Access) => void; disabled?: boolean }) {
  const tree = useBranchTree(tenantId);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const regions = new Set(value.branch_scope === "region" ? value.region_ids : []);
  const branches = new Set(value.branch_scope === "selected" ? value.branch_ids : []);

  function emit() {
    if (branches.size === 0) {
      onChange({ branch_scope: regions.size ? "region" : "all", region_ids: [...regions], branch_ids: [] });
      return;
    }
    // Mixed choice: save the exact branches, including those of ticked regions.
    for (const node of tree.data ?? [])
      if (node.id && regions.has(node.id)) node.branches.forEach((b) => branches.add(b.id));
    onChange({ branch_scope: "selected", region_ids: [], branch_ids: [...branches] });
  }

  const isWhole = (node: BranchNode) =>
    (!!node.id && regions.has(node.id)) || (node.branches.length > 0 && node.branches.every((b) => branches.has(b.id)));

  function toggleRegion(node: BranchNode) {
    const checked = isWhole(node);
    node.branches.forEach((b) => branches.delete(b.id));
    if (node.id) {
      if (checked) regions.delete(node.id);
      else regions.add(node.id);
    } else if (!checked) node.branches.forEach((b) => branches.add(b.id));
    emit();
  }

  function toggleBranch(node: BranchNode, id: string) {
    if (node.id && regions.has(node.id)) {
      // unticking one branch of a whole region keeps the others
      regions.delete(node.id);
      node.branches.filter((b) => b.id !== id).forEach((b) => branches.add(b.id));
    } else if (branches.has(id)) branches.delete(id);
    else branches.add(id);
    emit();
  }

  if (tree.isLoading) return <p className="text-xs">Loading branches…</p>;
  if (tree.isError) return <p role="alert" className="text-xs text-red-600">Couldn’t load branches.</p>;

  return (
    <div>
      <p className="mb-1 text-xs text-slate-500 dark:text-white/60">
        {value.branch_scope === "all"
          ? "All branches. Tick regions or branches to limit access."
          : value.branch_scope === "region"
            ? `${value.region_ids.length} region(s), including branches added later.`
            : `${value.branch_ids.length} selected branch(es).`}
      </p>
      <ul className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 p-1 text-xs dark:border-white/15">
        {(tree.data ?? []).map((node) => {
          const key = node.id ?? "none";
          const expanded = open.has(key);
          const whole = isWhole(node);
          const count = node.branches.filter((b) => whole || branches.has(b.id)).length;
          return (
            <li key={key}>
              <div className="flex items-center gap-1.5 py-1">
                <button
                  type="button"
                  aria-label={`${expanded ? "Hide" : "Show"} branches in ${node.name}`}
                  aria-expanded={expanded}
                  onClick={() => {
                    const next = new Set(open);
                    if (expanded) next.delete(key);
                    else next.add(key);
                    setOpen(next);
                  }}
                >
                  <ChevronRight size={14} className={expanded ? "rotate-90" : ""} />
                </button>
                <label className="flex flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={whole}
                    ref={(el) => { if (el) el.indeterminate = !whole && count > 0; }}
                    disabled={disabled}
                    onChange={() => toggleRegion(node)}
                  />
                  {node.name}
                </label>
                <span className="text-slate-400">{count ? `${count}/` : ""}{node.branches.length}</span>
              </div>
              {expanded && (
                <ul className="ml-8">
                  {node.branches.length === 0 && <li className="py-1 text-slate-400">No branches</li>}
                  {node.branches.map((b) => (
                    <li key={b.id}>
                      <label className="flex items-center gap-2 py-1">
                        <input
                          type="checkbox"
                          checked={whole || branches.has(b.id)}
                          disabled={disabled}
                          onChange={() => toggleBranch(node, b.id)}
                        />
                        {b.name}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}