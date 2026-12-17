import { z } from "zod";

// Number inputs give a number (NaN when empty); text values give a string.
// Either way the form value ends up as a trimmed string, "" meaning empty.
const numericText = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null) return "";
    if (typeof v === "number") return Number.isNaN(v) ? "" : String(v);
    return v.trim();
  });

const optionalInt = (min: number, max: number, msg: string) =>
  numericText.refine(
    (v) => v === "" || (Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max),
    msg,
  );

export const crmOrgSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200, "Max 200 characters"),
  org_type: z.string(),
  stage: z.string().min(1, "Select a stage"),
  tier: z.string(),
  annual_value_etb: numericText.refine((v) => v === "" || (!Number.isNaN(Number(v)) && Number(v) >= 0), "Must be 0 or more"),
  success_probability: optionalInt(0, 100, "0 to 100"),
  reach_score: optionalInt(1, 5, "1 to 5"),
  need_score: optionalInt(1, 5, "1 to 5"),
  network_fit_score: optionalInt(1, 5, "1 to 5"),
  ease_score: optionalInt(1, 5, "1 to 5"),
  revenue_score: optionalInt(1, 5, "1 to 5"),
  status_description: z.string().trim().max(1000, "Max 1000 characters"),
  blocker: z.string().trim().max(1000, "Max 1000 characters"),
  url: z.string().trim().max(500, "Max 500 characters"),
  notes: z.string().trim().max(2000, "Max 2000 characters"),
});

export type CrmOrgFormValues = z.infer<typeof crmOrgSchema>;