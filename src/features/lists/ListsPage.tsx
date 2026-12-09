import { AnimatedCount, ResultRows } from "../../app/ui/resultMotion";
import { useState } from "react";
import { getFiscalYearForDate } from "../../lib/contractDateFilters";
import { useFiscalYearFilter } from "../../lib/useFiscalYearFilter";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/auth";
import { formatCurrency } from "../../lib/format";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { useContractLists, useListOperation } from "./listsApi";
import { listError, listName, listTotals, normalizeListSearch, type ContractList } from "./listModel";
import { ListDialog, ListIcon } from "./ListDialog";
import { ListDetail } from "./ListDetail";
import { ListNifColumn, useListContractSelection } from "./ListNifColumn";
import "./lists.css";

export function ListsPage() {
  const { user, can } = useAuth();
  const [fiscalYear, setFiscalYear] = useFiscalYearFilter(user?.workspaceId ?? "", user?.id ?? "");
  const isMobile = useIsMobileViewport();
  const canManage = can("contracts.edit") && !isMobile;
  const query = useContractLists();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "open" | "sealed">("all");
  const [duration, setDuration] = useState("");
  const [creating, setCreating] = useState(false);
  const lists = (query.data ?? []).filter(list => getFiscalYearForDate(new Date(list.createdAt)) === fiscalYear);
  const selectedId = params.get("liste");
  const filtered = lists.filter(list => (filter === "all" || Boolean(list.sealedAt) === (filter === "sealed"))
    && (!duration || list.durationMonths === Number(duration))
    && normalizeListSearch(`${listName(list)} ${list.id} ${list.visaNumber ?? ""} ${list.pendingNifs?.join(" ") ?? ""} ${list.members.map(member => `${member.lastName} ${member.firstName} ${member.nif}`).join(" ")}`)
      .includes(normalizeListSearch(search.trim())))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const selected = selectedId ? lists.find(list => list.id === selectedId) : !isMobile ? filtered[0] : undefined;
  function selectList(id?: string) {
    setParams(previous => { const next = new URLSearchParams(previous); if (id) next.set("liste", id); else next.delete("liste"); return next; });
  }
  function resetFilters() { setSearch(""); setFilter("all"); setDuration(""); selectList(); }
  const showBrowser = !isMobile || !selectedId;

  return <div className="page-container lists-hub">
    <header className="lists-page-heading"><div><h1>Lots</h1><span>{lists.length}</span></div>
      {canManage && <button className="btn btn-primary" onClick={() => setCreating(true)}><ListIcon name="add" />Nouveau lot</button>}
    </header>
    {query.error && <div className="lists-error" role="alert">{listError(query.error)} <button onClick={() => void query.refetch()}>Réessayer</button></div>}
    <div className={`lists-layout${!showBrowser ? " lists-layout-detail" : ""}`}>
      {showBrowser && <aside className="lists-browser" aria-label="Tous les lots">
        <div className="lists-browser-controls">
          <div className="lists-search"><ListIcon name="search" /><input type="search" aria-label="Rechercher un lot" placeholder="Nom, visa, personne, NIF…" value={search} onChange={event => { setSearch(event.target.value); selectList(); }} />
            {search && <button className="lists-icon-button" aria-label="Effacer la recherche" onClick={() => { setSearch(""); selectList(); }}><ListIcon name="close" /></button>}
          </div>
          <div className="lists-status-tabs" role="group" aria-label="Étapes des lots">
            {([{ value: "all", label: "Tous", count: lists.length }, { value: "open", label: "En préparation", count: lists.filter(list => !list.sealedAt).length }, { value: "sealed", label: "Scellés", count: lists.filter(list => list.sealedAt).length }] as const).map(item =>
              <button key={item.value} aria-pressed={filter === item.value} onClick={() => { setFilter(item.value); selectList(); }}>{item.label}<span>{item.count}</span></button>)}
          </div>
          <div className="lists-browser-filter"><span><AnimatedCount value={filtered.length} /> lot{filtered.length > 1 ? "s" : ""}</span>
            <select className="select" aria-label="Durée des lots" value={duration} onChange={event => { setDuration(event.target.value); selectList(); }}>
              <option value="">Toutes les durées</option>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} mois</option>)}
            </select>
          </div>
        </div>
        <div className="lists-browser-items" aria-busy={query.isPending}>
          {query.isPending ? <p className="lists-empty" role="status">Chargement des lots…</p> : <ResultRows empty={<div className="lists-empty"><ListIcon name="inventory_2" /><h2>{lists.length ? "Aucun résultat" : "Aucun lot"}</h2>
            {lists.length > 0 && <button className="btn btn-outline" onClick={resetFilters}>Réinitialiser les filtres</button>}
          </div>}>{filtered.map(list => <ListSummary key={list.id} list={list} active={selected?.id === list.id} onClick={() => selectList(list.id)} />)}</ResultRows>}
        </div>
      </aside>}
      {selected ? <ListDetail key={selected.id} list={selected} onBack={() => selectList()} onDeleted={() => selectList()} />
        : (!isMobile || selectedId) && <section className="lists-detail-empty"><ListIcon name="format_list_bulleted" /><h2>{selectedId && !query.isPending ? "Lot introuvable" : query.isPending ? "Chargement…" : "Aucun lot sélectionné"}</h2>
          {selectedId && <button className="btn btn-outline" onClick={() => selectList()}>Retour aux lots</button>}
        </section>}
    </div>
    {creating && canManage && <CreateListDialog onClose={() => setCreating(false)} onCreated={(id, year) => {
      if (year !== fiscalYear) setFiscalYear(year);
      resetFilters(); selectList(id); setCreating(false);
    }} />}
  </div>;
}

