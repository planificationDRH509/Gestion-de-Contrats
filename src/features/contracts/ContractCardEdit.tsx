import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import type { Contract, UpsertApplicantInput } from "../../data/types";
import { CONTRACT_DURATION_ERROR } from "../../lib/contractDuration";
import { formatCurrency, formatFirstName, formatLastName, parseMoney } from "../../lib/format";
import { formatNifInput, prepareNifDigitOverwrite } from "../../lib/nifInput";
import { numberToFrenchWords } from "../../lib/numberToFrenchWords";
import { genderedTitle, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import { contractFormSchema } from "./contractSchema";
import { useUpdateContract } from "./contractsApi";

const labels = {
  firstName: "Prénom", lastName: "Nom", position: "Poste", assignment: "Affectation",
  nif: "NIF", ninu: "NINU", salaryNumber: "Salaire", durationMonths: "Durée en mois",
  address: "Adresse", gender: "Sexe"
};
type Field = keyof typeof labels;
type Edit = { contract: Contract; field: Field; offset: number; details: boolean };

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

function initialValue({ contract, field }: Edit) {
  return field === "salaryNumber" ? formatCurrency(contract.salaryNumber) : String(contract[field] ?? "");
}

function changeFor({ contract, field }: Edit, raw: string, grid: SalaryGridEntry[]) {
  let value = raw.trim();
  if ((field === "nif" || field === "ninu") && /^[\d\s-]+$/.test(value) && value.replace(/\D/g, "").length === 10) {
    value = field === "nif" ? formatNifInput(value) : value.replace(/\D/g, "");
  }
  const result = contractFormSchema.shape[field].safeParse(field === "durationMonths" ? Number(value) : value);
  if (field === "durationMonths" && (!/^\d+$/.test(value) || !result.success)) throw new Error(CONTRACT_DURATION_ERROR);
  if (!result.success) throw new Error(result.error.issues[0].message);

  const base = { id: contract.id, workspaceId: contract.workspaceId, expected: contract };
  switch (field) {
    case "position": return { ...base, position: genderedTitle(grid, value, contract.gender) };
    case "assignment": return { ...base, assignment: value };
    case "durationMonths": return { ...base, durationMonths: Number(value) };
    case "salaryNumber": {
      const salaryNumber = parseMoney(value);
      if (!/^(?:\d+|\d{1,3}(?:[ ,\u00a0\u202f]\d{3})+)(?:\.\d{1,2})?$/.test(value) || !Number.isFinite(salaryNumber)) {
        throw new Error("Le salaire doit être un nombre valide.");
      }
      return { ...base, salaryNumber, salaryText: numberToFrenchWords(salaryNumber) };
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

export function useContractCardEdit(enabled: boolean, items: Contract[], grid: SalaryGridEntry[]) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState("");
  const update = useUpdateContract();
  const control = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const current = edit && enabled ? items.find(item => item.id === edit.contract.id) : null;
  const visible = Boolean(current);

  useLayoutEffect(() => {
    if (!edit) return;
    if (!visible) { setEdit(null); return; }
    const element = control.current;
    element?.focus({ preventScroll: true });
    if (element instanceof HTMLInputElement) element.setSelectionRange(edit.offset, edit.offset);
  }, [edit, visible]);

  function start(event: MouseEvent, contract: Contract) {
    if (!enabled || update.isPending || event.button !== 0 || !window.matchMedia("(pointer: fine) and (hover: hover)").matches) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-contract-field]");
    if (!target || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (edit && control.current && control.current.value !== initialValue(edit)) {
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
    setError("");
    setEdit({ contract, field: field as Field, offset, details: Boolean(target.closest(".contracts-meta")) });
  }

  function input(field: Field, details = false) {
    if (!edit || !current || edit.field !== field || edit.details !== details) return null;
    const props = {
      className: "contract-inline-input",
      "aria-label": labels[field],
      "aria-invalid": Boolean(error),
      disabled: update.isPending,
      defaultValue: initialValue(edit),
      onChange: () => { if (error) setError(""); },
      onContextMenu: (event: MouseEvent) => event.stopPropagation(),
      ref: (element: HTMLInputElement | HTMLSelectElement | null) => { control.current = element; }
    };
    return field === "gender" ? (
      <select {...props}><option>Homme</option><option>Femme</option></select>
    ) : (
      <span className="contract-inline-field" data-original={props.defaultValue || "—"}>
        <input {...props} key={field} type="text" autoComplete="off"
          onBeforeInput={field === "nif" ? event => prepareNifDigitOverwrite(event.currentTarget, event.data) : undefined} />
      </span>
    );
  }

  function cancel() {
    if (!update.isPending) setEdit(null);
  }

  async function save() {
    const element = control.current;
    if (!edit || !current || !element || update.isPending) return;
    if (element.value === initialValue(edit)) { cancel(); return; }
    try {
      if (current.updatedAt !== edit.contract.updatedAt || current[edit.field] !== edit.contract[edit.field]) {
        throw new Error("Le contrat a changé. Rouvrez le champ pour le modifier.");
      }
      await update.mutateAsync(changeFor(edit, element.value, grid));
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
  return { start, activeId: current?.id, input, actions, cancel };
}
