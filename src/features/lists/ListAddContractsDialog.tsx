import { AnimatedCount, ResultRows } from "../../app/ui/resultMotion";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/auth";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { getFiscalYearForDate } from "../../lib/contractDateFilters";
import { formatCurrency, formatFirstName, formatLastName } from "../../lib/format";
import { useListOperation } from "./listsApi";
import { listError, normalizeListSearch, type ContractList } from "./listModel";
import { ListDialog, ListIcon } from "./ListDialog";
import { ListCandidateStatus, ListNifColumn, useListContractSelection } from "./ListNifColumn";

export function ListAddContractsDialog({ list, onClose, onAdded }: { list: ContractList; onClose: () => void; onAdded: () => void }) {
  const { can } = useAuth();
  const isMobile = useIsMobileViewport();
  const operation = useListOperation();
  const fiscalYear = getFiscalYearForDate(new Date(list.createdAt));
  const selection = useListContractSelection(list.durationMonths, fiscalYear, "add", list.id);
  const { available, selected, ready, pendingNifs } = selection;
  const [search, setSearch] = useState("");
  const query = normalizeListSearch(search.trim());
  const candidates = available.filter(contract => normalizeListSearch(`${contract.lastName} ${contract.firstName} ${contract.nif || contract.applicantId || ""} ${contract.position}`).includes(query));
  const allChecked = candidates.length > 0 && candidates.every(contract => selected.has(contract.id));
  const someChecked = candidates.some(contract => selected.has(contract.id));
  const checkbox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (checkbox.current) checkbox.current.indeterminate = !allChecked && someChecked; }, [allChecked, someChecked, ready]);
  return <ListDialog title={`Ajouter des contrats · ${list.durationMonths} mois · ${fiscalYear}`} wide busy={operation.isPending} onClose={onClose}>
    <div className="lists-dialog-body lists-add-body">
      <div className="lists-search"><ListIcon name="search" /><input type="search" data-autofocus aria-label="Rechercher des contrats à ajouter" placeholder="Nom, NIF ou titre…" value={search} onChange={event => setSearch(event.target.value)} /></div>
      <ListNifColumn selection={selection} disabled={operation.isPending} />
      {!ready ? <ListCandidateStatus selection={selection} /> : <>
        <label className="lists-add-select-all"><input ref={checkbox} type="checkbox" checked={allChecked} disabled={operation.isPending} onChange={event => selection.select(candidates.map(contract => contract.id), event.target.checked)} />Tout sélectionner <span><AnimatedCount value={candidates.length} /></span></label>
        <ResultRows className="lists-candidates">{candidates.map(contract => <label key={contract.id} className="lists-candidate">
          <input type="checkbox" checked={selected.has(contract.id)} disabled={operation.isPending}
            onChange={event => selection.select([contract.id], event.target.checked)} />
          <span><strong>{formatLastName(contract.lastName)} {formatFirstName(contract.firstName)}</strong>
            <small>{contract.nif || contract.applicantId} · {contract.position}</small></span>
          <b>{formatCurrency(contract.salaryNumber)} HTG</b>
        </label>)}</ResultRows>
        {!candidates.length && <p className="lists-empty">Aucun contrat disponible</p>}
      </>}
      {operation.error && <p className="lists-error" role="alert">{listError(operation.error)}</p>}
    </div>
    <footer className="lists-dialog-footer"><span>{selected.size} sélectionné{selected.size > 1 ? "s" : ""}</span><button className="btn btn-outline" onClick={onClose} disabled={operation.isPending}>Annuler</button><button className="btn btn-primary" disabled={!ready || (!selected.size && !pendingNifs.length) || operation.isPending} onClick={async () => {
      if (!ready || isMobile || !can("contracts.edit") || list.sealedAt || operation.isPending) return;
      try {
        await operation.mutateAsync({ action: "assign", listId: list.id, version: list.version, ...(selected.size > 0 && { contractIds: [...selected] }),
          ...(pendingNifs.length > 0 && { pendingNifs }),
          ...(selection.hasColumn && { onlyUnassigned: true }) });
        onAdded();
      } catch { /* mutation error above */ }
    }}>{operation.isPending ? "Ajout…" : pendingNifs.length ? "Enregistrer" : `Ajouter ${selected.size} contrat${selected.size > 1 ? "s" : ""}`}</button></footer>
  </ListDialog>;
}
