import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentProps, type MouseEvent } from "react";
import { useBeforeUnload, useBlocker } from "react-router-dom";
import { AutocompleteField } from "../../app/ui/AutocompleteField";
import { formatInstitutionLocation, getInstitutionAddressRankingBoost, type InstitutionSuggestion } from "../../data/local/suggestionsDb";
import type { Contract, UpsertApplicantInput } from "../../data/types";
import { CONTRACT_DURATION_ERROR } from "../../lib/contractDuration";
import { formatCurrency, formatFirstName, formatLastName, parseMoney } from "../../lib/format";
import { formatNifInput, prepareNifDigitOverwrite } from "../../lib/nifInput";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import { genderedTitle, gridPositions, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import { contractFormSchema } from "./contractSchema";
import { useUpdateContract } from "./contractsApi";
import { buildPositionSalaryItems, otherSalaryChoices } from "./positionSalarySuggestions";

const labels = {
  firstName: "Prénom", lastName: "Nom", position: "Poste", assignment: "Affectation",
  nif: "NIF", ninu: "NINU", salaryNumber: "Salaire", durationMonths: "Durée en mois",
  address: "Adresse", gender: "Sexe"
};
type Field = keyof typeof labels;
type Pay = Pick<Contract, "position" | "salaryNumber">;
type Edit = { contract: Contract; field: Field; offset: number; details: boolean; startingPay?: Pay };

const discardMessage = "Une modification du contrat n’a pas été validée. Quitter la page et perdre cette modification ?";

function PendingEditGuard({ discard }: { discard: () => void }) {
  const blocker = useBlocker(true);
  useBeforeUnload(event => {
    event.preventDefault();
    event.returnValue = true;
  });
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm(discardMessage)) {
      blocker.proceed();
      discard();
    } else {
      blocker.reset();
    }
  }, [blocker, discard]);
  return null;
}

// Measure the text before the pointer, independently of the word selected by the browser.
function clickedOffset(element: HTMLElement, x: number, y: number) {
  const position = document.caretPositionFromPoint?.(x, y);
  const fallback = position ? null : document.caretRangeFromPoint?.(x, y);
  const node = position?.offsetNode ?? fallback?.startContainer;
  if (!node || !element.contains(node)) return element.textContent?.length ?? 0;
  const range = document.createRange();
  range.selectNodeContents(element);
  range.setEnd(node, position?.offset ?? fallback?.startOffset ?? 0);
  return range.toString().length;
}

function initialValue({ contract, field, startingPay }: Edit) {
  if (startingPay && field === "position") return startingPay.position;
  if (startingPay && field === "salaryNumber") return formatCurrency(startingPay.salaryNumber);
  return field === "salaryNumber" ? formatCurrency(contract.salaryNumber) : String(contract[field] ?? "");
}

function salaryValues(salaryNumber: number) {
  return { salaryNumber, salaryText: numberToFrenchWords(salaryNumber) };
}

function changeFor({ contract, field }: Edit, raw: string, grid: SalaryGridEntry[], pay?: Pay) {
  let value = raw.trim();
  if ((field === "nif" || field === "ninu") && /^[\d\s-]+$/.test(value) && value.replace(/\D/g, "").length === 10) {
    value = field === "nif" ? formatNifInput(value) : value.replace(/\D/g, "");
  }
  const result = contractFormSchema.shape[field].safeParse(field === "durationMonths" ? Number(value) : value);
  if (field === "durationMonths" && (!/^\d+$/.test(value) || !result.success)) throw new Error(CONTRACT_DURATION_ERROR);
  if (!result.success) throw new Error(result.error.issues[0].message);

  const base = { id: contract.id, workspaceId: contract.workspaceId, expected: contract };
  switch (field) {
    case "position": return {
      ...base, position: pay?.position ?? genderedTitle(grid, value, contract.gender),
      ...(pay && salaryValues(pay.salaryNumber))
    };
    case "assignment": return { ...base, assignment: value };
    case "durationMonths": return { ...base, durationMonths: Number(value) };
    case "salaryNumber": {
      const salaryNumber = parseMoney(value);
      if (!/^(?:\d+|\d{1,3}(?:[ ,\u00a0\u202f]\d{3})+)(?:\.\d{1,2})?$/.test(value) || !Number.isFinite(salaryNumber)) {
        throw new Error("Le salaire doit être un nombre valide.");
      }
      return { ...base, ...salaryValues(salaryNumber), ...(pay && { position: pay.position }) };
    }
    default: {
      const { applicantId, workspaceId, firstName, lastName, gender, address, nif, ninu } = contract;
      const applicant: UpsertApplicantInput = {
        id: applicantId || nif || undefined, workspaceId, firstName, lastName, gender, address, nif, ninu,
        [field]: field === "firstName" ? formatFirstName(value) : field === "lastName" ? formatLastName(value) : value || null
      };
      return { ...base, applicant, ...(field === "gender" && { position: genderedTitle(grid, contract.position, applicant.gender) }) };
    }
  }
}

