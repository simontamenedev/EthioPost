"use client";

import Link from "next/link";
import { LayoutGroup, motion, type Variants } from "framer-motion";
import { LogOut } from "lucide-react";
import { visibleSections, type NavKey, type NavUser } from "./dashboard-nav";
import { BrandMark } from "./brand-mark";
import { useAuthStore } from "../lib/auth/auth-store";
import { useLogout } from "../lib/auth/use-auth";
import type { TenantBrand } from "../lib/branding";

const list: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.045, delayChildren: 0.1 } } };
const row: Variants = { hidden: { opacity: 0, x: -10 }, show: { opacity: 1, x: 0, transition: { duration: 0.3, ease: "easeOut" } } };

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-accent-on-primary)]";

type Props = {
  active?: NavKey;
  /** unique per instance (desktop / drawer) so the active pill animates independently */
  groupId: string;
  onNavigate?: () => void;
};

/* Tenant primary surface, tenant logo, accent = active state. */
export function SidebarContent({ active, groupId, onNavigate }: Props) {
  const user = useAuthStore((s) => s.user);
  const tenant = (user as { tenant?: TenantBrand | null } | null)?.tenant;
  const logout = useLogout();
  const sections = visibleSections(user as NavUser | null);
  const displayName = user?.name ?? "Account";
  const initials = displayName.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    // min-h-screen: fills the viewport at minimum, but grows when the nav gets longer (no inner scroll).
    <div className="flex min-h-screen flex-col bg-[var(--brand-primary)] text-white dark:bg-[var(--brand-primary-dark)]">
      <Link href="/" onClick={onNavigate} aria-label={`${tenant?.name ?? "Post Finance"} home`} className={`flex h-[76px] shrink-0 items-center border-b border-white/10 px-6 ${focus}`}>
        <BrandMark tenant={tenant} surface="sidebar" />
      </Link>

      <LayoutGroup id={groupId}>
        <motion.nav aria-label="Main navigation" variants={list} initial="hidden" animate="show" className="flex-1 space-y-6 px-4 py-6">
          {sections.map((section) => (
            <div key={section.title} className="mt-4">
              <motion.p variants={row} className="px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-white/65">
                {section.title}
              </motion.p>
              <ul className="mt-2 space-y-1">
                {section.items.map(({ label, href, key, icon: Icon }) => {
                  const isActive = active === key;
                  return (
                    <motion.li key={key} variants={row}>
                      <Link
                        href={href}
                        onClick={onNavigate}
                        aria-current={isActive ? "page" : undefined}
                        className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${focus} ${
                          isActive ? "text-white" : "text-white/75 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        {isActive && (
                          <motion.span layoutId="nav-active" transition={{ type: "spring", stiffness: 420, damping: 34 }} className="absolute inset-0 rounded-xl bg-white/10">
                            <span className="absolute bottom-2 left-0 top-2 w-1 rounded-full bg-[var(--brand-accent-on-primary)]" />
                          </motion.span>
                        )}
                        <Icon size={18} strokeWidth={isActive ? 2.2 : 1.8} className={`relative transition-transform duration-200 group-hover:translate-x-0.5 ${isActive ? "text-[var(--brand-accent-on-primary)]" : ""}`} />
                        <span className="relative">{label}</span>
                      </Link>
                    </motion.li>
                  );
                })}
              </ul>
            </div>
          ))}
        </motion.nav>
      </LayoutGroup>

      <div className="shrink-0 p-4">
        <button
          type="button"
          onClick={() => { onNavigate?.(); logout(); }}
          aria-label="Log out"
          className={`group mt-4 flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-white/10 ${focus}`}
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-[var(--brand-accent)] text-xs font-bold text-[var(--brand-on-accent)]">
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold">{displayName}</span>
            <span className="block truncate text-[11px] capitalize text-white/70">{user?.role?.replace(/_/g, " ") ?? ""}</span>
          </span>
          <LogOut size={16} className="text-white/70 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-white" />
        </button>
      </div>
    </div>
  );
}