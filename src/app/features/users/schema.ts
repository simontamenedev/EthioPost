import { z } from "zod";

export const BRANCH_ROLES: string[] = ["field_officer", "district_supervisor"];

const base = z.object({
  name: z.string().trim().min(1, "Name is required").max(150, "Max 150 characters"),
  username: z.string().trim().min(3, "At least 3 characters").max(50, "Max 50 characters"),
  email: z.email("Enter a valid email address"),
  role: z.enum([
    "platform_admin",
    "tenant_admin",
    "fund_manager",
    "field_officer",
    "district_supervisor",
    "crm_user",
    "auditor",
    "user",
  ]),
  status: z.enum(["active", "inactive"]),
  tenant_id: z.string(),
  branch_scope: z.enum(["all", "region", "selected"]),
  region_ids: z.array(z.string()),
  branch_ids: z.array(z.string()),
});

function checkScope(v: z.infer<typeof base>, ctx: z.RefinementCtx) {
  if (!BRANCH_ROLES.includes(v.role)) return;

  if (v.branch_scope === "region" && v.region_ids.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: ["region_ids"],
      message: "Select at least one region",
    });
  }

  if (
    v.branch_scope === "all" ||
    (v.branch_scope === "selected" && v.branch_ids.length === 0)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["branch_ids"],
      message: "Select at least one branch",
    });
  }
}

const password = z
  .string()
  .min(8, "At least 8 characters")
  .max(64, "Max 64 characters");

export const userCreateSchema = base
  .extend({ password })
  .superRefine(checkScope);

export const userUpdateSchema = base
  .extend({
    // "" keeps the current password
    password: z
      .string()
      .max(64, "Max 64 characters")
      .refine((v) => v === "" || v.length >= 8, "At least 8 characters"),
  })
  .superRefine(checkScope);

export type UserFormValues = z.infer<typeof base> & {
  password: string;
};