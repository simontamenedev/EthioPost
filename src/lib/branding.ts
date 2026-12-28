import type { CSSProperties } from "react";

export type TenantBrand = {
  name?: string | null;
  logo_url?: string | null;
  primary_color?: string | null;
  secondary_color?: string | null;
};

const PRIMARY = "#2c317b";
const ACCENT = "#f3ad1c";
const HEX = /^#[0-9a-f]{6}$/i;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const darken = (hex: string, amount: number) =>
  "#" + rgb(hex).map((v) => Math.round(v * (1 - amount)).toString(16).padStart(2, "0")).join("");

/** CSS variables for the tenant theme. Falls back to Post Finance colors. */
export function brandVars(tenant?: TenantBrand | null): CSSProperties {
  let primary = tenant?.primary_color && HEX.test(tenant.primary_color) ? tenant.primary_color : PRIMARY;
  const accent = tenant?.secondary_color && HEX.test(tenant.secondary_color) ? tenant.secondary_color : ACCENT;

  // the sidebar uses white text, so darken light primaries until it stays readable
  while (contrast(primary, "#ffffff") < 7) primary = darken(primary, 0.1);

  // names your existing pages and ui components already use
  const aliases = tenant
    ? { "--brand": primary, "--brand2": accent, "--accent": accent, "--on-accent": "var(--brand-on-accent)" }
    : {};

  return {
    ...aliases,
    "--brand-primary": primary,
    "--brand-primary-dark": darken(primary, 0.35),
    "--brand-accent": accent,
    "--brand-on-accent": contrast(accent, "#ffffff") >= contrast(accent, "#111111") ? "#ffffff" : "#111111",
    // accent used on the dark page background
    "--brand-accent-on-dark": contrast(accent, "#0d1040") >= 4.5 ? accent : "#ffffff",
    // accent marks drawn on the sidebar need to be visible against it
    "--brand-accent-on-primary": contrast(accent, primary) >= 3 ? accent : "#ffffff",
  } as unknown as CSSProperties;
}