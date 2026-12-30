import { UserFormValues } from "../../app/features/users/schema";

export type Status = "active" | "inactive";
export type UserRole =
  | "platform_admin"
  | "tenant_admin"
  | "fund_manager"
  | "field_officer"
  | "auditor"
  | "user"
  | "district_supervisor"
  | "crm_user";

type Audit = {
  id: string;
  status: Status;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};


export type District = Audit & { name: string; description: string | null,audit:AuditStamp | null,branch_count: string,agent_count:string,parent_id: string | null,parent_name: string | null,children: DistrictChild[] };
export type Branch = Audit & { name: string; description: string | null; district_id: string,audit:AuditStamp | null,agent_count:string,district:{ id: string; name: string } };
export type Agent = Audit & {
  parent_shortcode: string | null;
  agent_shortcode: string;
  agent_name: string;
  company_service_number: string | null;
  remark: string | null;
  audit:AuditStamp | null;
  district:{ id: string; name: string }
  branch:{ id: string; name: string }
  branch_id: string;
  district_id: string;
};

export type TokenResponse = { access_token: string; token_type: string };


// ---- request payloads (what the API accepts) ----
export type DistrictPayload = { name: string; description: string | null; status: Status,parent_id: string | null };
export type DistrictChild = Pick<District, "id" | "name" | "description" | "status" | "parent_id">;
export type BranchPayload = { name: string; description: string | null; district_id: string; status: Status };
export type AgentPayload = {
  parent_shortcode: string | null;
  agent_shortcode: string;
  agent_name: string;
  company_service_number: string | null;
  remark: string | null;
  branch_id: string;
  district_id: string;
  status: Status;
};


export type ListParams = {
  skip?: number;
  limit?: number;
  q?: string;
  status?: Status;
  parents_only?: boolean; parent_id?: string
   date_from?: string;
  date_to?: string;
  sort?: string;
};

export type CountStat = { total: number; active: number; inactive: number };
export type DashboardStats = { agents: CountStat; branches: CountStat; districts: CountStat };

export type UserRef = { id: string; email: string; full_name?: string | null };
export type AuditStamp = { created_by: UserRef | null; updated_by: UserRef | null };

export type AuditLog = {
  id: string;
  action: string; // "create" | "update" | "delete"
  model_name: string;
  record_id: string;
  user_id: string | null;
  user: UserRef | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
};

export type BranchDetail = Branch & { district: District; agent_count: number; audit?: AuditStamp | null };
export type DistrictDetail = District & { branch_count: number; agent_count: number; audit?: AuditStamp | null,parent_name: string | null; children: DistrictChild[] };
export type AgentDetail = Agent & { branch: Branch; district: District; audit?: AuditStamp | null };

export type CommissionRate = {
  id: string;
  service_name: string;
  rate: string | number; // percent; the API serialises Decimal as a string
  service_types: TargetServiceType[]; // { id, code, name }
  remark: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
};
export type CommissionRatePayload = {
  service_name: string;
  rate: number;
  service_type_ids: string[];
  remark: string | null;
  status: Status;
};

// lib/api/types.ts  - append (the legacy CommissionRate types can go once the old page is retired)
export type CommissionType = "flat" | "percent";
export type CommissionBasis = "txn_amount" | "fee_collected" | "revenue";

export type Fsp = {
  id: string; code: string; name: string; description: string | null;
  status: Status; created_at: string; updated_at: string;
};
export type FspPayload = { code: string; name: string; description: string | null; status: Status };

export type ServiceType = {
  id: string; code: string; name: string; csv_label: string | null; description: string | null;
  status: Status; created_at: string; updated_at: string;
  sort_order: number
};
export type ServiceTypePayload = {
  code: string; name: string; csv_label: string | null; description: string | null; status: Status;
  sort_order?: number
};

