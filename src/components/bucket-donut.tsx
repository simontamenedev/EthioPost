"use client";

import type { LucideIcon } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { cardSurface } from "./dashboard-motion";

export type Slice = { name: string; count: number; value: number };

const PALETTE = ["#2c317b", "#f3ad1c", "#5b61b8", "#f7c85f", "#8f93d6", "#b5800f", "#9aa0b4", "#c9ccea"];
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function BucketDonut({
  title, subtitle, icon: Icon, slices,
}: { title: string; subtitle: string; icon: LucideIcon; slices: Slice[] }) {
  const total = slices.reduce((s, x) => s + x.count, 0);

  return (
    <section className={`${cardSurface} h-full p-5 sm:p-6`}>
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-[#2c317b]/10 text-[#2c317b] dark:bg-[#f3ad1c]/15 dark:text-[#f3ad1c]">
          <Icon size={19} />
        </span>
        <div>
          <h2 className="font-semibold text-[#2c317b] dark:text-white">{title}</h2>
          <p className="text-xs text-slate-600 dark:text-white/65">{subtitle}</p>
        </div>
      </div>

      {total === 0 ? (
        <p className="mt-6 text-center text-sm text-slate-500 dark:text-white/60">No data yet.</p>
      ) : (
        <>
          <div className="relative mt-4 h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={slices} dataKey="count" nameKey="name" innerRadius="62%" outerRadius="92%"
                     paddingAngle={2} stroke="none" animationDuration={700}>
                  {slices.map((s, i) => <Cell key={s.name} fill={PALETTE[i % PALETTE.length]} />)}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const s = payload[0].payload as Slice;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-white/15 dark:bg-[#161a5c]">
                        <p className="font-semibold text-slate-800 dark:text-white">{s.name}</p>
                        <p className="mt-0.5 text-slate-600 dark:text-white/65">
                          {s.count} · {compact.format(s.value)} ETB
                        </p>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold tabular-nums text-[#2c317b] dark:text-white">{total}</span>
              <span className="text-[11px] text-slate-500 dark:text-white/60">organizations</span>
            </div>
          </div>

          <ul className="mt-3 space-y-1.5">
            {slices.map((s, i) => (
              <li key={s.name} className="flex items-center justify-between gap-3 text-xs">
                <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-white/80">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                  <span className="truncate">{s.name}</span>
                </span>
                <span className="tabular-nums text-slate-600 dark:text-white/65">
                  {s.count} · {Math.round((s.count / total) * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}