function ListSummary({ list, active, onClick }: { list: ContractList; active: boolean; onClick: () => void }) {
  const waiting = list.pendingNifs?.length ?? 0;
  return <button className={`lists-summary${active ? " is-selected" : ""}`} aria-current={active ? "true" : undefined} onClick={onClick}>
    <div className="lists-summary-top"><span className="lists-summary-symbol"><ListIcon name={list.sealedAt ? "lock" : "inventory_2"} /></span>
      <strong>{listName(list)}</strong>{list.sealedAt && <span className="lists-sealed-dot" title="Scellé" aria-label="Scellé" />}
    </div>
    <div className="lists-summary-meta"><span>{list.members.length} contrat{list.members.length > 1 ? "s" : ""}</span>{waiting > 0 && <span>{waiting} NIF en attente</span>}<span>{list.durationMonths} mois</span><strong>{formatCurrency(listTotals(list).total)} HTG</strong></div>
    <div className="lists-summary-reference"><span>{list.visaNumber ? `Visa ${list.visaNumber}` : `Réf. ${list.id.slice(0, 8)}`}</span><ListIcon name="chevron_right" /></div>
  </button>;
}

function CreateListDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string, fiscalYear: string) => void }) {
  const operation = useListOperation();
  const { can } = useAuth();
  const isMobile = useIsMobileViewport();
  const [duration, setDuration] = useState(12);
  const [visa, setVisa] = useState("");
  const fiscalYear = getFiscalYearForDate(new Date());
  const selection = useListContractSelection(duration, fiscalYear, "create");
  const canCreate = !operation.isPending && (!selection.hasColumn || (selection.ready && (selection.selected.size > 0 || selection.pendingNifs.length > 0)));
  return <ListDialog title={`Nouveau lot · ${fiscalYear}`} busy={operation.isPending} onClose={onClose}>
    <form onSubmit={async event => {
      event.preventDefault();
      if (isMobile || !can("contracts.edit") || !canCreate) return;
      try {
        const id = await operation.mutateAsync({ action: "create", durationMonths: duration, visaNumber: visa.trim(),
          ...(selection.selected.size > 0 && { contractIds: [...selection.selected], onlyUnassigned: true }),
          ...(selection.pendingNifs.length > 0 && { pendingNifs: selection.pendingNifs }) });
        if (id) onCreated(id, fiscalYear);
      } catch { /* mutation error below */ }
    }}>
      <div className="lists-dialog-body lists-create-fields">
        <label className="lists-field">Durée commune<select className="select" data-autofocus value={duration} disabled={operation.isPending} onChange={event => setDuration(Number(event.target.value))}>{Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} mois</option>)}</select></label>
        <label className="lists-field">Numéro de visa<input className="input" maxLength={120} value={visa} disabled={operation.isPending} onChange={event => setVisa(event.target.value)} placeholder="Ex. VISA-2026-001" /></label>
        <ListNifColumn selection={selection} disabled={operation.isPending} creating />
        {operation.error && <p className="lists-error" role="alert">{listError(operation.error)}</p>}
      </div>
      <footer className="lists-dialog-footer"><button type="button" className="btn btn-outline" onClick={onClose} disabled={operation.isPending}>Annuler</button><button className="btn btn-primary" disabled={!canCreate}>{operation.isPending ? "Création…" : "Créer le lot"}</button></footer>
    </form>
  </ListDialog>;
}
