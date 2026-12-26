"use client";

import { useMe } from "../../../../dfs/hooks/useAuth";
import BrandingTab from "../../../features/branding/components/BrandingTable";


export default function BrandingPage() {
  const { data: me, isPending, error } = useMe();

  return (
      <div className="px-5 py-8 sm:px-8 lg:px-10">
        <h1 className="text-2xl font-bold">Branding</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-white/70">
          Your organization’s logo, name, welcome message and colors.
        </p>

        <div className="mt-6">
          {isPending ? (
            <p role="status" className="text-sm">Loading…</p>
          ) : error ? (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error.message}</p>
          ) : !me?.tenant ? (
            <p className="text-sm">Your account does not belong to an organization.</p>
          ) : (
            // Mounted only once the organization has loaded, so the form starts with its values.
            // The cards are white in both themes, so their text stays dark.
            <div className="text-slate-900">
              <BrandingTab key={me.tenant.id} />
            </div>
          )}
        </div>
      </div>
  );
}