import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentProps, type KeyboardEvent, type MouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBeforeUnload, useBlocker } from "react-router-dom";
import { AutocompleteField } from "../../app/ui/AutocompleteField";
import { formatInstitutionLocation, getInstitutionAddressRankingBoost, type AddressSuggestion, type InstitutionSuggestion } from "../../data/local/suggestionsDb";
import type { Contract } from "../../data/types";
import { contractPhoneQuery, useUpdateIdentification, type ContractPhone } from "../identification/identificationApi";
import type { ContractList } from "../lists/listModel";
import { formatCurrency } from "../../lib/format";
import { prepareNifDigitOverwrite } from "../../lib/nifInput";
import { sameImportContract } from "./contractImportBatch";
import { genderedTitle, gridPositions, type SalaryGridEntry } from "../salary-grid/salaryGrid";
import type { CardSpelling } from "../spelling/localSpelling";
import { cardApplicant, CardFieldError, initialValue, labels, prepareCardUpdate, readCardSalary, type CardDraft, type Field } from "./contractCardDraft";
import { useUpdateContract } from "./contractsApi";
import { buildPositionSalaryItems, otherSalaryChoices } from "./positionSalarySuggestions";

type Edit = { contract: Contract; field: Field; offset: number; original: string; person?: ContractPhone };
type Options = {
  spelling: CardSpelling;
  addresses: AddressSuggestion[];
  lists: ReadonlyMap<string, ContractList>;
  showAddress: (id: string) => void;
  onBlocked: (message: string | null) => void;
};

const discardMessage = "Une modification du contrat n’a pas été validée. Quitter la page et perdre cette modification ?";
const spellingChoiceId = "spelling-correction";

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

// Keep keystrokes local so the whole contract list doesn't render on every letter.
function CardAutocomplete({ value: initial, onChange, ...props }: ComponentProps<typeof AutocompleteField>) {
  const [value, setValue] = useState(initial);
  return <AutocompleteField {...props} value={value} onChange={next => {
    setValue(next);
    onChange(next);
  }} />;
}

