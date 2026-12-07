import { useState } from "react";
import type { Contract } from "../../data/types";
import { documentAlertLabels, identifierAlertLabels, type DocumentAlert, type IdentifierAlert } from "../../lib/contractDocumentAlerts";
import { ListDialog } from "../lists/ListDialog";
import "../lists/lists.css";
import "./contractAlerts.css";
import { useUpdateContract } from "./contractsApi";

const documents: { name: string; identifiers?: IdentifierAlert[] }[] = [
  { name: "Matricule fiscal", identifiers: ["nif_invalid", "nif_name_mismatch"] },
  { name: "Carte d’identification nationale", identifiers: ["ninu_invalid", "ninu_name_mismatch"] },
  { name: "CV" },
  { name: "Déclaration définitive d’impôt" },
  { name: "Termes de référence" },
  { name: "Permis de conduite" },
  { name: "Diplôme" },
  { name: "Licence" }
];
type AlertRow = { document: string; status: DocumentAlert["status"] | "" };

export function alertsMenuLabel(count = 0) {
  return count ? `Alertes (${count})` : "Alertes";
}

export function ContractAlertsDialog({ initial = [], initialIdentifiers = [], name, onClose, onSave }: {
  initial?: DocumentAlert[];
  initialIdentifiers?: IdentifierAlert[];
  name?: string;
  onClose: () => void;
  onSave: (alerts: DocumentAlert[], identifiers: IdentifierAlert[]) => void | Promise<unknown>;
}) {
  const [rows, setRows] = useState<AlertRow[]>(() => [
    ...documents.map(({ name: document }) => initial.find(alert => alert.document === document) ?? { document, status: "" as const }),
    ...initial.filter(alert => !documents.some(doc => doc.name === alert.document))
  ]);
  const [identifiers, setIdentifiers] = useState(initialIdentifiers);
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
    const identifiersUnchanged = identifiers.length === initialIdentifiers.length && identifiers.every(code => initialIdentifiers.includes(code));
    if (identifiersUnchanged && alerts.length === initial.length && alerts.every(alert =>
      initial.some(previous => previous.document === alert.document && previous.status === alert.status))) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      await onSave(alerts, identifiers);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer les alertes.");
      setBusy(false);
    }
  }
  return <ListDialog title={name ? `Alertes · ${name}` : "Alertes"} onClose={onClose} busy={busy}>
    <div className="lists-dialog-body document-alerts-body">
      {rows.map((row, index) => <div key={index}>
        <div className="document-alert-row">
          {index < documents.length ? <label htmlFor={`alert-status-${index}`}>{row.document}</label> :
            <input className="input" aria-label={`Nom de la pièce ${index + 1}`} placeholder="Nom de la pièce"
              disabled={busy} value={row.document} onChange={event => edit(index, { document: event.target.value })} />}
          <select id={`alert-status-${index}`} className="input" aria-label={row.document || "État de la pièce"}
            disabled={busy} value={row.status} onChange={event => edit(index, { status: event.target.value as AlertRow["status"] })}>
            <option value="">Aucune alerte</option>
            <option value="missing">{documentAlertLabels.missing}</option>
            <option value="illegible">{documentAlertLabels.illegible}</option>
          </select>
        </div>
        {documents[index]?.identifiers && <div className="identifier-alert-options" role="group" aria-label={`Signalements du numéro · ${row.document}`}>
          {documents[index].identifiers.map(code => <label key={code}>
            <input type="checkbox" checked={identifiers.includes(code)} disabled={busy}
              onChange={event => {
                const checked = event.currentTarget.checked;
                setIdentifiers(current => checked ? [...current, code] : current.filter(item => item !== code));
              }} />
            {identifierAlertLabels[code]}
          </label>)}
        </div>}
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
      {documents.filter(doc => doc.identifiers).map(doc => {
        const active = doc.identifiers?.filter(code => contract.identifierAlerts?.includes(code)) ?? [];
        return active.length > 0 && <div className="document-alert-row" key={doc.name}>
          <strong>{doc.name}</strong><span>{active.map(code => identifierAlertLabels[code]).join(" · ")}</span>
        </div>;
      })}
      {contract.documentAlerts?.map(alert => <div className="document-alert-row" key={alert.document}>
        <strong>{alert.document}</strong><span>{documentAlertLabels[alert.status]}</span>
      </div>)}
    </div>
  </ListDialog>;
  return <ContractAlertsDialog initial={contract.documentAlerts} initialIdentifiers={contract.identifierAlerts} name={name}
    onClose={onClose} onSave={(documentAlerts, identifierAlerts) => update.mutateAsync({
      id: contract.id, workspaceId: contract.workspaceId, expected: contract, documentAlerts, identifierAlerts
    })} />;
}
