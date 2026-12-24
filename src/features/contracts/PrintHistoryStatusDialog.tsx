import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { ContractStatus } from "../../data/types";
import type { PrintHistoryEntry } from "../../lib/printHistory";
import { useAuth } from "../auth/auth";
import { ListDialog } from "../lists/ListDialog";
import "../lists/lists.css";
import { getContractStatusLabel, STATUS_MENU_OPTIONS, statusBadges } from "./ContractCardSummary";
import { useChangeContractsStatus } from "./contractsApi";

type HistorySteps = {
  entries: PrintHistoryEntry[];
  steps: ReadonlyMap<string, ContractStatus>;
};

export function isEditableStep(status: ContractStatus | undefined) {
  return Boolean(status && status !== "liste");
}

export function HistoryStep({ entries, steps, label, loading, onChange }: HistorySteps & {
  label: string;
  loading: boolean;
  onChange?: () => void;
}) {
  const first = steps.get(entries[0].contractId);
  const mixed = entries.some(entry => steps.get(entry.contractId) !== first);
  const step = mixed ? undefined : first;
  if (!mixed && !step) {
    return <span className="history-step">{loading && !entries[0].contractId.startsWith("manual-") ? "…" : "—"}</span>;
  }
  const text = step ? getContractStatusLabel(step) : "Mixte";
  const className = `history-step badge contract-step ${step ? statusBadges[step]?.className ?? "" : ""}`;
  return onChange ? (
    <button type="button" className={className} aria-haspopup="dialog"
      aria-label={`Changer l’étape pour ${label} (${text})`} onClick={onChange}>
      {text}<ChevronDown size={14} aria-hidden="true" />
    </button>
  ) : <span className={className}>{text}</span>;
}

export function PrintHistoryStatusDialog({ entries, steps, ready, initialMatch, onClose, onSaved }: HistorySteps & {
  ready: boolean;
  initialMatch: (entry: PrintHistoryEntry) => boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { user, can } = useAuth();
  const changeStatus = useChangeContractsStatus();
  const eligible = entries.filter(entry => isEditableStep(steps.get(entry.contractId)));
  const [checked, setChecked] = useState(() => new Set(eligible.filter(initialMatch).map(entry => entry.contractId)));
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const selected = eligible.filter(entry => checked.has(entry.contractId));
  const status = STATUS_MENU_OPTIONS.find(option => option.id === target)?.id;
  const changes = selected.filter(entry => steps.get(entry.contractId) !== status);
  const busy = changeStatus.isPending;
  const multiple = entries.length > 1;

  async function save() {
    if (!ready || !user?.workspaceId || !can("contracts.change_status") || busy || !status || !changes.length) return;
    setError("");
    try {
      const updated = await changeStatus.mutateAsync({
        workspaceId: user.workspaceId, contractIds: changes.map(entry => entry.contractId), status
      });
      if (updated !== changes.length) {
        setError(`Mise à jour incomplète (${updated}/${changes.length}). Vérifiez la sélection.`);
        return;
      }
      onSaved(`${updated} ${updated === 1 ? "contrat passé" : "contrats passés"} à l’étape « ${getContractStatusLabel(status)} ».`);
    } catch {
      setError("Impossible de modifier l’étape des contrats sélectionnés.");
    }
  }

  return <ListDialog title="Changer l’étape" busy={busy} onClose={onClose}>
    <div className="lists-dialog-body history-step-body">
      {multiple && <label className="lists-add-select-all">
        <input type="checkbox" disabled={busy || !eligible.length}
          ref={input => { if (input) input.indeterminate = selected.length > 0 && selected.length < eligible.length; }}
          checked={eligible.length > 0 && selected.length === eligible.length}
          onChange={event => setChecked(new Set(event.target.checked ? eligible.map(entry => entry.contractId) : []))} />
        Tout sélectionner
        <span>{selected.length} / {eligible.length}</span>
      </label>}
      <div className="lists-candidates">
        {entries.map(entry => {
          const step = steps.get(entry.contractId);
          const name = `${entry.firstName} ${entry.lastName}`.trim() || entry.nif || entry.ninu || "—";
          const disabled = !isEditableStep(step);
          return <label className="lists-candidate" key={entry.contractId}>
            {multiple && <input type="checkbox" aria-label={name} disabled={busy || disabled}
              checked={!disabled && checked.has(entry.contractId)}
              onChange={event => {
                const next = new Set(checked);
                if (event.target.checked) next.add(entry.contractId);
                else next.delete(entry.contractId);
                setChecked(next);
              }} />}
            <span><strong>{name}</strong><small>{[entry.nif || entry.ninu, entry.position].filter(Boolean).join(" · ")}</small></span>
            <b className={`badge contract-step ${step ? statusBadges[step]?.className ?? "" : ""}`}>{step ? getContractStatusLabel(step) : "Indisponible"}</b>
          </label>;
        })}
      </div>
      <select className="select" aria-label="Nouvelle étape" data-autofocus disabled={busy} value={target}
        onChange={event => { setTarget(event.target.value); setError(""); }}>
        <option value="" disabled>Nouvelle étape</option>
        {STATUS_MENU_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
      {(!ready || error) && <p className="lists-error" role="alert">{!ready ? "Étapes indisponibles." : error}</p>}
    </div>
    <footer className="lists-dialog-footer">
      <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Annuler</button>
      <button type="button" className="btn btn-primary" disabled={busy || !ready || !status || !changes.length}
        onClick={() => void save()}>{busy ? "Enregistrement…" : multiple ? `Appliquer (${changes.length})` : "Appliquer"}</button>
    </footer>
  </ListDialog>;
}
