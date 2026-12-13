import { useMemo, useState } from "react";
import { useAuth } from "../auth/auth";
import { useContractsList } from "../contracts/contractsApi";
import { getFiscalYearForDate } from "../../lib/contractFiscalYear";
import { formatFirstName, formatLastName } from "../../lib/format";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { indexListCandidates } from "./listNifSelection";
import { useContractLists, useListOperation } from "./listsApi";
import { listError, listName, type ContractList } from "./listModel";
import { ListIcon } from "./ListDialog";
import "./lists.css";

function useWaits(lists: ContractList[], workspaceId: string) {
  const contracts = useContractsList({ workspaceId, all: true, sort: "name_asc" }, {
    refetchInterval: import.meta.env.VITE_DATA_PROVIDER !== "supabase" ? 30_000 : false,
  });
  return useMemo(() => {
    const index = contracts.data && !contracts.isError && !contracts.isPlaceholderData
      ? indexListCandidates(contracts.data.items.filter(c => !c.deletedAt && c.workspaceId === workspaceId), lists) : null;
    return lists.flatMap(list => {
      const year = getFiscalYearForDate(new Date(list.createdAt));
      return (list.pendingNifs ?? []).map(nif => {
        const match = index?.checkNif(nif, year, list.durationMonths);
        const contract = list.sealedAt ? undefined : match?.contract;
        const reason = list.sealedAt && match?.contract ? "Contrat disponible, lot scellé"
          : match?.reason ?? (contracts.isError ? "Vérification impossible" : "Vérification en cours…");
        return { list, nif, year, contract, reason, key: JSON.stringify([list.id, nif, contract?.id]) };
      });
    });
  }, [lists, contracts.data, contracts.isError, contracts.isPlaceholderData, workspaceId]);
}

type Wait = ReturnType<typeof useWaits>[number];

function WaitRows({ rows, editable, showLot }: { rows: Wait[]; editable: boolean; showLot?: boolean }) {
  const operation = useListOperation();
  function resolve(row: Wait, accept: boolean) {
    if (!editable || operation.isPending || row.list.sealedAt || (accept && !row.contract)) return;
    operation.mutate({ action: "assign", listId: row.list.id, resolveNif: row.nif, onlyUnassigned: true,
      ...(accept && row.contract && { contractIds: [row.contract.id] }) });
  }
  return <>
    <ul className="lists-wait-rows">{rows.map(row => <li key={row.key}>
      <div><strong>{editable && row.contract ? `${formatFirstName(row.contract.firstName)} ${formatLastName(row.contract.lastName)}` : row.nif}</strong>
        {editable && row.contract && <span>{row.nif}</span>}
        {showLot ? <span>{listName(row.list)} · {row.list.visaNumber || row.list.id.slice(0, 8)} · {row.year} · {row.list.durationMonths} mois</span>
          : <span>{row.reason}</span>}
      </div>
      {editable && !row.list.sealedAt && <div className="lists-wait-actions">
        {row.contract && <button className="btn btn-primary" disabled={operation.isPending} onClick={() => resolve(row, true)}>Ajouter au lot</button>}
        <button className="btn btn-outline" disabled={operation.isPending} onClick={() => resolve(row, false)}>Retirer le NIF de l’attente</button>
      </div>}
    </li>)}</ul>
    {operation.error && <p className="lists-error" role="alert">{listError(operation.error)}</p>}
  </>;
}

export function PendingNifsInLot({ list, lists, editable }: { list: ContractList; lists: ContractList[]; editable: boolean }) {
  const waits = useWaits(lists, list.workspaceId);
  return <details className="lists-wait-panel"><summary>NIF en attente ({list.pendingNifs?.length})</summary>
    <WaitRows rows={waits.filter(row => row.list.id === list.id)} editable={editable} />
  </details>;
}

export function PendingNifNotifications() {
  const { user, can } = useAuth();
  const mobile = useIsMobileViewport();
  if (!user || mobile || !can("contracts.edit")) return null;
  return <WorkspaceWaits key={user.workspaceId + "/" + user.id} workspaceId={user.workspaceId} />;
}

function WorkspaceWaits({ workspaceId }: { workspaceId: string }) {
  const lists = useContractLists();
  if (lists.isError || !lists.data?.some(list => !list.sealedAt && list.pendingNifs?.length)) return null;
  return <AvailableWaits lists={lists.data} workspaceId={workspaceId} />;
}

function AvailableWaits({ lists, workspaceId }: { lists: ContractList[]; workspaceId: string }) {
  const rows = useWaits(lists, workspaceId);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const proposals = rows.filter(row => row.contract && !hidden.has(row.key));
  if (!proposals.length) return null;
  return <aside className="lists-wait-prompt no-print" aria-label="Contrats disponibles pour les lots">
    <header><strong role="status">Contrat{proposals.length > 1 ? "s disponibles" : " disponible"} pour un lot</strong>
      <button className="lists-icon-button" aria-label="Fermer les propositions" onClick={() => setHidden(
        previous => new Set([...previous, ...proposals.map(row => row.key)]))}><ListIcon name="close" /></button>
    </header>
    <WaitRows rows={proposals} editable showLot />
  </aside>;
}
