import { useState } from "react";
import type { Contract } from "../../data/types";
import { documentAlertLabels, type DocumentAlert } from "../../lib/contractDocumentAlerts";
import { ListDialog } from "../lists/ListDialog";
import "../lists/lists.css";
import "./contractAlerts.css";
import { useUpdateContract } from "./contractsApi";

const documents = ["Matricule fiscal", "Carte d’identification nationale", "CV", "Déclaration définitive d’impôt"];
type AlertRow = { document: string; status: DocumentAlert["status"] | "" };

export function alertsMenuLabel(count = 0) {
  return count ? `Alertes (${count})` : "Alertes";
}

export function ContractAlertsDialog({ initial = [], name, onClose, onSave }: {
  initial?: DocumentAlert[];
  name?: string;
  onClose: () => void;
  onSave: (alerts: DocumentAlert[]) => void | Promise<unknown>;
}) {
  const [rows, setRows] = useState<AlertRow[]>(() => [
    ...documents.map(document => initial.find(alert => alert.document === document) ?? { document, status: "" as const }),
    ...initial.filter(alert => !documents.includes(alert.document))
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function edit(index: number, patch: Partial<AlertRow>) {
    setError("");
    setRows(previous => previous.map((row, i) => i === index ? { ...row, ...patch } : row));
  }
  async function save() {
    const alerts = rows.flatMap(({ document, status }) => status ? [{ document: document.trim(), status }] : []);
    if (alerts.some(alert => !alert.document)) return setError("Indiquez le nom de la pièce.");
    const names = alerts.map(alert => alert.document.toLocaleLowerCase("fr"));
    if (new Set(names).size !== names.length) return setError("Une pièce ne peut avoir qu’une seule alerte.");
    if (alerts.length === initial.length && alerts.every(alert =>
      initial.some(previous => previous.document === alert.document && previous.status === alert.status))) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      await onSave(alerts);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer les alertes.");
      setBusy(false);
    }
  }
  return <ListDialog title={name ? `Alertes · ${name}` : "Alertes"} onClose={onClose} busy={busy}>
    <div className="lists-dialog-body document-alerts-body">
      {rows.map((row, index) => <div className="document-alert-row" key={index}>
        {index < documents.length ? <label htmlFor={`alert-status-${index}`}>{row.document}</label> :
          <input className="input" aria-label={`Nom de la pièce ${index + 1}`} placeholder="Nom de la pièce"
            disabled={busy} value={row.document} onChange={event => edit(index, { document: event.target.value })} />}
        <select id={`alert-status-${index}`} className="input" aria-label={row.document || "État de la pièce"}
          disabled={busy} value={row.status} onChange={event => edit(index, { status: event.target.value as AlertRow["status"] })}>
          <option value="">Aucune alerte</option>
          <option value="missing">{documentAlertLabels.missing}</option>
          <option value="illegible">{documentAlertLabels.illegible}</option>
        </select>
      </div>)}
      <button type="button" className="btn btn-outline" disabled={busy}
        onClick={() => setRows([...rows, { document: "", status: "missing" }])}>Ajouter une pièce</button>
      {error && <p role="alert" className="lists-error">{error}</p>}
    </div>
    <footer className="lists-dialog-footer">
      <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Annuler</button>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>Enregistrer</button>
    </footer>
  </ListDialog>;
}

export function SavedContractAlertsDialog({ contract, readOnly = false, onClose }: { contract: Contract; readOnly?: boolean; onClose: () => void }) {
  const update = useUpdateContract();
  const name = `${contract.firstName} ${contract.lastName}`.trim();
  if (readOnly) return <ListDialog title={`Alertes · ${name}`} onClose={onClose}>
    <div className="lists-dialog-body document-alerts-body">
      {contract.documentAlerts?.map(alert => <div className="document-alert-row" key={alert.document}>
        <strong>{alert.document}</strong><span>{documentAlertLabels[alert.status]}</span>
      </div>)}
    </div>
  </ListDialog>;
  return <ContractAlertsDialog initial={contract.documentAlerts} name={name}
    onClose={onClose} onSave={documentAlerts => update.mutateAsync({
      id: contract.id, workspaceId: contract.workspaceId, expected: contract, documentAlerts
    })} />;
}
