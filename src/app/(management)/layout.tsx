import type { ReactNode } from "react";
import { AuthGuard } from "../../components/auth/auth-guard";
import DashboardShell from "../../components/dashboard-shell";

// AuthGuard may delay the page until the user is checked, so skip instant validation.
export const instant = false;

export default function ManagementLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <DashboardShell>{children}</DashboardShell>
    </AuthGuard>
  );
}