export type CommissionRule = {
  id: string;
  fsp_id: string;
  service_type_id: string;
  fsp: { id: string; code: string; name: string };
  service_type: { id: string; code: string; name: string };
  qualifier: string | null;
  min_amount: string | number | null;   // Decimals arrive as strings
  max_amount: string | number | null;
  commission_type: CommissionType;
  basis: CommissionBasis | null;
  rate: string | number;                // ETB when flat, percent when percent
  conditions: string | null;
  effective_from: string;               // YYYY-MM-DD
  effective_to: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
};
export type CommissionRulePayload = {
  fsp_id: string;
  service_type_id: string;
  qualifier: string | null;
  min_amount: number | null;
  max_amount: number | null;
  commission_type: CommissionType;
  basis: CommissionBasis | null;
  rate: number;
  conditions: string | null;
  effective_from: string;
  effective_to: string | null;
  status: Status;
};
export type CommissionRuleFilters = { fsp_id?: string; service_type_id?: string };

export type FspDetail = Fsp & { rule_count: number; import_count: number; audit?: AuditStamp | null };
export type ServiceTypeDetail = ServiceType & { rule_count: number; audit?: AuditStamp | null };
export type CommissionRuleDetail = CommissionRule & { audit?: AuditStamp | null };

// lib/api/types.ts - append

// lib/api/types.ts - append

// ---- annual targets ----
export type TargetServiceType = { id: string; code: string; name: string };

export type ServiceTypeTarget = {
  id: string;
  name: string | null;
  start_date:string;
  end_date:string;
  target_value: string | number;        // Decimals arrive as strings
  status: Status;
  created_at: string;
  updated_at: string;
  service_types: TargetServiceType[];
  allocated_value: string | number;
  unallocated_value: string | number;
  allocated_percent: string | number;
  unallocated_percent: string | number;
};

export type DistrictTarget = {
  phased_percent: string | number;
  id: string;
  monthly_targets: { month: number; percent: string | number; target_value: string | number }[];
  district_id: string;
  district: { id: string; name: string };
  target_value: string | number;
  target_percent: string | number;
};


export type ServiceTypeTargetDetail = ServiceTypeTarget & {
  district_targets: DistrictTarget[];
  audit?: AuditStamp | null;
};

export type ServiceTypeTargetPayload = {
  name: string | null;
  start_date:string;
  end_date:string;
  target_value: number;
  service_type_ids: string[];
  status: Status;
};
/** The year cannot change after creation. */
export type ServiceTypeTargetUpdatePayload = Partial<Omit<ServiceTypeTargetPayload, "year">> & {
  keep_percentages?: boolean;
};
export type ServiceTypeTargetFilters = { year?: number; service_type_id?: string, date_from?: string;
  date_to?: string; };

export type DistrictAllocationMode = "value" | "percent" | "even";
export type DistrictAllocationPayload = {
  mode: DistrictAllocationMode;
  allocations: { district_id: string; amount: number | null }[];
};

/** One row of the district allocation editor (every active district, 0 when unallocated). */
export type DistrictAllocationRow = {
  district_id: string;
  district_name: string;
  target_value: string | number;
  target_percent: string | number;
};

export interface MonthTarget { month: number; percent: string | number; target_value: string | number }

// on the item type of ServiceTypeTargetDetail.district_targets, add:
//   phased_percent: string | number;
//   monthly_targets: MonthTarget[];

export interface MonthAllocationResponse {
  district_id: string;
  district_name: string;
  target_value: string | number;
  months: MonthTarget[];
}
export interface MonthAllocationPayload {
  mode: "percent" | "even";
  months: { month: number; percent: number }[];
  apply_to_all_districts: boolean;
}
export interface MonthPerformance {
  month: number; target_value: string | number; actual_value: string | number;
  variance: string | number; achievement_percent: string | number | null;
}
export interface DistrictPerformance {
  district_id: string; district_name: string; target_value: string | number;
  actual_value: string | number; variance: string | number;
  achievement_percent: string | number | null; months: MonthPerformance[];
}
export interface TargetPerformance {
  target_id: string; name: string | null; year: number; metric: "amount" | "count";
  target_value: string | number; allocated_value: string | number; actual_value: string | number;
  achievement_percent: string | number | null; actual_outside_districts: string | number;
  districts: DistrictPerformance[];
}

