"use client";

import { motion } from "framer-motion";

export type TabItem<T extends string> = { id: T; label: string };

export function DashboardTabs<T extends string>({
  tabs, value, onChange,
}: { tabs: TabItem<T>[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="tablist" className="mb-6 inline-flex rounded-2xl border border-slate-200 bg-white p-1 dark:border-white/15 dark:bg-[#161a5c]">
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={`relative rounded-xl px-5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#2c317b] ${
              active ? "text-white" : "text-slate-600 hover:text-[#2c317b] dark:text-white/70 dark:hover:text-white"
            }`}
          >
            {active && (
              <motion.span
                layoutId="dash-tab"
                className="absolute inset-0 rounded-xl bg-[#2c317b] dark:bg-[#f3ad1c]"
                transition={{ type: "spring", stiffness: 400, damping: 32 }}
              />
            )}
            <span className={`relative ${active ? "dark:text-[#161a5c]" : ""}`}>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}