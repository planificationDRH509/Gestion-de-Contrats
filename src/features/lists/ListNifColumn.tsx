import { useSessionState } from "../../lib/navigationState";
import { useMemo } from "react";
import { listNifKey } from "../../lib/listPendingNif";
import { getContractFiscalYear } from "../../lib/contractDateFilters";
import { useAuth } from "../auth/auth";
import { useContractsList } from "../contracts/contractsApi";
import { useContractLists } from "./listsApi";
import { listError } from "./listModel";
import { matchListNifs } from "./listNifSelection";

export function useListContractSelection(duration: number, fiscalYear: string, mode: "create" | "add", listId?: string) {
  const { user } = useAuth();
  const [column, setColumn] = useSessionState(mode === "create" ? "newLot.column" : "", "");
  const [choices, setChoices] = useSessionState<[string, boolean][]>(mode === "create" ? "newLot.choices" : "", []);
  const hasColumn = Boolean(column.trim());
  const lists = useContractLists();
  const contracts = useContractsList({ workspaceId: user?.workspaceId ?? "", all: true, sort: "name_asc" },
    { enabled: Boolean(user) && (mode === "add" || hasColumn) });
  const available = useMemo(() => {
    const assigned = new Set((lists.data ?? []).flatMap(list => list.members.map(member => member.id)));
    return (contracts.data?.items ?? []).filter(contract =>
      contract.durationMonths === duration && !assigned.has(contract.id) && getContractFiscalYear(contract) === fiscalYear);
  }, [contracts.data, lists.data, duration, fiscalYear]);
  const matches = useMemo(() => matchListNifs(column, available), [column, available]);
  const target = lists.data?.find(list => list.id === listId);
  const alreadyInLot = new Set([...(target?.pendingNifs ?? []), ...(target?.members ?? []).map(member => listNifKey(member.nif))]);
  const pendingNifs: string[] = [];
  const invalid: string[] = [];
  for (const value of matches.unmatched) {
    const nif = listNifKey(value);
    if (!nif) invalid.push(value);
    else if (!alreadyInLot.has(nif)) pendingNifs.push(nif);
  }
  const selected = useMemo(() => {
    const checked = new Map(choices);
    const ids = new Set(matches.ids);
    for (const contract of available) {
      const choice = checked.get(contract.id);
      if (choice === false) ids.delete(contract.id);
      if (choice) ids.add(contract.id);
    }
    return ids;
  }, [available, choices, matches]);

  function select(ids: string[], checked: boolean) {
    setChoices(previous => {
      const next = new Map(previous);
      ids.forEach(id => next.set(id, checked));
      return [...next];
    });
  }
  function updateColumn(value: string) {
    setColumn(value);
    setChoices(previous => {
      if (!previous.length) return previous;
      return previous.filter(([, checked]) => checked);
    });
  }
  const ready = !contracts.isPending && !contracts.isError && !contracts.isPlaceholderData && !lists.isPending && !lists.isError;
  return { available, column, updateColumn, hasColumn, pendingNifs, invalid, selected, select, ready,
    error: contracts.error ?? lists.error, retry: () => { void contracts.refetch(); void lists.refetch(); } };
}

type Selection = ReturnType<typeof useListContractSelection>;

export function ListNifColumn({ selection, disabled, creating = false }: { selection: Selection; disabled: boolean; creating?: boolean }) {
  const { pendingNifs, invalid, hasColumn, ready } = selection;
  return <div className="lists-nif-column">
    <label className="lists-field">Coller une colonne de NIF
      <textarea className="textarea" rows={2} spellCheck={false} disabled={disabled} value={selection.column}
        onChange={event => selection.updateColumn(event.target.value)} />
    </label>
    {hasColumn && ready && <>
      {creating && <p role="status">{selection.selected.size} contrat{selection.selected.size > 1 ? "s sélectionnés" : " sélectionné"}</p>}
      {pendingNifs.length > 0 && <details>
        <summary>NIF à mettre en attente ({pendingNifs.length})</summary>
        <p>{pendingNifs.join(", ")}</p>
      </details>}
      {invalid.length > 0 && <details><summary>NIF invalides ({invalid.length})</summary><p>{invalid.join(", ")}</p></details>}
    </>}
    {creating && hasColumn && !ready && <ListCandidateStatus selection={selection} />}
  </div>;
}

export function ListCandidateStatus({ selection }: { selection: Selection }) {
  return selection.error ? <p className="lists-error" role="alert">{listError(selection.error)} <button type="button" onClick={selection.retry}>Réessayer</button></p>
    : <p role="status">Chargement des contrats…</p>;
}