export type PeriodTarget = {
  id: string;
  start_date: string;       // YYYY-MM-DD
  end_date: string;
  target_value: string | number;
  status?: Status;
};

export interface PeriodTargetInput {
  id?: string | null;
  start_date: string;
  end_date: string;
  target_value: number;
}

type Num = string | number;
export type PerformanceMetric = "amount" | "count";

export interface MonthPerformance {
  month: number; target_value: Num; actual_value: Num; variance: Num; achievement_percent: Num | null;
}
export interface DistrictPerformance {
  district_id: string; district_name: string; target_value: Num; actual_value: Num;
  variance: Num; achievement_percent: Num | null; months: MonthPerformance[];
}
export interface TargetPerformance {
  target_id: string; name: string | null; start_date: string; end_date: string;
  metric: PerformanceMetric; target_value: Num; allocated_value: Num; actual_value: Num;
  achievement_percent: Num | null; actual_outside_districts: Num; districts: DistrictPerformance[];
}

// ServiceTypeTargetFilters: make sure it has  date_from?: string; date_to?: string;
// ServiceTypeTargetDetail.district_targets[]: make sure it has
//   monthly_targets: { month: number; percent: Num; target_value: Num }[]
export type CrmStage =
  | "prospect" | "invitation_submitted" | "discussion_pending" | "proposal_submitted" | "under_review" | "proposal_presented"
  | "negotiation" | "agreement_pending" | "agreement_signed" | "pilot_designed" | "pilot_conducted"
  | "operating" | "postponed" | "rejected";
export type CrmTier = "tier_1" | "tier_2" | "tier_3";
export type CrmOrgType =
  | "humanitarian_ngo" | "bank" | "insurance" | "mfi" | "sacco" | "other_fi" | "government" | "membership";

export type CrmUseCase = { id: string; name: string };


export type CrmContact = {
  id: string; organization_id: string; full_name: string;
  position: string | null; phone: string | null; email: string | null; is_last_contact: boolean;
};


export type CrmOrganizationDetail = CrmOrganization & {
  contacts: CrmContact[];
  open_action_count: number;
  overdue_action_count: number;
  audit?: unknown;
};

export type CrmStageHistory = {
  id: string; organization_id: string; from_stage: CrmStage | null; to_stage: CrmStage;
  note: string | null; created_by: string | null; created_at: string;
};
export type CrmAction = {
  id: string; organization_id: string; assigned_to_id: string | null; contact_id: string | null;
  assigned_to: CrmOwner | null; workstream: { id: string; name: string } | null;
  description: string; priority: string | null; risk_level: string | null;
  start_date: string | null; due_date: string | null; completed_at: string | null;
};



export type Bucket = { key: string | null; count: number; value_etb: string };
export type CrmOverview = {
  totals: { organizations: number; pipeline_value_etb: string; weighted_pipeline_etb: string; operating: number; agreements_signed: number };
  by_stage: Bucket[]; by_tier: Bucket[]; by_type: Bucket[];
  actions: { open: number; overdue: number; due_next_7_days: number; completed_last_30_days: number };
  top_organizations: Pick<CrmOrganization, "id" | "name" | "stage" | "tier" | "weighted_score" | "annual_value_etb">[];
  recent_stage_changes: { organization_id: string; organization_name: string; from_stage: CrmStage | null; to_stage: CrmStage; changed_at: string }[];
};



export type CrmOwner = { id: string; full_name: string; user_id: string | null };

