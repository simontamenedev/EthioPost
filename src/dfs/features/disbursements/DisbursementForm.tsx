"use client";
// features/disbursements/DisbursementForm.tsx
import { useState } from "react";
import { beneficiariesApi, branchesApi, disbursementsApi, programsApi, regionsApi, tenantsApi } from "../../hooks/resources";
import { useMe } from "../../hooks/useAuth";
import { useZodForm } from "../../hooks/useZodForm";
import { disbursementCreateSchema, type Beneficiary, type Branch, type Disbursement, type Program } from "../../lib/schemas";
import { Field, inputCls } from "../../components/ui/Field";
import { FormModal } from "../../components/ui/Modal";
import SearchSelect, { type ListParams } from "../../components/ui/SearchSelect";

const empty = (v: unknown) => (v === "" ? null : v);
const toNumber = (v: unknown) => {
  if (v === "" || v == null) return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
};

// Match these to the backend's PaymentMethod values.
const METHODS = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "mobile_money", label: "Mobile money" },
  { value: "cash", label: "Cash" },
];

type RegionRow = { id: string; name: string };

/** A disabled box shown until the picker above it has been chosen. */
const Waiting = ({ text }: { text: string }) => (
  <select className={inputCls} disabled>
    <option>{text}</option>
  </select>
);

