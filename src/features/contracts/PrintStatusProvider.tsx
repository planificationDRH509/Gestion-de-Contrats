import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Printer, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/auth";
import type { ContractPageSelection } from "./ContractDocument";
import { useChangeContractsStatus } from "./contractsApi";
import "./printStatus.css";

export type PrintOptions = { pageSelection: ContractPageSelection; forceLegacyDraft: boolean };
type PrintedBatch = { contractIds: string[]; options: PrintOptions };
type PrintStatus = "imprime" | "impression_partiel";

const OfferPrintResume = createContext<((batch: PrintedBatch) => void) | null>(null);

// Only the resume shortcut survives navigation within the session.
export function PrintStatusProvider({ children }: { children: ReactNode }) {
  const [cancelled, setCancelled] = useState<PrintedBatch | null>(null);
  return (
    <OfferPrintResume.Provider value={setCancelled}>
      {children}
      {cancelled && <ResumePrintButton item={cancelled} close={() => setCancelled(null)} />}
    </OfferPrintResume.Provider>
  );
}

export function usePrintStatus() {
  const offerResume = useContext(OfferPrintResume);
  const { user, can } = useAuth();
  const { mutate } = useChangeContractsStatus();
  const pending = useRef<{ latest: PrintedBatch; statuses: Map<string, PrintStatus> } | null>(null);
  if (!offerResume) throw new Error("PrintStatusProvider manquant");

  const trackPrint = useCallback((batch: PrintedBatch, status: PrintStatus) => {
    // A contract may be printed more than once before leaving the preview.
    const statuses = pending.current?.statuses ?? new Map<string, PrintStatus>();
    for (const id of batch.contractIds) statuses.set(id, status);
    pending.current = { latest: batch, statuses };
  }, []);

  const confirmPrintStatus = useCallback(() => {
    const print = pending.current;
    pending.current = null;
    if (!print || !user?.workspaceId || !can("contracts.change_status")) return;

    const full: string[] = [];
    const partial: string[] = [];
    for (const [id, status] of print.statuses) {
      (status === "imprime" ? full : partial).push(id);
    }
    const count = print.statuses.size;
    const question = full.length && partial.length
      ? `Changer l’étape des ${count} contrats ?\n\nImprimé (${full.length})\nImpression partielle (${partial.length})`
      : `Passer ${count === 1 ? "ce contrat" : `ces ${count} contrats`} à l’étape « ${full.length ? "Imprimé" : "Impression partielle"} » ?`;
    if (!window.confirm(question)) {
      offerResume(print.latest);
      return;
    }
    const workspaceId = user.workspaceId;
    if (full.length) mutate({ workspaceId, contractIds: full, status: "imprime" });
    if (partial.length) mutate({ workspaceId, contractIds: partial, status: "impression_partiel" });
  }, [user, can, mutate, offerResume]);

  return { trackPrint, hasPendingPrint: () => pending.current !== null, confirmPrintStatus };
}

function ResumePrintButton({ item, close }: { item: PrintedBatch; close: () => void }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { can } = useAuth();
  if (!can("contracts.print")) return null;

  function resume() {
    navigate(`/app/contrats/print?ids=${item.contractIds.join(",")}`, {
      replace: pathname.endsWith("/contrats/print"),
      state: { resumePrint: item.options }
    });
    close();
  }

  return (
    <div className="print-resume-fab no-print">
      <button type="button" aria-label="Revenir à l’impression" onClick={resume}>
        <Printer size={26} aria-hidden="true" />
      </button>
      <button type="button" aria-label="Retirer le raccourci d’impression" onClick={close}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
