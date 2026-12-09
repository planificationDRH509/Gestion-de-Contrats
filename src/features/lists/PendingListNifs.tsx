import { useMemo, useState } from "react";
import { useAuth } from "../auth/auth";
import { useContractsList } from "../contracts/contractsApi";
import { getContractFiscalYear, getFiscalYearForDate } from "../../lib/contractFiscalYear";
import { formatFirstName, formatLastName } from "../../lib/format";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { indexListContracts } from "./listNifSelection";
import { useContractLists, useListOperation } from "./listsApi";
import { listError, listName, type ContractList } from "./listModel";
import { ListIcon } from "./ListDialog";
import "./lists.css";

function useWaits(lists: ContractList[], workspaceId: string, enabled: boolean) {
  const waiting = lists.some(list => !list.sealedAt && list.pendingNifs?.length);
  const contracts = useContractsList({ workspaceId, all: true, sort: "name_asc" }, {
    enabled: enabled && waiting,
    refetchInterval: enabled && waiting && import.meta.env.VITE_DATA_PROVIDER !== "supabase" ? 30_000 : false,
  });
  return useMemo(() => {
    const assigned = new Set(lists.flatMap(list => list.members.map(member => member.id)));
    const available = enabled && waiting && !contracts.isError && !contracts.isPlaceholderData
      ? (contracts.data?.items ?? []).filter(c => !assigned.has(c.id) && !c.deletedAt && c.workspaceId === workspaceId) : [];
    const index = indexListContracts(available, (c, nif) => [getContractFiscalYear(c), c.durationMonths, nif].join("/"));
    return lists.flatMap(list => {
      const year = getFiscalYearForDate(new Date(list.createdAt));
      return (list.pendingNifs ?? []).map(nif => {
        const contract = !list.sealedAt ? index.get([year, list.durationMonths, nif].join("/"))?.contract : undefined;
        return { list, nif, year, contract, key: JSON.stringify([list.id, nif, contract?.id]) };
      });
    });
  }, [lists, contracts.data, contracts.isError, contracts.isPlaceholderData, enabled, waiting, workspaceId]);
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
      <div><strong>{row.contract ? `${formatFirstName(row.contract.firstName)} ${formatLastName(row.contract.lastName)}` : row.nif}</strong>
        {row.contract && <span>{row.nif}</span>}
        {showLot && <span>{listName(row.list)} · {row.list.visaNumber || row.list.id.slice(0, 8)} · {row.year} · {row.list.durationMonths} mois</span>}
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
  const waits = useWaits(lists, list.workspaceId, editable);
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
  const rows = useWaits(lists, workspaceId, true);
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
