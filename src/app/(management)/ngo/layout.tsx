import type { CSSProperties, ReactNode } from "react";

export const instant = false;

/* Tenant colors come from the dashboard shell, dark values from tenant-theme.css.
   The second value in each var() is the light or Post Finance fallback. */
const theme = {
  "--brand": "var(--brand-primary, #2c317b)",
  "--brand2": "var(--brand-accent, #f3ad1c)",
  "--side": "var(--brand-primary, #2c317b)",
  "--accent": "var(--brand-accent, #f3ad1c)",
  "--on-accent": "var(--brand-on-accent, #2c317b)",
  "--page": "var(--app-page, #f8fafc)",
  "--ink": "var(--app-ink, #14211f)",
  "--paper": "var(--app-paper, #ffffff)",
} as CSSProperties;

export default function NgoLayout({ children }: { children: ReactNode }) {
  return (
    <div style={theme} className="min-h-full min-w-0 bg-[var(--page)] p-6 text-[var(--ink)] md:p-10">
      {children}
    </div>
  );
}