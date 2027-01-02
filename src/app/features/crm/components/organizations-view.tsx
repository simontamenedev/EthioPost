"use client";

import { OrganizationsAuditLog } from "./organizations-audit-log";
import { OrganizationsSheet } from "./organizations-sheet";

export function OrganizationsView() {
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold text-[#2c317b] dark:text-white">Partnerships</h1>
        <p className="text-sm text-slate-600 dark:text-white/70">
          Organizations in the partnership pipeline, from first contact to operating.
        </p>
      </div>
      <OrganizationsSheet />
      <OrganizationsAuditLog />
    </div>
  );
}