// Keep keystrokes local so the whole contract list doesn't render on every letter.
function CardAutocomplete({ value: initial, onChange, ...props }: ComponentProps<typeof AutocompleteField>) {
  const [value, setValue] = useState(initial);
  return <AutocompleteField {...props} value={value} onChange={next => {
    setValue(next);
    onChange(next);
  }} />;
}

export function useContractCardEdit(enabled: boolean, items: Contract[], grid: SalaryGridEntry[], institutions: InstitutionSuggestion[]) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState("");
  const [typed, setTyped] = useState(false);
  const [selectedPay, setSelectedPay] = useState<Pay>();
  const draft = useRef("");
  const update = useUpdateContract();
  const control = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const current = edit && enabled ? items.find(item => item.id === edit.contract.id) : null;
  const visible = Boolean(current);
  const pay = selectedPay ?? (typed && edit?.field === "position" ? undefined : edit?.startingPay);
  const dirty = typed || Boolean(edit && pay &&
    (pay.position !== edit.contract.position || pay.salaryNumber !== edit.contract.salaryNumber));
  const preview = current && pay ? { ...current, ...pay } : current;
  const alternatives = useMemo(() => {
    if (!edit || (edit.field !== "salaryNumber" && edit.field !== "position")) return [];
    const { position, salaryNumber } = selectedPay ?? edit.startingPay ?? edit.contract;
    return otherSalaryChoices(grid, position, edit.contract.gender, salaryNumber);
  }, [edit, selectedPay, grid]);
  const suggestions = useCallback(() => {
    if (!edit || edit.field === "salaryNumber") return [];
    if (edit.field === "position") return buildPositionSalaryItems(gridPositions(grid, edit.contract.gender));
    return institutions.map(institution => ({
      id: institution.id,
      label: institution.label,
      sublabel: formatInstitutionLocation(institution),
      rankingBoost: getInstitutionAddressRankingBoost(institution, edit.contract.address || "")
    }));
  }, [edit, grid, institutions]);

  useLayoutEffect(() => {
    if (!edit) return;
    if (!visible) {
      if (!dirty) setEdit(null);
      return;
    }
    const element = control.current;
    element?.focus({ preventScroll: true });
    if (element instanceof HTMLInputElement) element.setSelectionRange(edit.offset, edit.offset);
  }, [edit, visible]);

  useEffect(() => {
    const input = control.current;
    const card = input?.closest(".contracts-row");
    if (!edit || !card || !input || dirty || update.isPending) return;
    const close = () => {
      if (selectedPay || input.value === initialValue(edit)) {
        setSelectedPay(undefined);
        setEdit(null);
      }
    };
    const inSuggestions = (target: EventTarget | null) => {
      const list = input.getAttribute("aria-controls");
      return list && target instanceof Node && document.getElementById(list)?.contains(target);
    };
    const leave = (event: Event) => {
      if (inSuggestions(event.target)) return;
      if (!(event.target instanceof Node) || !card.contains(event.target)) close();
    };
    const scroll = (event: Event) => {
      if (event.target !== input && !inSuggestions(event.target)) close();
    };
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("focusin", leave, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("wheel", scroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener("pointerdown", leave, true);
      document.removeEventListener("focusin", leave, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("wheel", scroll, true);
    };
  }, [edit, dirty, selectedPay, update.isPending, visible]);

  function start(event: MouseEvent, contract: Contract) {
    if (!enabled || update.isPending || event.button !== 0 || !window.matchMedia("(pointer: fine) and (hover: hover)").matches) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-contract-field]");
    if (!target || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    const switchPayField = pay && !typed && edit?.contract.id === contract.id &&
      target.dataset.contractField !== edit.field &&
      (target.dataset.contractField === "position" || target.dataset.contractField === "salaryNumber");
    if (dirty && control.current && !switchPayField) {
      control.current.focus();
      return;
    }
    let offset = clickedOffset(target, event.clientX, event.clientY);
    let field = target.dataset.contractField;
    if (field === "name") {
      // An open first-name input contributes no text to the DOM range.
      const firstLength = edit?.contract.id === contract.id && edit.field === "firstName" ? 0 : contract.firstName.length;
      field = offset <= firstLength ? "firstName" : "lastName";
      if (field === "lastName") offset -= firstLength + 1;
    }
    if (!field || !Object.prototype.hasOwnProperty.call(labels, field)) return;
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    if (dirty && !switchPayField && !window.confirm(discardMessage)) return;
    const next: Edit = {
      contract: switchPayField && edit ? edit.contract : contract,
      startingPay: switchPayField ? pay : undefined,
      field: field as Field, offset, details: Boolean(target.closest(".contracts-meta"))
    };
    draft.current = initialValue(next);
    setTyped(false);
    setSelectedPay(undefined);
    setError("");
    setEdit(next);
  }

  function input(field: Field, details = false) {
    if (!edit || !current) return null;
    if (edit.field !== field || edit.details !== details) {
      if (!pay || (field !== "salaryNumber" && field !== "position")) return null;
      const value = field === "salaryNumber" ? formatCurrency(pay.salaryNumber) : pay.position;
      return selectedPay && edit.field !== field && pay[field] !== edit.contract[field]
        ? <span key={value} className="contract-auto-change" aria-live="polite">{value}</span>
        : value;
    }
    const displayed = selectedPay ? draft.current : initialValue(edit);
    const change = (value: string) => {
      draft.current = value;
      setTyped(value !== initialValue(edit));
      setSelectedPay(undefined);
      if (error) setError("");
    };
    const props = {
      className: "contract-inline-input",
      "aria-label": labels[field],
      "aria-invalid": Boolean(error),
      disabled: update.isPending,
      defaultValue: draft.current,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => change(event.currentTarget.value),
      onContextMenu: (event: MouseEvent) => event.stopPropagation(),
      ref: (element: HTMLInputElement | HTMLSelectElement | null) => { control.current = element; }
    };
    return field === "gender" ? (
      <select {...props}><option>Homme</option><option>Femme</option></select>
    ) : (
      <span className="contract-inline-field" data-original={displayed || "—"} onContextMenu={props.onContextMenu}>
        {field === "position" || field === "assignment" || field === "salaryNumber" ? (
          <CardAutocomplete key={field} value={draft.current} onChange={change} items={suggestions}
            inlineEdit={{
              original: displayed, inputRef: props.ref,
              placement: field === "salaryNumber" ? "top" : "bottom",
              alternatives: field === "salaryNumber" ? alternatives.map(choice => ({
                id: choice.id, label: formatCurrency(choice.salaryNumber), sublabel: choice.label
              })) : alternatives
            }}
            onSelect={item => {
              const choice = field === "salaryNumber" ? alternatives.find(option => option.id === item.id) : item;
              if (choice && "salaryNumber" in choice && typeof choice.salaryNumber === "number") {
                setTyped(false);
                setSelectedPay({ position: choice.label, salaryNumber: choice.salaryNumber });
              }
            }}
            maxShortcuts={0}
            ariaLabel={labels[field]} className={props.className} disabled={props.disabled} hasError={Boolean(error)} />
        ) : (
          <input {...props} key={field} type="text" autoComplete="off"
            onBeforeInput={field === "nif" ? event => prepareNifDigitOverwrite(event.currentTarget, event.data) : undefined} />
        )}
      </span>
    );
  }

  function cancel() {
    if (update.isPending) return;
    setTyped(false);
    setSelectedPay(undefined);
    setEdit(null);
  }

  function leavePage() {
    if (update.isPending || (dirty && !window.confirm(discardMessage))) return false;
    cancel();
    return true;
  }

  async function save() {
    const element = control.current;
    if (!edit || !current || !element || update.isPending) return;
    if (!dirty) { cancel(); return; }
    try {
      if (current.updatedAt !== edit.contract.updatedAt || current[edit.field] !== edit.contract[edit.field] ||
          (pay && (current.position !== edit.contract.position || current.salaryNumber !== edit.contract.salaryNumber))) {
        throw new Error("Le contrat a changé. Rouvrez le champ pour le modifier.");
      }
      await update.mutateAsync(changeFor(edit, element.value, grid, pay));
      setTyped(false);
      setSelectedPay(undefined);
      setEdit(null);
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Impossible de modifier le contrat.");
      element.focus();
    }
  }

  const actions = current && (
    <div className="contract-inline-actions">
      {error && <span role="alert">{error}</span>}
      <button type="button" disabled={update.isPending} className="btn btn-outline" onClick={cancel}>Annuler</button>
      <button type="button" disabled={update.isPending} className="btn btn-primary" onClick={save}>Valider</button>
    </div>
  );
  const guard = dirty ? <PendingEditGuard discard={cancel} /> : null;
  return { start, activeId: current?.id, preview, input, actions, cancel, guard, leavePage };
}
