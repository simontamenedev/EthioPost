import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AuthGuard } from "../../components/auth/auth-guard";
import DashboardShell from "../../components/dashboard-shell";

// Keeps every page under this layout out of search results.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// AuthGuard may delay the page until the user is checked, so skip instant validation.
export const instant = false;

export default function ManagementLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <DashboardShell>{children}</DashboardShell>
    </AuthGuard>
  );
}