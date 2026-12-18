"use client";
import { OwnersSettings, UseCasesSettings } from "./lookup-manager";
import { ScoringSettings } from "./scoring-settings";

export function CrmSettings() {
  return (
    <div className="mx-auto w-full max-w-[90rem] space-y-5 px-5 py-8 sm:px-8 lg:px-10">
      <ScoringSettings />
      <div className="grid gap-5 xl:grid-cols-2">
        <UseCasesSettings />
        <OwnersSettings />
      </div>
    </div>
  );
}