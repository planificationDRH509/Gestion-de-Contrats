import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Undo2 } from "lucide-react";
import { useAuth } from "../auth/auth";
import { useChangeContractsStatus } from "./contractsApi";
import "./printStatus.css";

const DELAY_SECONDS = 6;
type PrintChange = {
  workspaceId: string;
  contractIds: string[];
  status: "imprime" | "impression_partiel";
};
type PendingPrint = { id: number; change: PrintChange };

const SchedulePrintStatus = createContext<((change: PrintChange) => void) | null>(null);

export function useSchedulePrintStatus() {
  const schedule = useContext(SchedulePrintStatus);
  if (!schedule) throw new Error("PrintStatusProvider manquant");
  return schedule;
}

// Keep the cancellation window open across navigation within the same session.
export function PrintStatusProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingPrint[]>([]);
  const nextId = useRef(0);
  const schedule = useCallback((change: PrintChange) => {
    const item = { id: nextId.current++, change };
    setPending(items => [...items, item]);
  }, []);
  const dismiss = useCallback((item: PendingPrint) => {
    setPending(items => items.filter(other => other !== item));
  }, []);

  return (
    <SchedulePrintStatus.Provider value={schedule}>
      {children}
      {pending.length > 0 && (
        <div className="print-status-notices no-print">
          {pending.map(item => <PrintStatusNotice key={item.id} item={item} dismiss={dismiss} />)}
        </div>
      )}
    </SchedulePrintStatus.Provider>
  );
}

function PrintStatusNotice({ item, dismiss }: { item: PendingPrint; dismiss: (item: PendingPrint) => void }) {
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
      <button type="button" className="btn btn-primary" onClick={() => dismiss(item)}>
        <Undo2 size={19} aria-hidden="true" /> Annuler
      </button>
    </div>
  );
}
