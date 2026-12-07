import { useForm } from "react-hook-form";
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { clearUnsavedDraft, loadDraftValue } from "./contractUnsavedDrafts";
import type { ContractFormSchema } from "./contractSchema";
import { useContractFormDraft } from "./useContractFormDraft";

const empty: ContractFormSchema = {
  gender: "", firstName: "", lastName: "", nif: "", ninu: "", salaryNumber: "",
  salaryText: "", position: "", assignment: "", address: "", dossierId: "", durationMonths: 12
};

it("saves changes before navigation and clears empty drafts, including programmatic resets", () => {
  const key = "test-contract-form-draft";
  const view = renderHook(() => {
    const form = useForm<ContractFormSchema>({ defaultValues: empty });
    useContractFormDraft(key, form.getValues, form.subscribe);
    return form;
  });
  expect(loadDraftValue(key)).toBeNull();

  act(() => view.result.current.reset({ ...empty, firstName: "Louise" }));
  act(() => view.result.current.setValue("lastName", "Pierre"));
  expect(loadDraftValue(key)).toEqual({ ...empty, firstName: "Louise", lastName: "Pierre" });

  act(() => view.result.current.reset(empty));
  expect(loadDraftValue(key)).toBeNull();
  act(() => view.result.current.setValue("firstName", "Nadine"));
  view.unmount();
  expect(loadDraftValue(key)).toEqual({ ...empty, firstName: "Nadine" });
  clearUnsavedDraft(key);
});
