import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Printer, Undo2, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/auth";
import type { ContractPageSelection } from "./ContractDocument";
import { useChangeContractsStatus } from "./contractsApi";
import "./printStatus.css";

const DELAY_SECONDS = 9;
type PrintChange = {
  workspaceId: string;
  contractIds: string[];
  status: "imprime" | "impression_partiel";
};
export type PrintOptions = { pageSelection: ContractPageSelection; forceLegacyDraft: boolean };
type PendingPrint = { id: number; change: PrintChange; options: PrintOptions };

const SchedulePrintStatus = createContext<((change: PrintChange, options: PrintOptions) => void) | null>(null);

export function useSchedulePrintStatus() {
  const schedule = useContext(SchedulePrintStatus);
  if (!schedule) throw new Error("PrintStatusProvider manquant");
  return schedule;
}

// Keep the cancellation window open across navigation within the same session.
export function PrintStatusProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingPrint[]>([]);
  const [cancelled, setCancelled] = useState<PendingPrint | null>(null);
  const nextId = useRef(0);
  const schedule = useCallback((change: PrintChange, options: PrintOptions) => {
    const item = { id: nextId.current++, change, options };
    setPending(items => [...items, item]);
  }, []);
  const dismiss = useCallback((item: PendingPrint) => {
    setPending(items => items.filter(other => other !== item));
  }, []);
  function cancel(item: PendingPrint) {
    dismiss(item);
    setCancelled(item);
  }

  return (
    <SchedulePrintStatus.Provider value={schedule}>
      {children}
      {pending.length > 0 && (
        <div className="print-status-notices no-print">
          {pending.map(item => <PrintStatusNotice key={item.id} item={item} dismiss={dismiss} cancel={cancel} />)}
        </div>
      )}
      {cancelled && <ResumePrintButton item={cancelled} close={() => setCancelled(null)} />}
    </SchedulePrintStatus.Provider>
  );
}

function ResumePrintButton({ item, close }: { item: PendingPrint; close: () => void }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { can } = useAuth();
  if (!can("contracts.print")) return null;

  function resume() {
    navigate(`/app/contrats/print?ids=${item.change.contractIds.join(",")}`, {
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

function PrintStatusNotice({ item, dismiss, cancel }: {
  item: PendingPrint;
  dismiss: (item: PendingPrint) => void;
  cancel: (item: PendingPrint) => void;
}) {
  const { can } = useAuth();
  const allowed = can("contracts.change_status");
  const { mutate } = useChangeContractsStatus();
  const [seconds, setSeconds] = useState(DELAY_SECONDS);
  const count = item.change.contractIds.length;

  useLayoutEffect(() => {
    if (!allowed) {
      dismiss(item);
      return;
    }
    const deadline = Date.now() + DELAY_SECONDS * 1000;
    const countdown = window.setInterval(() => {
      setSeconds(Math.max(1, Math.ceil((deadline - Date.now()) / 1000)));
    }, 1000);
    const commit = window.setTimeout(() => {
      dismiss(item);
      mutate(item.change);
    }, DELAY_SECONDS * 1000);
    return () => {
      window.clearInterval(countdown);
      window.clearTimeout(commit);
    };
  }, [allowed, dismiss, item, mutate]);

  return (
    <div className="print-status-notice">
      <span className="print-status-time" role="timer">{seconds} s</span>
      <span role="status">
        {count} {count === 1 ? "contrat" : "contrats"} → <strong>{item.change.status === "imprime" ? "Imprimé" : "Impression partielle"}</strong>
      </span>
      <button type="button" className="btn btn-primary" onClick={() => cancel(item)}>
        <Undo2 size={19} aria-hidden="true" /> Annuler
      </button>
    </div>
  );
}
