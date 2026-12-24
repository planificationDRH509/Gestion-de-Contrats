import { Check, Pencil, Printer, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Contract } from "../../data/types";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { useAuth } from "../auth/auth";
import { useAppUsers } from "../auth/usersApi";
import { getContractStatusLabel } from "./ContractCardSummary";
import { ContractDocument } from "./ContractDocument";
import { useContractPrint } from "./useContractPrint";
import { PrintStepUndo } from "./PrintStepUndo";
import "./duplicateContract.css";

function QuickPrintButton({ contract, busy }: { contract: Contract; busy: boolean }) {
  const [printing, setPrinting] = useState<Contract | null>(null);
  const stack = useRef<HTMLDivElement>(null);
  const { documentsReady, recordPrint, printStep } = useContractPrint([printing ?? contract]);

  useLayoutEffect(() => {
    if (!printing) return;
    const finish = () => {
      setPrinting(null);
      recordPrint();
    };
    window.addEventListener("afterprint", finish, { once: true });
    return () => window.removeEventListener("afterprint", finish);
  }, [printing, recordPrint]);

  function print() {
    // Mount only this saved contract outside the form and the scrollable sheet.
    flushSync(() => setPrinting(contract));
    if (stack.current?.querySelector(".contract-document")) window.print();
    else setPrinting(null);
  }

  return <>
    <PrintStepUndo {...printStep} />
    <button type="button" className="btn btn-outline" disabled={busy || !!printing || printStep.isPending || !documentsReady} onClick={print}>
      <Printer size={15} aria-hidden />Imprimer
    </button>
    {printing && createPortal(
      <div ref={stack} className="print-stack existing-contract-print" aria-hidden="true">
        <ContractDocument contract={printing} />
      </div>, document.body
    )}
  </>;
}

export function ExistingContractActions({ contract, editing, busy, onEdit, onCancel, onSave }: {
  contract: Contract;
  editing: boolean;
  busy: boolean;
  onEdit?: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const { user, can } = useAuth();
  const isMobile = useIsMobileViewport();
  const { data: users } = useAppUsers();
  const author = users?.find(item => item.id === contract.createdBy)?.fullName
    || (user?.id === contract.createdBy ? user?.name : null);

  return <div className="existing-entry-actions print-stack">
    <div className="existing-entry-meta" role="status">
      <strong>{editing ? "Modification" : "Contrat existant"}</strong>
      <span className="badge">{getContractStatusLabel(contract.status)}</span>
      <span>Saisi par {author || "Utilisateur inconnu"}</span>
    </div>
    {!editing && !isMobile && can("contracts.print") && <QuickPrintButton key={contract.id} contract={contract} busy={busy} />}
    {editing ? <>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={onSave}>
        <Check size={15} aria-hidden />Enregistrer les modifications
      </button>
      <button type="button" className="btn btn-outline" disabled={busy} onClick={onCancel}>
        <X size={15} aria-hidden />Annuler
      </button>
    </> : onEdit && <button type="button" className="btn btn-primary" disabled={busy} onClick={onEdit}>
      <Pencil size={15} aria-hidden />Modifier l’existant
    </button>}
  </div>;
}