export function useContractCardEdit(enabled: boolean, items: Contract[], grid: SalaryGridEntry[],
  institutions: InstitutionSuggestion[], { spelling, addresses, lists, showAddress, onBlocked }: Options) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const draft = useRef<CardDraft>({});
  const suggestedSalary = useRef<{ before?: string }>();
  const correctedPosition = useRef<string>();
  const client = useQueryClient();
  const updatePhone = useUpdateIdentification();
  const update = useUpdateContract(grid);
  const sealedIdentities = useMemo(() => {
    const nifs = new Set<string>();
    for (const list of new Set(lists.values())) {
      if (!list.sealedAt) continue;
      for (const member of list.members) nifs.add(member.nif);
    }
    return nifs;
  }, [lists]);
  const pending = update.isPending || updatePhone.isPending;
  const phone = edit?.person ? edit.person.phone?.trim() ?? "" : undefined;
  const saving = useRef(false);
  const control = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const current = edit && enabled ? items.find(item => item.id === edit.contract.id) : null;
  const visible = Boolean(current);
  const gender = draft.current.gender ?? edit?.contract.gender ?? "";
  const address = draft.current.address ?? edit?.contract.address ?? "";
  const rawTitle = draft.current.position ?? edit?.contract.position ?? "";
  const position = useMemo(() => edit && gender !== edit.contract.gender
    ? genderedTitle(grid, rawTitle, gender) : rawTitle, [edit, grid, gender, rawTitle]);
  const amount = draft.current.salaryNumber === undefined ? NaN : readCardSalary(draft.current.salaryNumber);
  const salaryNumber = Number.isFinite(amount) ? amount : edit?.contract.salaryNumber ?? 0;
  const preview = current && { ...current, position, salaryNumber };
  const alternatives = useMemo(() => {
    if (edit?.field !== "salaryNumber" && edit?.field !== "position") return [];
    return otherSalaryChoices(grid, position, gender, salaryNumber);
  }, [edit, position, gender, salaryNumber, grid]);
  const suggestions = useCallback(() => {
    if (!edit || edit.field === "salaryNumber") return [];
    if (edit.field === "position") return buildPositionSalaryItems(gridPositions(grid, gender));
    if (edit.field === "address") return addresses.map(({ id, label }) => ({ id, label }));
    return institutions.map(institution => ({
      id: institution.id,
      label: institution.label,
      sublabel: formatInstitutionLocation(institution),
      rankingBoost: getInstitutionAddressRankingBoost(institution, address)
    }));
  }, [edit, grid, gender, addresses, address, institutions]);

  useLayoutEffect(() => {
    if (!edit) return;
    if (!visible) {
      if (!dirty) setEdit(null);
      return;
    }
    const element = control.current;
    element?.focus({ preventScroll: true });
    if (element instanceof HTMLInputElement) {
      if (edit.offset < 0) element.select();
      else element.setSelectionRange(edit.offset, edit.offset);
    }
  }, [edit, visible]);

  useEffect(() => {
    const input = control.current;
    const card = input?.closest(".contracts-row");
    if (!edit || !card || !input || dirty || pending) return;
    const close = () => { if (!Object.keys(draft.current).length) setEdit(null); };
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
  }, [edit, dirty, pending, visible]);

  function blocked(contract: Contract, field: Field) {
    const lot = lists.get(contract.id);
    if (lot?.sealedAt) return "Faites rouvrir le lot scellé avant de modifier ce contrat.";
    if (["firstName", "lastName", "gender", "address", "nif", "ninu"].includes(field) &&
        sealedIdentities.has(contract.nif || contract.applicantId || "")) {
      return "Cette personne appartient à un lot scellé. Faites rouvrir le lot avant de modifier son identité.";
    }
    if (field === "durationMonths" && (lot || contract.status === "liste")) {
      return "Retirez le contrat de son lot avant de modifier sa durée.";
    }
    return null;
  }

  function focusField(contract: Contract, field: Field, offset: number) {
    // Keep the original number across field switches and background refreshes.
    let person = edit?.contract.id === contract.id ? edit.person : undefined;
    if (field === "phone" && !person) {
      person = client.getQueryData(contractPhoneQuery(contract).queryKey) ?? undefined;
      if (!person) return;
    }
    const original = field === "position" && edit?.contract.id === contract.id ? position
      : draft.current[field] ?? initialValue(contract, field, person?.phone?.trim());
    setEdit({ contract, field, offset, original, person });
  }

  function start(event: MouseEvent, contract: Contract) {
    if (!enabled || saving.current || event.button !== 0 || !window.matchMedia("(pointer: fine) and (hover: hover)").matches) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-contract-field]");
    if (!target || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    const field = target.dataset.contractField as Field;
    if (!Object.prototype.hasOwnProperty.call(labels, field)) return;
    const same = edit?.contract.id === contract.id;
    if (event.type === "click" && !same && !(event.target as HTMLElement).closest(".contract-spelling-button")) return;
    event.preventDefault();
    const offset = clickedOffset(target, event.clientX, event.clientY);
    window.getSelection()?.removeAllRanges();
    const message = blocked(contract, field);
    if (message) { onBlocked(message); return; }
    onBlocked(null);
    if (!same) {
      if (dirty && !window.confirm(discardMessage)) return;
      cancel();
    }
    setError("");
    focusField(same ? edit.contract : contract, field, offset);
  }

  function keyDown(event: KeyboardEvent<HTMLElement>) {
    if (!edit || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      cancel();
      return;
    }
    if (event.target !== control.current || saving.current) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) void save();
    } else if (event.key === "Tab") {
      const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-contract-field]"))
        .map(node => node.dataset.contractField as Field)
        .filter(field => !blocked(edit.contract, field));
      const next = fields[fields.indexOf(edit.field) + (event.shiftKey ? -1 : 1)];
      if (!next) return;
      event.preventDefault();
      setError("");
      focusField(edit.contract, next, -1);
    }
  }

  function input(field: Field) {
    if (!edit || !current) return null;
    const { contract } = edit;
    const initial = initialValue(contract, field, phone);
    const value = field === "position" && edit.field !== field ? position : draft.current[field] ?? initial;
    const original = initial || "—";
    if (edit.field !== field) {
      if (value === initial) return null;
      return <span className="contract-inline-field" data-original={original}>
        <span className="contract-inline-preview" title={value}>
          {field === "position" || field === "salaryNumber"
            ? <span key={value} className="contract-auto-change" aria-live="polite">{value}</span> : value || "—"}
        </span>
      </span>;
    }

    const correction = field === "position" || field === "assignment" ? spelling(field, edit.original) : undefined;
    const put = (key: Field, next?: string) => {
      if (next === undefined || next === initialValue(contract, key, phone)) delete draft.current[key];
      else draft.current[key] = next;
    };
    const change = (next: string) => {
      if (field === "position") correctedPosition.current = undefined;
      if (field === "position" && suggestedSalary.current) {
        put("salaryNumber", suggestedSalary.current.before);
        suggestedSalary.current = undefined;
        setEdit({ ...edit, original: initial, offset: control.current instanceof HTMLInputElement ? control.current.selectionStart ?? next.length : next.length });
      }
      if (field === "salaryNumber") suggestedSalary.current = undefined;
      put(field, next);
      if (field === "gender") setEdit({ ...edit });
      setDirty(Boolean(Object.keys(draft.current).length));
      setError("");
    };
    const props = {
      className: "contract-inline-input",
      "aria-label": labels[field],
      "aria-invalid": Boolean(error),
      disabled: pending,
      defaultValue: value,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => change(event.currentTarget.value),
      onContextMenu: (event: MouseEvent) => event.stopPropagation(),
      ref: (element: HTMLInputElement | HTMLSelectElement | null) => { control.current = element; }
    };
    return (
      <span className="contract-inline-field is-active" data-original={original} onContextMenu={props.onContextMenu}>
        {field === "gender" ? (
          <select {...props}><option>Homme</option><option>Femme</option></select>
        ) : field === "position" || field === "assignment" || field === "salaryNumber" || field === "address" ? (
          <CardAutocomplete key={field} value={field === "position" ? position : value} onChange={change} items={suggestions}
            inlineEdit={{
              original: edit.original, inputRef: props.ref,
              placement: field === "salaryNumber" ? "top" : "bottom",
              alternatives: field === "salaryNumber" ? alternatives.map(choice => ({
                id: choice.id, label: formatCurrency(choice.salaryNumber), sublabel: choice.label
              })) : correction ? [{ id: spellingChoiceId, label: correction }, ...alternatives] : alternatives
            }}
            onSelect={item => {
              if (field === "position" && item.id === spellingChoiceId) {
                correctedPosition.current = item.label;
                return;
              }
              const choice = field === "salaryNumber" ? alternatives.find(option => option.id === item.id) : item;
              if (choice && "salaryNumber" in choice && typeof choice.salaryNumber === "number") {
                if (field === "position") suggestedSalary.current = { before: draft.current.salaryNumber };
                put("position", choice.label);
                put("salaryNumber", formatCurrency(choice.salaryNumber));
                setDirty(Boolean(Object.keys(draft.current).length));
                setEdit({ ...edit, original: item.label, offset: item.label.length });
              }
            }}
            maxShortcuts={0}
            ariaLabel={labels[field]} className={props.className} disabled={props.disabled} hasError={Boolean(error)} />
        ) : (
          <input {...props} key={field} type={field === "phone" ? "tel" : "text"} autoComplete="off"
            onBeforeInput={field === "nif" || field === "ninu" ? event => prepareNifDigitOverwrite(event.currentTarget, event.data) : undefined} />
        )}
      </span>
    );
  }

  function cancel() {
    if (saving.current) return;
    draft.current = {};
    suggestedSalary.current = undefined;
    correctedPosition.current = undefined;
    setDirty(false);
    setError("");
    setEdit(null);
  }

  function leavePage() {
    if (saving.current || (dirty && !window.confirm(discardMessage))) return false;
    cancel();
    return true;
  }

  async function save() {
    if (!edit || !current || saving.current) return;
    const { contract } = edit;
    if (!dirty) { cancel(); return; }
    try {
      if (current.updatedAt !== contract.updatedAt || !sameImportContract(current, contract)) {
        throw new Error("Le contrat a changé. Rouvrez le champ pour le modifier.");
      }
      const { phone: rawPhone, ...fields } = draft.current;
      const changes = prepareCardUpdate(contract, fields, grid, correctedPosition.current);
      const nextPhone = rawPhone?.trim();
      saving.current = true;
      if (nextPhone !== undefined && nextPhone !== phone && edit.person) {
        const person = edit.person;
        if (changes) {
          // Send both edits in the same transaction when other fields changed.
          changes.applicant = { ...(changes.applicant ?? cardApplicant(contract)),
            phone: nextPhone || null, expectedUpdatedAt: person.updatedAt };
        } else {
          await updatePhone.mutateAsync({
            workspaceId: contract.workspaceId, oldNif: person.id, telephone: nextPhone || null,
            expectedIdentity: { nif: person.nif, ninu: person.ninu, phone: person.phone }
          });
        }
      }
      if (changes) await update.mutateAsync(changes);
      saving.current = false;
      cancel();
    } catch (exception) {
      saving.current = false;
      setError(exception instanceof Error ? exception.message : "Impossible de modifier le contrat.");
      if (exception instanceof CardFieldError) {
        if (exception.field === "address") showAddress(contract.id);
        focusField(contract, exception.field, -1);
      } else control.current?.focus();
    }
  }

  const actions = current && (
    <div className="contract-inline-actions">
      {error && <span role="alert">{error}</span>}
      <button type="button" disabled={pending} className="btn btn-outline" onClick={cancel}>Annuler</button>
      <button type="button" disabled={pending} className="btn btn-primary" onClick={save}>Valider</button>
    </div>
  );
  const guard = dirty ? <PendingEditGuard discard={cancel} /> : null;
  return { start, activeId: current?.id, preview, phone, input, actions, keyDown, guard, leavePage };
}
