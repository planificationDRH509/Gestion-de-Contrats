import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Layers, Plus } from "lucide-react";
import { useAuth } from "../auth/auth";
import { useContractsByIds } from "../contracts/contractsApi";
import { useContractLists, useListOperation } from "./listsApi";
import { listError, listName, listTotals } from "./listModel";
import { formatCurrency } from "../../lib/format";
import { paletteColorForId } from "../../lib/dossier";
import "../contracts/filingChoices.css";

type Props = {
  contractIds: string[];
  initialMode?: "assign" | "create";
  onClose: () => void;
  onAssigned?: () => void;
};
export function ListAssignmentDialog({ contractIds, initialMode = "assign", onClose, onAssigned }: Props) {
  const { user } = useAuth();
  const listsQuery = useContractLists();
  const contractsQuery = useContractsByIds(contractIds, user?.workspaceId ?? "");
  const operation = useListOperation();
  const [mode, setMode] = useState(initialMode);
  const [target, setTarget] = useState("__choose__");
  const [visa, setVisa] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const lists = listsQuery.data ?? [];
  const contracts = contractsQuery.data ?? [];
  const selectionUnavailable = !contractsQuery.isPending && !contractsQuery.isError
    && (contractIds.length === 0 || contracts.length !== contractIds.length);
  const sourceSealed = lists.some(l => l.sealedAt && l.members.some(m => contractIds.includes(m.id)));
  const ready = !listsQuery.isPending && !contractsQuery.isPending && !listsQuery.isError && !contractsQuery.isError
    && contractIds.length > 0 && contracts.length === contractIds.length;
  const duration = contracts[0]?.durationMonths ?? 0;
  const sameDuration = contracts.length > 0 && contracts.every(c => c.durationMonths === duration);
  const compatible = lists.filter(l => !l.sealedAt && sameDuration && l.durationMonths === duration);
  const preview = { id: "preview", workspaceId: user?.workspaceId ?? "", durationMonths: duration,
    visaNumber: visa, sealedAt: null, version: 1, createdAt: "", history: [],
    members: contracts.map(c => ({ ...c, nif: c.nif ?? "" })) };
  const validDestination = mode === "create" ? sameDuration
    : target === "" || compatible.some(l => l.id === target);
  const canSubmit = ready && !sourceSealed && validDestination && !operation.isPending;
  return <dialog ref={dialog} className="list-dialog" aria-labelledby="list-assignment-title"
    onCancel={e => { e.preventDefault(); if (!operation.isPending) onClose(); }}>
    <form onSubmit={async e => {
      e.preventDefault();
      if (!canSubmit) return;
      try {
        await operation.mutateAsync(mode === "create"
          ? { action: "create", durationMonths: duration, visaNumber: visa.trim(), contractIds }
          : { action: "assign", listId: target || null, contractIds });
        onAssigned?.();
        onClose();
      } catch { /* displayed below */ }
    }}>
      <h2 id="list-assignment-title">{mode === "create" ? "Créer un lot avec la sélection" : "Attribuer la sélection à un lot"}</h2>
      <p className="list-assignment-summary">
        <strong>{contractIds.length} {contractIds.length === 1 ? "contrat sélectionné" : "contrats sélectionnés"}</strong>
        {ready && sameDuration && <span>{duration} mois</span>}
      </p>
      <div className="list-dialog-modes" role="group" aria-label="Action sur le lot">
        <button type="button" aria-pressed={mode === "assign"} disabled={operation.isPending} onClick={() => { setMode("assign"); operation.reset(); }}>
          <Layers size={16} aria-hidden="true" />Lot existant
        </button>
        <button type="button" aria-pressed={mode === "create"} disabled={operation.isPending} onClick={() => { setMode("create"); operation.reset(); }}>
          <Plus size={16} aria-hidden="true" />Nouveau lot
        </button>
      </div>
      {!ready && !selectionUnavailable && !listsQuery.error && !contractsQuery.error && <p role="status">Vérification des contrats sélectionnés…</p>}
      {selectionUnavailable && <p role="alert" className="list-error">Certains contrats sélectionnés ne sont plus disponibles. Fermez cette fenêtre et actualisez la sélection.</p>}
      {sourceSealed && <p className="list-notice">Un contrat appartient à un lot scellé. Un administrateur doit d’abord le rouvrir depuis la page Lots.</p>}
      {ready && !sameDuration && <p className="list-notice">La sélection contient des durées différentes. Sélectionnez des contrats de même durée pour les regrouper dans un lot.</p>}
      {mode === "create" ? <>
        {ready && sameDuration && <div className="list-create-preview"><span>Nom automatique du lot</span><strong>{listName(preview)}</strong><small>{formatCurrency(listTotals(preview).total)} HTG sur {duration} mois</small></div>}
        <label className="list-field"><span>Numéro de visa <small>facultatif</small></span><input className="input" maxLength={120} value={visa} onChange={e => setVisa(e.target.value)} disabled={!ready || sourceSealed || operation.isPending} placeholder="Ex. VISA-2026-001" /></label>
        <p className="helper-text">Le nouveau lot restera en préparation. Chaque contrat appartient à un seul lot. Les contrats déjà attribués seront déplacés depuis leurs lots actuels.</p>
      </> : <>
        <label className="list-field">Lot de destination
          <select className="select filing-select lot-select" value={target} onChange={e => setTarget(e.target.value)} disabled={!ready || sourceSealed || operation.isPending}>
            <option value="__choose__" disabled>Choisir une destination…</option>
            <option value="">Sans lot — retirer du lot actuel</option>
            {compatible.map(lot => {
              const name = listName(lot);
              const detail = `${lot.durationMonths} mois · ${lot.visaNumber ? `Visa ${lot.visaNumber}` : lot.id.slice(0, 8)}`;
              return <option key={lot.id} value={lot.id} label={`${name}\n${detail}`}
                style={{ "--choice-color": paletteColorForId(lot.id) } as CSSProperties}>{name} · {detail}</option>;
            })}
          </select>
        </label>
        <p className="helper-text">Seuls les lots ouverts de même durée sont proposés. Chaque contrat appartient à un seul lot. Le déplacement remplace l’appartenance actuelle.</p>
        {!compatible.length && ready && sameDuration && !sourceSealed && <p>Aucun lot compatible. <button type="button" className="list-inline-action" onClick={() => setMode("create")}>Créer un lot avec cette sélection</button></p>}
      </>}
      {(listsQuery.error || contractsQuery.error || operation.error) && <p role="alert" className="list-error">{listError(operation.error ?? listsQuery.error ?? contractsQuery.error)}</p>}
      <div className="list-actions">
        <button type="button" className="btn btn-outline" onClick={onClose} disabled={operation.isPending}>Annuler</button>
        <button className="btn btn-primary" disabled={!canSubmit}>{operation.isPending ? "Enregistrement…" : mode === "create" ? "Créer et attribuer" : target === "" ? "Retirer du lot" : "Attribuer au lot"}</button>
      </div>
    </form>
  </dialog>;
}
