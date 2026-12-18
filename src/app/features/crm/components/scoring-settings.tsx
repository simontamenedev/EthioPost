"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../../../../components/ui/button";
import { errorMessage } from "../../../../lib/api/client";
import type { CrmScoringConfig } from "../../../../lib/api/types";
import { useSaveScoringConfig, useScoringConfig } from "../hooks";

const WEIGHTS = [
  { key: "reach_weight", label: "Reach" }, { key: "need_weight", label: "Need" },
  { key: "network_fit_weight", label: "Network fit" }, { key: "ease_weight", label: "Ease" },
  { key: "revenue_weight", label: "Revenue" },
] as const;
const COLORS = [
  { key: "tier_1_color", label: "Tier 1" }, { key: "tier_2_color", label: "Tier 2" },
  { key: "tier_3_color", label: "Tier 3" },
] as const;
const HEX = /^#[0-9A-Fa-f]{6}$/;
const field = "mt-0.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-white/20 dark:bg-transparent";

export function ScoringSettings() {
  const { data, isLoading, error } = useScoringConfig();
  if (isLoading) return <p className="text-sm text-slate-500">Loading…</p>;
  if (error || !data) return <p className="text-sm text-red-600">{errorMessage(error)}</p>;
  return <ScoringForm key={data.id ?? "defaults"} cfg={data} />;
}

function ScoringForm({ cfg }: { cfg: CrmScoringConfig }) {
  const save = useSaveScoringConfig();
  const [f, setF] = useState({
    reach_weight: String(cfg.reach_weight), need_weight: String(cfg.need_weight),
    network_fit_weight: String(cfg.network_fit_weight), ease_weight: String(cfg.ease_weight),
    revenue_weight: String(cfg.revenue_weight), tier_1_min: String(cfg.tier_1_min),
    tier_2_min: String(cfg.tier_2_min), tier_1_color: cfg.tier_1_color,
    tier_2_color: cfg.tier_2_color, tier_3_color: cfg.tier_3_color,
  });
  const [recalc, setRecalc] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const total = WEIGHTS.reduce((s, w) => s + (Number(f[w.key]) || 0), 0);
  const weightsOk = Math.abs(total - 1) < 0.0001;
  const tiersOk = Number(f.tier_1_min) > Number(f.tier_2_min);
  const colorsOk = COLORS.every((c) => HEX.test(f[c.key]));
  const valid = weightsOk && tiersOk && colorsOk;

  async function submit() {
    setError(null);
    try {
      const res = await save.mutateAsync({
        recalculate: recalc,
        config: {
          reach_weight: Number(f.reach_weight), need_weight: Number(f.need_weight),
          network_fit_weight: Number(f.network_fit_weight), ease_weight: Number(f.ease_weight),
          revenue_weight: Number(f.revenue_weight), tier_1_min: Number(f.tier_1_min),
          tier_2_min: Number(f.tier_2_min), tier_1_color: f.tier_1_color,
          tier_2_color: f.tier_2_color, tier_3_color: f.tier_3_color,
        },
      });
      toast.success(recalc ? `Saved. ${res.rescored_organizations} organization(s) re-scored.` : "Scoring settings saved");
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/15 dark:bg-[#161a5c]">
      <div>
        <h2 className="text-lg font-bold text-[#2c317b] dark:text-white">Scoring and tier colors</h2>
        <p className="text-xs text-slate-600 dark:text-white/70">
          Weights decide the weighted score; cut-offs decide the tier; colors tint the tiers rows in the tables.
        </p>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Weights <span className={weightsOk ? "text-green-600" : "text-red-600"}>(total {total.toFixed(2)}, must be 1.00)</span></h3>
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {WEIGHTS.map((w) => (
            <label key={w.key} className="text-xs font-semibold">
              {w.label}
              <input className={field} inputMode="decimal" value={f[w.key]} onChange={(e) => set(w.key, e.target.value)} />
            </label>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {COLORS.map((c, i) => (
          <div key={c.key} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-white/15">
            <p className="text-sm font-semibold">{c.label}</p>
            {i < 2 ? (
              <label className="block text-xs">
                Minimum score
                <input
                  className={field} inputMode="decimal"
                  value={f[i === 0 ? "tier_1_min" : "tier_2_min"]}
                  onChange={(e) => set(i === 0 ? "tier_1_min" : "tier_2_min", e.target.value)}
                />
              </label>
            ) : (
              <p className="text-xs text-slate-600 dark:text-white/70">Below {f.tier_2_min || "…"}</p>
            )}
            <label className="flex items-center gap-2 text-xs">
              <input type="color" value={HEX.test(f[c.key]) ? f[c.key] : "#000000"} onChange={(e) => set(c.key, e.target.value.toUpperCase())} className="h-8 w-10 cursor-pointer rounded border-0 bg-transparent p-0" />
              <input className={field} value={f[c.key]} onChange={(e) => set(c.key, e.target.value)} aria-label={`${c.label} color`} />
            </label>
            <div
              className="rounded-lg px-3 py-2 text-xs font-medium"
              style={HEX.test(f[c.key]) ? { backgroundColor: `${f[c.key]}26`, borderLeft: `4px solid ${f[c.key]}` } : undefined}
            >
              Row preview
            </div>
          </div>
        ))}
      </div>

      {!tiersOk && <p className="text-xs text-red-600">Tier 1 minimum must be higher than Tier 2 minimum.</p>}
      {!colorsOk && <p className="text-xs text-red-600">Colors must look like #22C55E.</p>}

      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" className="mt-0.5 accent-[#2c317b]" checked={recalc} onChange={(e) => setRecalc(e.target.checked)} />
        <span>Re-score every organization that has all five scores. This overwrites their tier, including tiers chosen by hand.</span>
      </label>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      <div className="flex justify-end">
        <Button variant="primary" loading={save.isPending} disabled={!valid} onClick={() => void submit()}>Save settings</Button>
      </div>
    </section>
  );
}