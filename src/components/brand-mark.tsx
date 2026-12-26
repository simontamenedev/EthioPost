"use client";

import { useState } from "react";
import { Logo } from "../app/features/login/components/brand-logo";
import type { TenantBrand } from "../lib/branding";

type Props = { tenant?: TenantBrand | null; surface: "sidebar" | "header" };

/** Tenant logo, or the Post Finance logo when there is none (or it fails to load). */
export function BrandMark({ tenant, surface }: Props) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = tenant?.logo_url;

  if (src && src !== failed) {
    return (
      // plain img: no next/image remotePatterns setup needed for the API host
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={tenant?.name ?? "Organization logo"}
        onError={() => setFailed(src)}
        className={`w-auto rounded-lg bg-white dark:bg-white object-contain p-1 ${surface === "sidebar" ? "h-12 max-w-[200px]" : "h-9 max-w-[140px]"}`}
      />
    );
  }

  if (surface === "sidebar") return <Logo variant="white" priority className="h-11" />;
  return (
    <>
      <span className="block dark:hidden"><Logo variant="primary" className="h-8" /></span>
      <span className="hidden dark:block"><Logo variant="white" className="h-8" /></span>
    </>
  );
}