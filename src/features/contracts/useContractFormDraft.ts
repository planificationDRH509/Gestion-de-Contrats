import { useEffect } from "react";
import type { UseFormGetValues, UseFormSubscribe } from "react-hook-form";
import type { ContractFormSchema } from "./contractSchema";
import { clearUnsavedDraft, isContractFormDraftEmpty, saveUnsavedDraft } from "./contractUnsavedDrafts";

/** Persist field changes directly, including resets and programmatic updates. */
export function useContractFormDraft(
  key: string | null,
  getValues: UseFormGetValues<ContractFormSchema>,
  subscribe: UseFormSubscribe<ContractFormSchema>
) {
  useEffect(() => {
    if (!key) return;
    let previous: ContractFormSchema | undefined;
    const persist = (values: ContractFormSchema) => {
      // All draft fields are scalar. Validation can notify twice for identical values.
      const fields = Object.keys(values) as (keyof ContractFormSchema)[];
      const last = previous;
      if (last && fields.length === Object.keys(last).length &&
          fields.every(field => Object.is(last[field], values[field]))) return;
      previous = { ...values };
      if (isContractFormDraftEmpty(values)) clearUnsavedDraft(key);
      else saveUnsavedDraft(key, values);
    };
    persist(getValues());
    return subscribe({ formState: { values: true }, callback: ({ values }) => persist(values) });
  }, [key, getValues, subscribe]);
}
