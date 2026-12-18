import type { CrmOrgType, CrmStage, CrmTier } from "../../../lib/api/types";

const titleCase = (v: string) => v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const opts = <T extends string>(values: T[]) => values.map((value) => ({ value, label: titleCase(value) }));


export const TIER_OPTIONS = opts<CrmTier>(["tier_1", "tier_2", "tier_3"]);
export const ORG_TYPE_OPTIONS = opts<CrmOrgType>([
  "humanitarian_ngo", "bank", "insurance", "mfi", "sacco", "other_fi", "government", "membership",
]);
export const SCORE_OPTIONS = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));
export const stageLabel = titleCase;

export const STAGES: CrmStage[] = [
  "prospect", "invitation_submitted", "proposal_submitted", "discussion_pending",
  "proposal_presented",
  "under_review", "negotiation", "agreement_pending",
  "agreement_signed", "pilot_designed", "pilot_conducted", "operating", "rejected", "postponed",
];

export const STAGE_OPTIONS = opts(STAGES);
