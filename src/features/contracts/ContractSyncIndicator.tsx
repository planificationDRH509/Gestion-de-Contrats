import { commentText } from "../../lib/comments";
import { DiscardContractSyncButton } from "./DiscardContractSyncButton";
import { useEffect, useRef, useState } from "react";
import { FloatingOverlay } from "../../app/ui/FloatingOverlay";
import type { Contract, OutboxItem } from "../../data/types";
import { contractSyncInfo } from "../../data/local/outboxDependencies";
import { resolveOfflineConflict } from "../../data/local/resolveConflict";
import { formatContractStepError } from "../../lib/contractStepError";

const fieldLabels: Record<string, string> = { firstName: "Prénom", lastName: "Nom", gender: "Sexe", ninu: "NINU", address: "Adresse", phone: "Téléphone", position: "Poste", assignment: "Affectation", salaryNumber: "Salaire",
  salaryText: "Salaire en lettres", durationMonths: "Durée", dossierId: "Dossier", status: "Étape",
  commentaire: "Commentaire", nif: "NIF", applicantId: "Identification", name: "Nom", deletedAt: "Suppression" };

function fieldValue(field: string, value: unknown) {
  if (field === "commentaire" || field === "comment") return commentText(String(value ?? "")) || "—";
  return String(value ?? "—");
}

export function ContractSyncIndicator({ contract, pending, online, cloudEnabled, onRetry, showTooltip = true }: {
  contract: Contract; pending: OutboxItem[]; online: boolean; cloudEnabled: boolean; onRetry: () => Promise<void>;
  showTooltip?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLSpanElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, "local" | "remote">>({});
  const conflict = pending.find(item => item.workspaceId === contract.workspaceId && item.conflict && (item.payload.id === contract.id || item.payload.id === contract.dossierId ||
    item.type === "applicant.upsert" && (item.payload.id === contract.applicantId || item.payload.nif && item.payload.nif === contract.nif) ||
    (Array.isArray(item.payload.contractIds) && item.payload.contractIds.includes(contract.id))));
  useEffect(() => setChoices({}), [conflict?.id]);
  const info = contractSyncInfo(contract, pending, cloudEnabled);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !panelRef.current?.parentElement?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); triggerRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return <span className="contract-sync-indicator" onClick={(event) => event.stopPropagation()}>
    <button ref={triggerRef} type="button" className={`badge ${info.pending ? "warning" : "success"}`}
      aria-label={info.label} title={showTooltip ? `${info.label} — ${info.detail}` : undefined} aria-expanded={open}
      onClick={() => setOpen(!open)}>
      <span className="material-symbols-rounded" aria-hidden="true">{info.icon}</span>
    </button>
    {open && triggerRef.current && <FloatingOverlay anchor={triggerRef.current} className="contract-sync-details" role="status">
      <span ref={panelRef} style={{ display: "contents" }}>
      <strong>{info.label}</strong>
      <span>{info.detail}</span>
      {error && <span>{formatContractStepError(error)}</span>}
      {conflict?.conflict && <>
        {conflict.conflict.fields.map(field => <label key={field}>
          {fieldLabels[field] ?? field}
          <select value={choices[field] ?? ""} onChange={event => setChoices({ ...choices, [field]: event.target.value as "local" | "remote" })}>
            <option value="" disabled>Choisir</option>
            <option value="local">Appareil : {field === "deletedAt" ? "Supprimer" : fieldValue(field, conflict.payload[field])}</option>
            <option value="remote">Serveur : {field === "deletedAt" ? "Conserver" : fieldValue(field, conflict.conflict!.remote[field])}</option>
          </select>
        </label>)}
        <button type="button" className="btn btn-outline" disabled={busy || conflict.conflict.fields.some(field => !choices[field])}
          onClick={async () => {
            setBusy(true); setError(null);
            try { await resolveOfflineConflict(conflict.id, choices); setChoices({}); if (online) await onRetry(); }
            catch (cause) { setError(cause instanceof Error ? cause.message : "Résolution impossible."); }
            finally { setBusy(false); }
          }}>Appliquer</button>
      </>}
      {cloudEnabled && info.pending && <button type="button" className="btn btn-outline" disabled={!online || busy}
        onClick={async () => {
          setBusy(true); setError(null);
          try { await onRetry(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Synchronisation impossible."); }
          finally { setBusy(false); }
        }}>{busy ? "Synchronisation…" : online ? "Réessayer la synchronisation" : "En attente d’Internet"}</button>}
      {cloudEnabled && info.pending && <DiscardContractSyncButton contract={contract} pending={pending} online={online && !busy} />}
      <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>Fermer</button>
      </span>
    </FloatingOverlay>}
  </span>;
}
