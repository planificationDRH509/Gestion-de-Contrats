import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { Contract, ContractAuditEntry } from "../../data/types";
import { ACTION_LABELS, describeChanges, displayActorName } from "../audit/auditDisplay";
import { useAuth } from "../auth/auth";
import { contractPhoneQuery } from "../identification/identificationApi";
import { ListDialog } from "../lists/ListDialog";
import type { useContractCardEdit } from "./ContractCardEdit";
import "./contractCardDetails.css";

type DetailsProps = {
  contract: Contract;
  edit: ReturnType<typeof useContractCardEdit> | null;
  userMap: Record<string, string>;
  getDossierLabel: (id: string) => string;
};

function HistoryDialog({ contract, entries, userMap, getDossierLabel, onClose }: Omit<DetailsProps, "edit"> & {
  entries: ContractAuditEntry[];
  onClose: () => void;
}) {
  const { user } = useAuth();
  const names = new Map(Object.entries(userMap));
  if (user) names.set(user.id, user.name);
  return createPortal(
    <ListDialog title="Historique des modifications" onClose={onClose}>
      <div className="contract-history">
        <strong>{contract.firstName} {contract.lastName}</strong>
        <ol>
          {entries.map(entry => (
            <li key={entry.id}>
              <div>
                <strong>{displayActorName(entry.actor, names)}</strong>
                <time dateTime={entry.at}>{new Date(entry.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</time>
              </div>
              {entry.changes.length
                ? entry.changes.map((change, index) => <p key={index}>{describeChanges([change], getDossierLabel)}</p>)
                : <p>{ACTION_LABELS[entry.action] ?? "Modification"}</p>}
            </li>
          ))}
        </ol>
      </div>
    </ListDialog>, document.body
  );
}

export function ContractCardDetails({ contract, edit, userMap, getDossierLabel }: DetailsProps) {
  const { can } = useAuth();
  const [historyOpen, setHistoryOpen] = useState(false);
  const canSeePhone = can("contracts.edit");
  const { data } = useQuery({
    ...contractPhoneQuery(contract),
    enabled: !!(contract.applicantId || contract.nif) && canSeePhone
  });
  const phone = edit?.phone ?? data?.phone?.trim();
  const entries = can("audit.view") && contract.auditHistory?.entries?.length
    ? [...contract.auditHistory.entries].reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    : [];
  const latest = entries[0];

  return <div className="contracts-meta">
    <div>
      <span className="meta-label">Adresse</span>
      <span data-contract-field="address">{edit?.input("address") ?? (contract.address || "—")}</span>
    </div>
    {canSeePhone && data && <div className="contract-detail-phone">
      <span className="meta-label">Tél.</span>
      <span data-contract-field="phone">{edit?.input("phone") ?? (phone || "—")}</span>
    </div>}
    <div>
      <span className="meta-label">Saisie</span>
      <time dateTime={contract.createdAt}>{new Date(contract.createdAt).toLocaleDateString("fr-FR")}</time>
    </div>
    {contract.createdBy && <div>
      <span className="meta-label">Saisi par</span>
      <span>{userMap[contract.createdBy] || "Utilisateur inconnu"}</span>
    </div>}
    {latest && <button type="button" className="contract-detail-history" aria-haspopup="dialog"
      aria-label={`Historique des modifications (${entries.length})`} onClick={() => setHistoryOpen(true)}>
      <span><History size={15} aria-hidden />{entries.length}</span>
      <span className="contract-last-change">{latest.changes.length
        ? describeChanges(latest.changes, getDossierLabel)
        : ACTION_LABELS[latest.action] ?? "Modification"}</span>
    </button>}
    {historyOpen && latest && <HistoryDialog contract={contract} entries={entries}
      userMap={userMap} getDossierLabel={getDossierLabel} onClose={() => setHistoryOpen(false)} />}
  </div>;
}
