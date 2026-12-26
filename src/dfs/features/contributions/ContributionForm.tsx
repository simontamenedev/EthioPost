"use client";
import { useState } from "react";
import { contributionsApi, donorsApi, fundsApi } from "../../hooks/resources";
import { useMe } from "../../hooks/useAuth";
import { useZodForm } from "../../hooks/useZodForm";
import { contributionCreateSchema, type Contribution, type Donor, type Fund } from "../../lib/schemas";
import { Field, inputCls } from "../../components/ui/Field";
import { FormModal } from "../../components/ui/Modal";
import SearchSelect, { type ListParams } from "../../components/ui/SearchSelect";
import TenantField from "../../components/ui/TenantField";
import { emptyToNull } from "../../app/lib/formHelpers";

const CURRENCIES = ["ETB", "USD", "EUR", "GBP"];

// The amount box gives a string. Turn it into a number (undefined when empty, so the
// "Enter an amount" message only shows for a truly empty box).
const toNumber = (v: unknown) => {
  if (v === "" || v == null) return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
};

/** Create (no `contribution`) or edit. Mount-to-open: {open && <ContributionForm onClose={…} />} */
export default function ContributionForm({ contribution, onClose }: { contribution?: Contribution; onClose: () => void }) {
  const { data: me } = useMe();
  const isPlatform = me?.role === "platform_admin";
  const create = contributionsApi.useCreate();
  const update = contributionsApi.useUpdate();
  const mutation = contribution ? update : create;

  const { register, handleSubmit, setError, setValue, watch, formState: { errors } } = useZodForm(contributionCreateSchema, {
    tenant_id: contribution?.tenant_id ?? null,
    donor_id: contribution?.donor_id ?? "",
    fund_id: contribution?.fund_id ?? "",
    // The API sends Decimal as a string; the schema expects a number.
    amount: toNumber(contribution?.amount) as number,
    currency: contribution?.currency ?? (me?.tenant as { default_currency?: string } | null | undefined)?.default_currency ?? "ETB",
    received_on: contribution?.received_on ?? new Date().toISOString().slice(0, 10),
    reference: contribution?.reference ?? "",
  });

  const tenantId = watch("tenant_id") as string | null | undefined;
  const donorId = watch("donor_id") as string;
  const fundId = watch("fund_id") as string;

  // Platform admins must pick an organization before donors and funds are listed.
  const ready = !!me && (!isPlatform || !!tenantId);
  const tenantFilters = isPlatform && tenantId ? { tenant_id: tenantId } : undefined;

  // The saved donor/fund may not be on page 1 of the picker, so keep the labels here.
  const saved = contribution as { donor_name?: string; fund_name?: string } | undefined;
  const [donorLabel, setDonorLabel] = useState(saved?.donor_name ?? "");
  const [fundLabel, setFundLabel] = useState(saved?.fund_name ?? "");

  // Picker data: server-side search, sort and pagination, narrowed to the chosen organization.
  const useDonors = (p: ListParams) =>
    donorsApi.useList({ ...p, sort: p.sort || undefined, filters: tenantFilters });
  const useFunds = (p: ListParams) =>
    fundsApi.useList({ ...p, sort: p.sort || undefined, filters: tenantFilters });

  // Changing the organization invalidates the chosen donor and fund.
  const resetPickers = () => {
    setValue("donor_id", "");
    setValue("fund_id", "");
    setDonorLabel("");
    setFundLabel("");
  };

  const waiting = (
    <select className={inputCls} disabled>
      <option>Choose an organization first…</option>
    </select>
  );

  const submit = handleSubmit((v) => {
    if (contribution) {
      const { tenant_id: _ignored, ...body } = v; // eslint-disable-line @typescript-eslint/no-unused-vars
      update.mutate({ id: contribution.id, body }, { onSuccess: onClose });
    } else {
      if (isPlatform && !v.tenant_id) return setError("tenant_id", { message: "Choose an organization" });
      create.mutate({ ...v, tenant_id: isPlatform ? v.tenant_id : null }, { onSuccess: onClose });
    }
  });

  return (
    <FormModal
      onClose={onClose} onSubmit={submit} title={contribution ? "Edit contribution" : "Record contribution"}
      description="Money received from a donor into a fund"
      submitLabel={contribution ? "Save changes" : "Record contribution"}
      loading={mutation.isPending} error={mutation.error?.message}
    >
      {isPlatform && !contribution && (
        <div className="md:col-span-2">
          <TenantField
            error={errors.tenant_id?.message as string | undefined}
            {...register("tenant_id", { setValueAs: emptyToNull, onChange: resetPickers })}
          />
        </div>
      )}
      <Field label="Donor" error={errors.donor_id?.message as string | undefined}>
        {ready ? (
          <SearchSelect<Donor>
            key={tenantId ?? "own"}
            value={donorId}
            selectedLabel={donorLabel}
            useList={useDonors}
            getLabel={(d) => d.name}
            getSubLabel={(d) => d.email}
            getMeta={(d) => d.donor_type}
            sortOptions={[{ value: "name", label: "Name" }, { value: "donor_type", label: "Type" }]}
            placeholder="Choose a donor…"
            searchPlaceholder="Search donors…"
            clearLabel="Clear donor"
            onChange={(id, d) => {
              setValue("donor_id", id ?? "", { shouldValidate: true, shouldDirty: true });
              setDonorLabel(d?.name ?? "");
            }}
          />
        ) : waiting}
      </Field>
      <Field label="Fund" error={errors.fund_id?.message as string | undefined}>
        {ready ? (
          <SearchSelect<Fund>
            key={tenantId ?? "own"}
            value={fundId}
            selectedLabel={fundLabel}
            useList={useFunds}
            getLabel={(f) => f.name}
            getSubLabel={(f) => f.code}
            sortOptions={[{ value: "name", label: "Name" }, { value: "code", label: "Code" }]}
            placeholder="Choose a fund…"
            searchPlaceholder="Search funds…"
            clearLabel="Clear fund"
            onChange={(id, f) => {
              setValue("fund_id", id ?? "", { shouldValidate: true, shouldDirty: true });
              setFundLabel(f?.name ?? "");
            }}
          />
        ) : waiting}
      </Field>
      <Field label="Amount" error={errors.amount?.message as string | undefined}>
        <input
          type="number" step="0.01" min="0" inputMode="decimal" className={inputCls}
          {...register("amount", { setValueAs: toNumber })}
        />
      </Field>
      <Field label="Currency" error={errors.currency?.message as string | undefined}>
        <select className={inputCls} {...register("currency")}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
      </Field>
      <Field label="Received on" error={errors.received_on?.message as string | undefined}>
        <input type="date" className={inputCls} {...register("received_on")} />
      </Field>
      <Field label="Reference"><input className={inputCls} placeholder="Bank slip / transfer no." {...register("reference", { setValueAs: emptyToNull })} /></Field>
    </FormModal>
  );
}