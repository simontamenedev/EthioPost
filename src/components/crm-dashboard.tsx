"use client";

import { motion } from "framer-motion";
import {
  AlertTriangle, ArrowRight, Building2, CalendarClock, CheckCircle2, Handshake, Layers,
  ListChecks, PieChart as PieIcon, Rocket, Star, TrendingUp, WalletCards,
} from "lucide-react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { stagger, rise, cardSurface } from "./dashboard-motion";
import { StatCard } from "./stat-card";
import { BucketDonut, type Slice } from "./bucket-donut";       // adjust path
import { stageLabel } from "../app/features/crm/options";
import { useCrmOverview } from "../app/features/crm/hooks";

const NAVY = "#2c317b";
const GOLD = "#f3ad1c";
const GREY = "#9aa0b4";
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const num = (v: unknown) => Number(v ?? 0); // Decimals arrive from FastAPI as strings

type Bucket = { key: string | null; count: number; value_etb: string | number };

const toSlices = (rows: Bucket[] | undefined): Slice[] =>
  (rows ?? [])
    .filter((b) => b.count > 0)
    .map((b) => ({ name: b.key ? stageLabel(b.key) : "Unassigned", count: b.count, value: num(b.value_etb) }));

function Panel({ title, icon: Icon, children, action }: {
  title: string; icon: typeof Star; children: React.ReactNode; action?: React.ReactNode;
}) {
  return (
    <section className={`${cardSurface} h-full p-5 sm:p-6`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-[#2c317b]/10 text-[#2c317b] dark:bg-[#f3ad1c]/15 dark:text-[#f3ad1c]">
            <Icon size={19} />
          </span>
          <h2 className="font-semibold text-[#2c317b] dark:text-white">{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function CrmDashboard() {
  const { data: d, isLoading, isError, error } = useCrmOverview();

  if (isError)
    return (
      <p className="rounded-2xl border border-dashed border-[#2c317b]/30 bg-white px-6 py-6 text-center text-sm text-slate-600 dark:border-white/20 dark:bg-[#161a5c] dark:text-white/75">
        Could not load CRM data: {(error as Error)?.message}
      </p>
    );

  if (isLoading || !d)
    return (
      <div aria-hidden className="grid animate-pulse gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-[140px] rounded-2xl bg-slate-200/70 dark:bg-white/10" />
        ))}
      </div>
    );

  const stages = (d.by_stage as Bucket[])
    .filter((b) => b.count > 0)
    .map((b) => ({
      name: stageLabel(b.key ?? ""),
      count: b.count,
      closed: b.key === "postponed" || b.key === "rejected",
    }));

  const a = d.actions;
  const actionTiles = [
    { label: "Open", value: a.open, icon: ListChecks, tone: "text-[#2c317b] dark:text-white" },
    { label: "Overdue", value: a.overdue, icon: AlertTriangle, tone: a.overdue > 0 ? "text-red-600 dark:text-red-400" : "text-slate-500" },
    { label: "Due in 7 days", value: a.due_next_7_days, icon: CalendarClock, tone: "text-[#b5800f] dark:text-[#f3ad1c]" },
    { label: "Done (30 days)", value: a.completed_last_30_days, icon: CheckCircle2, tone: "text-emerald-600 dark:text-emerald-400" },
  ];

  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="w-full space-y-5">
      {/* KPIs */}
      <section aria-label="CRM overview" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard hero label="Pipeline value" value={num(d.totals.pipeline_value_etb)} decimals={0} unit="ETB"
          note="Active organizations" icon={WalletCards} />
        <StatCard label="Weighted pipeline" value={num(d.totals.weighted_pipeline_etb)} decimals={0} unit="ETB"
          note="Value × success probability" icon={TrendingUp} />
        <StatCard label="Organizations" value={d.totals.organizations} icon={Building2} />
        <StatCard label="Agreements signed" value={d.totals.agreements_signed} icon={Handshake} />
        <StatCard label="Operating" value={d.totals.operating} icon={Rocket} />
      </section>

      {/* Stage funnel + donuts */}
      <div className="grid w-full gap-5 xl:grid-cols-3">
        <motion.div variants={rise} className="min-w-0 xl:col-span-3">
          <Panel title="Pipeline by stage" icon={Layers}>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stages} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }}>
                  <CartesianGrid horizontal={false} strokeDasharray="3 3" className="stroke-slate-200 dark:stroke-white/10" />
                  <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false}
                         tick={{ fontSize: 11 }} className="fill-slate-600 dark:fill-white/65" />
                  <YAxis type="category" dataKey="name" width={140} tickLine={false} axisLine={false}
                         tick={{ fontSize: 11 }} className="fill-slate-600 dark:fill-white/65" />
                  <Tooltip cursor={{ fill: "rgba(44,49,123,0.06)" }}
                    formatter={(v: number) => [`${v} organization${v === 1 ? "" : "s"}`, ""]} separator="" />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={22} animationDuration={700}>
                    {stages.map((s) => <Cell key={s.name} fill={s.closed ? GREY : NAVY} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </motion.div>

        <motion.div variants={rise} className="min-w-0">
          <BucketDonut title="By priority tier" subtitle="Share of organizations" icon={Star} slices={toSlices(d.by_tier)} />
        </motion.div>
        <motion.div variants={rise} className="min-w-0 xl:col-span-2">
          <BucketDonut title="By organization type" subtitle="Share of organizations" icon={PieIcon} slices={toSlices(d.by_type)} />
        </motion.div>
      </div>

      {/* Actions */}
      <motion.div variants={rise} className="w-full min-w-0">
        <Panel title="Action tracker" icon={ListChecks}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {actionTiles.map(({ label, value, icon: I, tone }) => (
              <div key={label} className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 dark:border-white/15">
                <I size={20} className={tone} />
                <div>
                  <p className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
                  <p className="text-xs text-slate-600 dark:text-white/65">{label}</p>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </motion.div>

      {/* Top prospects + recent changes */}
      <div className="grid w-full gap-5 xl:grid-cols-2">
        <motion.div variants={rise} className="min-w-0">
          <Panel title="Top prospects" icon={Star}
            action={<Link href="/crm" aria-label="Open CRM" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-[#2c317b] dark:text-white/70 dark:hover:bg-white/10"><ArrowRight size={17} /></Link>}>
            {d.top_organizations.length === 0 ? (
              <p className="text-center text-sm text-slate-500 dark:text-white/60">No scored organizations yet.</p>
            ) : (
              <ol className="space-y-2">
                {d.top_organizations.map((o, i) => (
                  <li key={o.id} className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 dark:border-white/15">
                    <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i === 0 ? "bg-[#f3ad1c] text-[#161a5c]" : "bg-[#2c317b]/10 text-[#2c317b] dark:bg-white/10 dark:text-white"}`}>
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800 dark:text-white">{o.name}</p>
                      <p className="text-xs text-slate-600 dark:text-white/65">
                        {stageLabel(o.stage)}{o.tier ? ` · ${stageLabel(o.tier)}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold tabular-nums text-[#2c317b] dark:text-[#f3ad1c]">
                        {num(o.weighted_score).toFixed(2)}
                      </p>
                      {o.annual_value_etb != null && (
                        <p className="text-xs tabular-nums text-slate-600 dark:text-white/65">{compact.format(num(o.annual_value_etb))} ETB</p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </motion.div>

        <motion.div variants={rise} className="min-w-0">
          <Panel title="Recent stage changes" icon={TrendingUp}>
            {d.recent_stage_changes.length === 0 ? (
              <p className="text-center text-sm text-slate-500 dark:text-white/60">No activity yet.</p>
            ) : (
              <ul className="space-y-2">
                {d.recent_stage_changes.map((c, i) => (
                  <li key={i} className="rounded-xl border border-slate-200 px-4 py-3 dark:border-white/15">
                    <p className="truncate text-sm font-semibold text-slate-800 dark:text-white">{c.organization_name}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-white/65">
                      {c.from_stage ? stageLabel(c.from_stage) : "New"}
                      <ArrowRight size={12} />
                      <span className="font-medium text-[#2c317b] dark:text-[#f3ad1c]">{stageLabel(c.to_stage)}</span>
                      <span className="ml-auto tabular-nums">{new Date(c.changed_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </motion.div>
      </div>
    </motion.div>
  );
}