export default function DisbursementForm({ disbursement, onClose }: { disbursement?: Disbursement; onClose: () => void }) {
  const { data: me } = useMe();
  const isPlatform = me?.role === "platform_admin";
  const tenants = tenantsApi.useAll(isPlatform && !disbursement);
  const create = disbursementsApi.useCreate();
  const update = disbursementsApi.useUpdate();
  const mutation = disbursement ? update : create;

  const { register, handleSubmit, setError, setValue, watch, formState: { errors } } = useZodForm(disbursementCreateSchema, {
    tenant_id: disbursement?.tenant_id ?? null,
    program_id: disbursement?.program_id ?? "",
    beneficiary_id: disbursement?.beneficiary_id ?? "",
    branch_id: disbursement?.branch_id ?? null,
    amount: toNumber(disbursement?.amount) as number,
    currency: disbursement?.currency ?? me?.tenant?.default_currency ?? "ETB",
    method: disbursement?.method ?? null,
    scheduled_for: disbursement?.scheduled_for?.slice(0, 10) ?? null,
    payment_reference: disbursement?.payment_reference ?? null,
  });

  // Edit: the record's own tenant. Create: the chosen tenant (platform admin) or the user's own tenant.
  const chosenTenant = watch("tenant_id");
  const tenantId = disbursement?.tenant_id ?? (isPlatform ? chosenTenant : me?.tenant_id) ?? null;
  const programId = watch("program_id") as string;
  const beneficiaryId = watch("beneficiary_id") as string;
  const branchId = (watch("branch_id") as string | null) ?? "";

  // Region only narrows the lists; it is not saved on the disbursement.
  // In edit mode, work it out from the saved branch or program.
  const editing = !!disbursement;
  const scope = { tenant_id: tenantId ?? undefined };
  const savedBranches = branchesApi.useAll(editing, scope);
  const savedPrograms = programsApi.useAll(editing, scope);
  const allRegions = regionsApi.useAll(editing, scope);
  const savedRegion =
    savedBranches.data?.find((b) => b.id === disbursement?.branch_id)?.region_id ??
    savedPrograms.data?.find((p) => p.id === disbursement?.program_id)?.region_id ??
    "";

  const [pickedRegion, setPickedRegion] = useState<string | null>(null); // null = not touched
  const [regionName, setRegionName] = useState("");
  const regionId = pickedRegion ?? savedRegion;
  const regionLabel = regionName || (allRegions.data?.find((r) => r.id === regionId)?.name ?? "");

  const [programLabel, setProgramLabel] = useState(
    disbursement ? `${disbursement.program_name} (${disbursement.program_code})` : ""
  );
  const [beneficiaryLabel, setBeneficiaryLabel] = useState(disbursement?.beneficiary_name ?? "");
  const [branchLabel, setBranchLabel] = useState(disbursement?.branch_name ?? "");

  // Picker data: server-side search and pagination, narrowed to the organization and region.
  const tenantFilters: Record<string, string> = tenantId ? { tenant_id: tenantId } : {};
  const regionFilters = { ...tenantFilters, region_id: regionId };
  const query = (p: ListParams, filters: Record<string, string>) => ({ ...p, sort: p.sort || undefined, filters });

  const useRegions = (p: ListParams) => regionsApi.useList(query(p, tenantFilters));
  const usePrograms = (p: ListParams) => programsApi.useList(query(p, regionFilters));
  const useBeneficiaries = (p: ListParams) => beneficiariesApi.useList(query(p, regionFilters));
  const useBranches = (p: ListParams) => branchesApi.useList(query(p, { ...regionFilters, is_active: "true" }));

  const clearChildren = () => {
    setValue("program_id", "");
    setValue("beneficiary_id", "");
    setValue("branch_id", null);
    setProgramLabel("");
    setBeneficiaryLabel("");
    setBranchLabel("");
  };

  const ready = !!tenantId && !!regionId;
  const waitingText = (saved: string) => saved || (tenantId ? "Choose a region first…" : "Choose an organization first…");
  const pickerKey = `${tenantId}:${regionId}`; // remount when the scope changes

  const submit = handleSubmit((v) => {
    const body = { ...v, currency: v.currency.toUpperCase(), branch_id: v.branch_id ?? null };
    if (disbursement) {
      const { tenant_id: _ignored, ...rest } = body; // DisbursementUpdate has no tenant_id
      update.mutate({ id: disbursement.id, body: rest }, { onSuccess: onClose });
    } else {
      if (isPlatform && !v.tenant_id) return setError("tenant_id", { message: "Choose an organization" });
      create.mutate({ ...body, tenant_id: isPlatform ? v.tenant_id : null }, { onSuccess: onClose });
    }
  });

  return (
    <FormModal
      onClose={onClose} title={disbursement ? "Edit disbursement" : "Add disbursement"}
      description={disbursement
        ? `Update the pending disbursement to ${disbursement.beneficiary_name}.`
        : "Fill in the details to schedule a payment. It starts as pending."}
      submitLabel={disbursement ? "Save changes" : "Create disbursement"}
      onSubmit={submit} loading={mutation.isPending} error={mutation.error?.message}
    >
      {isPlatform && !disbursement && (
        <div className="md:col-span-2">
          <Field label="Organization" error={errors.tenant_id?.message}>
            <select
              className={inputCls}
              {...register("tenant_id", {
                setValueAs: empty,
                // records from the previous organization must not be submitted
                onChange: () => { setPickedRegion(""); setRegionName(""); clearChildren(); },
              })}
            >
              <option value="">Choose an organization…</option>
              {tenants.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
        </div>
      )}
      <div className="md:col-span-2">
        <Field label="Region">
          {tenantId ? (
            <SearchSelect<RegionRow>
              key={tenantId}
              value={regionId}
              selectedLabel={regionId ? regionLabel : ""}
              useList={useRegions}
              getLabel={(r) => r.name}
              sortOptions={[{ value: "name", label: "Name" }]}
              placeholder="Choose a region…"
              searchPlaceholder="Search regions…"
              clearLabel="Clear region"
              onChange={(id, r) => {
                if ((id ?? "") !== regionId) clearChildren();
                setPickedRegion(id ?? "");
                setRegionName(r?.name ?? "");
              }}
            />
          ) : <Waiting text="Choose an organization first…" />}
        </Field>
      </div>
      <Field label="Program" error={errors.program_id?.message}>
        {ready ? (
          <SearchSelect<Program>
            key={pickerKey}
            value={programId}
            selectedLabel={programId ? programLabel : ""}
            useList={usePrograms}
            getLabel={(p) => p.name}
            getSubLabel={(p) => p.code}
            sortOptions={[{ value: "name", label: "Name" }, { value: "code", label: "Code" }]}
            placeholder="Choose a program…"
            searchPlaceholder="Search programs…"
            clearLabel="Clear program"
            onChange={(id, p) => {
              setValue("program_id", id ?? "", { shouldValidate: true, shouldDirty: true });
              setProgramLabel(p ? `${p.name} (${p.code})` : "");
            }}
          />
        ) : <Waiting text={waitingText(programLabel)} />}
      </Field>
      <Field label="Beneficiary" error={errors.beneficiary_id?.message}>
        {ready ? (
          <SearchSelect<Beneficiary>
            key={pickerKey}
            value={beneficiaryId}
            selectedLabel={beneficiaryId ? beneficiaryLabel : ""}
            useList={useBeneficiaries}
            getLabel={(b) => b.full_name}
            getSubLabel={(b) => b.external_ref}
            sortOptions={[{ value: "full_name", label: "Name" }]}
            placeholder="Choose a beneficiary…"
            searchPlaceholder="Search beneficiaries…"
            clearLabel="Clear beneficiary"
            onChange={(id, b) => {
              setValue("beneficiary_id", id ?? "", { shouldValidate: true, shouldDirty: true });
              setBeneficiaryLabel(b?.full_name ?? "");
            }}
          />
        ) : <Waiting text={waitingText(beneficiaryLabel)} />}
      </Field>
      <div className="md:col-span-2">
        <Field label="Branch" error={errors.branch_id?.message}>
          {ready ? (
            <SearchSelect<Branch>
              key={pickerKey}
              value={branchId}
              selectedLabel={branchId ? branchLabel : ""}
              useList={useBranches}
              getLabel={(b) => b.name}
              getSubLabel={(b) => b.code}
              sortOptions={[{ value: "name", label: "Name" }, { value: "code", label: "Code" }]}
              placeholder="No branch"
              searchPlaceholder="Search branches…"
              clearLabel="Clear branch"
              onChange={(id, b) => {
                setValue("branch_id", id || null, { shouldValidate: true, shouldDirty: true });
                setBranchLabel(b?.name ?? "");
              }}
            />
          ) : <Waiting text={waitingText(branchLabel)} />}
        </Field>
      </div>
      <Field label="Amount" error={errors.amount?.message}>
        <input type="number" step="0.01" min="0" inputMode="decimal" className={inputCls} {...register("amount", { setValueAs: toNumber })} />
      </Field>
      <Field label="Currency" error={errors.currency?.message}>
        <input maxLength={3} className={`${inputCls} uppercase`} {...register("currency")} />
      </Field>
      <Field label="Method" error={errors.method?.message}>
        <select className={inputCls} {...register("method", { setValueAs: empty })}>
          <option value="">Unspecified</option>
          {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Scheduled for" error={errors.scheduled_for?.message}>
        <input type="date" className={inputCls} {...register("scheduled_for", { setValueAs: empty })} />
      </Field>
      <div className="md:col-span-2">
        <Field label="Payment reference" error={errors.payment_reference?.message}>
          <input className={inputCls} {...register("payment_reference", { setValueAs: empty })} />
        </Field>
      </div>
    </FormModal>
  );
}