export type CrmOrganization = {
  id: string;
  ref_no: number | null;
  name: string;
  org_type: CrmOrgType | null;
  owner_id: string | null;
  owner: CrmOwner | null;
  stage: CrmStage;
  tier: CrmTier | null;
  status_description: string | null;
  next_action: string | null;
  next_action_date: string | null;
  blocker: string | null;
  annual_value_etb: string | null;
  success_probability: number | null;
  weighted_value_etb: string | null;
  reach_score: number | null;
  need_score: number | null;
  network_fit_score: number | null;
  ease_score: number | null;
  revenue_score: number | null;
  weighted_score: string | null;
  url: string | null;
  notes: string | null;
  use_cases: CrmUseCase[];
  use_cases_text: string;
  created_at: string;
  updated_at: string;
  last_contact_name: string | null;
};

export type CrmOrganizationPayload = {
  name: string;
  org_type: CrmOrgType | null;
  stage?: CrmStage; // create only; single PATCH rejects it
  tier: CrmTier | null;
  owner_id?: string | null;
  owner_name?: string | null; // created on the spot if new (send owner_id OR owner_name)
  status_description: string | null;
  blocker: string | null;
  annual_value_etb: number | null;
  success_probability: number | null;
  reach_score: number | null;
  need_score: number | null;
  network_fit_score: number | null;
  ease_score: number | null;
  revenue_score: number | null;
  url: string | null;
  notes: string | null;
  use_case_ids?: string[];
  next_action?: string | null;
  next_action_date?: string | null;
  last_contact_name?: string | null;
};

// ---- bulk ----
export type BulkCreateItem = CrmOrganizationPayload;
export type BulkUpdateItem = Partial<CrmOrganizationPayload> & {
  id: string;
  stage?: CrmStage;        // allowed in bulk update; writes a stage-history row
  stage_note?: string | null;
};
export type BulkOrganizationResult = { organizations: CrmOrganization[]; created_owners: CrmOwner[] };
export type BulkRowError = { row: number; organization: string; field: string; message: string };


// add
export type CrmScoringConfig = {
  id: string | null; // null = built-in defaults, nothing saved yet
  reach_weight: string | number; need_weight: string | number; network_fit_weight: string | number;
  ease_weight: string | number; revenue_weight: string | number;
  tier_1_min: string | number; tier_2_min: string | number;
  tier_1_color: string; tier_2_color: string; tier_3_color: string;
  rescored_organizations: number;
};
export type CrmScoringConfigPayload = Omit<CrmScoringConfig, "id" | "rescored_organizations" | `${string}_weight` | "tier_1_min" | "tier_2_min"> & {
  reach_weight: number; need_weight: number; network_fit_weight: number; ease_weight: number;
  revenue_weight: number; tier_1_min: number; tier_2_min: number;
};




// Put these in lib/api/types.ts, replacing the old User, UserCreatePayload and UserUpdatePayload.

export type Role = "platform_admin" | "tenant_admin" | "fund_manager" | "field_officer" | "auditor" | "user" | "district_supervisor" | "crm_user";
export type BranchScope = "all" | "region" | "selected";
export type Permissions = Record<string, string[]>;

export type User = {
  id: string;
  name: string;
  username: string;
  email: string;
  role: Role;
  status: "active" | "inactive";
  tenant_id: string | null;
  branch_scope: BranchScope;
  region_ids: string[];
  branch_ids: string[];
  permissions: Permissions | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UserCreatePayload = {
  name: string;
  username: string;
  email: string;
  password: string;
  role: Role;
  status: User["status"];
  tenant_id: string | null;
  branch_scope: BranchScope;
  region_ids: string[];
  branch_ids: string[];
};

export type UserUpdatePayload = Partial<UserCreatePayload>;

export type BranchNode = { id: string | null; name: string; branches: { id: string; name: string }[] };
export type Activity = {
  id: string;
  action: string;
  description: string | null;
  ip_address: string | null;
  created_at: string;
};

export type RoleInfo = { role: Role; label: string; description: string; assignable: boolean };