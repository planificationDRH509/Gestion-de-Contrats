import { AnimatedCount, ResultRows } from "../../app/ui/resultMotion";
import { useContext, useId, useRef } from "react";
import { NavigationScope, usePageScroll, useClearSessionGroup, useSessionState } from "../../lib/navigationState";
import { getFiscalYearForDate } from "../../lib/contractDateFilters";
import { useFiscalYearFilter } from "../../lib/useFiscalYearFilter";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Files } from "lucide-react";
import { useAuth } from "../auth/auth";
import { formatCurrency } from "../../lib/format";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { useContractLists, useListOperation } from "./listsApi";
import { listError, listName, listTotals, normalizeListSearch, type ContractList } from "./listModel";
import { LotCover, lotStyle } from "./LotCover";
import { ListDialog, ListIcon } from "./ListDialog";
import { ListDetail } from "./ListDetail";
import { ListNifColumn, useListContractSelection } from "./ListNifColumn";
import { useListOrder, type LotMagnet } from "./useListOrder";
import { LotMagnetControl, MagnetName, magnetStyle, useMagnetMotion } from "./LotMagnets";
import { useListDrag } from "./useListDrag";
import "./lists.css";

export function ListsPage() {
  const { user, can } = useAuth();
  const [fiscalYear, setFiscalYear] = useFiscalYearFilter(user?.workspaceId ?? "", user?.id ?? "");
  const isMobile = useIsMobileViewport();
  const canManage = can("contracts.edit") && !isMobile;
  const query = useContractLists();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const browser = useRef<HTMLDivElement>(null);
  const motion = useMagnetMotion(browser);
  usePageScroll(browser, useContext(NavigationScope), "lists.browser");
  const [search, setSearch] = useSessionState("ListsPage.search", "");
  const [filter, setFilter] = useSessionState<"all" | "open" | "sealed">("ListsPage.filter", "all");
  const [duration, setDuration] = useSessionState("ListsPage.duration", "");
  const [filtersOpen, setFiltersOpen] = useSessionState("ListsPage.filtersOpen", false);
  const [creating, setCreating] = useSessionState("ListsPage.creating", false);
  const clearLot = useClearSessionGroup("newLot.");
  const closeCreation = () => { clearLot(); setCreating(false); };
  const lists = (query.data ?? []).filter(list => getFiscalYearForDate(new Date(list.createdAt)) === fiscalYear);
  const selectedId = params.get("liste");
  const { blocks, magnets, move, attach, detach, rename } = useListOrder(lists, user?.workspaceId ?? "", user?.id ?? "", fiscalYear);
  const term = normalizeListSearch(search.trim());
  const visible = blocks.map(block => ({
    ...block,
    contractCount: block.magnet ? new Set(block.lots.flatMap(lot => lot.members.map(member => member.id))).size : 0,
    lots: block.lots.filter(list => (filter === "all" || Boolean(list.sealedAt) === (filter === "sealed"))
      && (!duration || list.durationMonths === Number(duration))
      && (!term || normalizeListSearch(`${block.magnet?.label ?? ""} ${listName(list)} ${list.id} ${list.visaNumber ?? ""} ${list.pendingNifs?.join(" ") ?? ""} ${list.members.map(member => `${member.lastName} ${member.firstName} ${member.nif}`).join(" ")}`).includes(term)))
  })).filter(block => block.lots.length);
  const filtered = visible.flatMap(block => block.lots);
  const selected = selectedId ? lists.find(list => list.id === selectedId) : !isMobile ? filtered[0] : undefined;
  const selectedBlock = selected && blocks.find(block => block.lots.includes(selected));
  function selectList(id?: string, replace = false) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (id) next.set("liste", id);
      else next.delete("liste");
      return next;
    }, { replace });
  }

  function keepOpen() {
    if (!selectedId && selected) selectList(selected.id, true);
  }
  function reorder(source: string, target: string) {
    keepOpen();
    move(visible, source, target);
  }
  const drag = useListDrag(reorder);

  function resetFilters() { setSearch(""); setFilter("all"); setDuration(""); selectList(); }
  const showBrowser = !isMobile || !selectedId;

  const errorNotice = query.error && <div className="lists-error" role="alert">{listError(query.error)} <button onClick={() => void query.refetch()}>Réessayer</button></div>;
  const activeFilters = Number(filter !== "all") + Number(Boolean(duration));
  const openCount = lists.filter(list => !list.sealedAt).length;
  const stages = [
    { value: "all", label: "Tous", count: lists.length },
    { value: "open", label: "En préparation", count: openCount },
    { value: "sealed", label: "Scellés", count: lists.length - openCount }
  ] as const;

  return <div className="page-container lists-hub">
    <div className="lists-layout">
      <aside className="lists-browser" aria-label="Tous les lots" hidden={!showBrowser}>
        <div ref={browser} className="lists-browser-items" aria-busy={query.isPending}>
          <header className="lists-page-heading">
            <div><h1>Lots</h1><AnimatedCount value={filtered.length} /></div>
            {canManage && <button className="btn btn-primary" onClick={() => setCreating(true)}>
              <ListIcon name="add" />Nouveau lot
            </button>}
          </header>
          <div className="lists-browser-controls">
            <div className="lists-search">
              <ListIcon name="search" />
              <input type="search" aria-label="Rechercher un lot" placeholder="Rechercher un lot…" value={search}
                onChange={event => { setSearch(event.target.value); if (selectedId) selectList(); }} />
              {search && <button className="lists-icon-button" aria-label="Effacer la recherche" onClick={() => { setSearch(""); selectList(); }}><ListIcon name="close" /></button>}
            </div>
            <button className="lists-filter-toggle" aria-label="Filtres" title="Filtres" aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}>
              <ListIcon name="tune" />
              {activeFilters > 0 && <span className="lists-filter-count">{activeFilters}</span>}
            </button>
          </div>
          {errorNotice}
          {query.isPending ? <p className="lists-empty" role="status">Chargement des lots…</p> :
            <ResultRows key={motion.revision} empty={<div className="lists-empty">
              <ListIcon name="inventory_2" /><h2>{lists.length ? "Aucun résultat" : "Aucun lot"}</h2>
              {lists.length > 0 && <button className="btn btn-outline" onClick={resetFilters}>Réinitialiser les filtres</button>}
            </div>}>
              {visible.map(({ key, magnet, lots, contractCount }, index) => {
                const draggable = !isMobile && visible.length > 1;
                const shift = (direction: -1 | 1) => {
                  const neighbor = visible[index + direction];
                  if (neighbor) reorder(key, neighbor.key);
                };
                return <div key={key} data-lot-block={key} className={magnet ? "lot-magnet" : "lot-single"}
                  style={magnet && magnetStyle(magnet)}>
                  {magnet && <div className="lot-magnet-heading">
                    <MagnetName magnet={magnet} onRename={isMobile ? undefined : rename} />
                    {!isMobile && <button type="button" className="lists-grip" disabled={!draggable} aria-label="Déplacer le groupe"
                      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" title="Déplacer le groupe"
                      onKeyDown={event => {
                        if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
                        event.preventDefault();
                        shift(event.key === "ArrowUp" ? -1 : 1);
                      }} {...drag}>
                      {magnet.ids.length} lot{magnet.ids.length > 1 ? "s" : ""}
                      <ListIcon name="drag_indicator" />
                    </button>}
                    <button type="button" className="lot-magnet-contracts" disabled={!contractCount}
                      aria-label={`Voir tous les contrats de l’aimant ${magnet.label} (${contractCount})`}
                      onClick={() => navigate("/app/contrats", {
                        state: { lotView: { id: key, ids: magnet.ids, fiscalYear } }
                      })}>
                      <Files size={15} aria-hidden />Tous les contrats
                      <span>{contractCount}</span><ArrowRight size={15} aria-hidden />
                    </button>
                  </div>}
                  {lots.map(list => <ListSummary key={list.id} list={list}
                    readOnly={isMobile}
                    active={selected?.id === list.id}
                    onClick={() => selectList(list.id)}
                    drag={draggable ? drag : undefined}
                    onShift={shift}
                    magnet={magnet} magnets={magnets}
                    onAttach={id => { keepOpen(); motion.prepare(list.id); attach(list.id, id); }}
                    onDetach={() => { keepOpen(); motion.prepare(list.id); detach(list.id); }}
                  />)}
                </div>;
              })}
            </ResultRows>}
        </div>
      </aside>
      {(!isMobile || selectedId) && <div className="lists-workspace" key={selected?.id}>
        {isMobile && errorNotice}
        {selected ? <ListDetail list={selected} group={selectedBlock} onRename={rename}
          onBack={() => selectList()} onDeleted={() => selectList()} />
          : <section className="lists-detail-empty">
            <ListIcon name="format_list_bulleted" />
            <h2>{query.isPending ? "Chargement…" : selectedId ? "Lot introuvable" : "Aucun lot sélectionné"}</h2>
            {selectedId && <button className="btn btn-outline" onClick={() => selectList()}>Retour aux lots</button>}
          </section>}
      </div>}
    </div>
    {filtersOpen && showBrowser && <ListDialog title="Filtres des lots" onClose={() => setFiltersOpen(false)}>
      <div className="lists-dialog-body">
        <div className="lists-status-tabs" role="group" aria-label="Étapes des lots">
          {stages.map(item => <button key={item.value} aria-pressed={filter === item.value}
            onClick={() => { setFilter(item.value); selectList(); }}>
            {item.label}<span>{item.count}</span>
          </button>)}
        </div>
        <label className="lists-field">Durée des lots
          <select className="select" value={duration} onChange={event => { setDuration(event.target.value); selectList(); }}>
            <option value="">Toutes les durées</option>
            {Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} mois</option>)}
          </select>
        </label>
      </div>
      <footer className="lists-dialog-footer">
        <button className="btn btn-outline" onClick={resetFilters}>Réinitialiser</button>
        <button className="btn btn-primary" onClick={() => setFiltersOpen(false)}>Voir {filtered.length} lot{filtered.length > 1 ? "s" : ""}</button>
      </footer>
    </ListDialog>}
    {creating && canManage && <CreateListDialog onClose={closeCreation} onCreated={(id, year) => {
      if (year !== fiscalYear) setFiscalYear(year);
      resetFilters(); selectList(id); closeCreation();
    }} />}
  </div>;
}

function ListSummary({ list, active, onClick, drag, onShift, magnet, magnets, onAttach, onDetach, readOnly }: {
  readOnly: boolean;
  magnet?: LotMagnet;
  magnets: LotMagnet[];
  onAttach: (id?: string) => void;
  onDetach: () => void;
  list: ContractList;
  active: boolean;
  onClick: () => void;
  drag?: ReturnType<typeof useListDrag>;
  onShift: (direction: -1 | 1) => void;
}) {
  const waiting = list.pendingNifs?.length ?? 0;
  const summaryId = useId();
  const name = listName(list);
  return <div className="lot-entry">
    <button type="button"
      className={`lists-summary${active ? " is-selected" : ""}`}
      style={lotStyle(list.id)}
      data-lot-id={list.id}
      aria-current={active ? "true" : undefined}
      aria-keyshortcuts={drag && "Alt+ArrowUp Alt+ArrowDown"}
      onClick={onClick}
      onKeyDown={event => {
        if (!drag || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        onShift(event.key === "ArrowUp" ? -1 : 1);
      }}
      {...drag}
    >
      <LotCover sealed={Boolean(list.sealedAt)} />
      <span className="lists-summary-top" id={summaryId}>
        <strong>{name}</strong>
        <span className="lists-summary-reference">{list.visaNumber || `Réf. ${list.id.slice(0, 8)}`}</span>
      </span>
      {drag && !magnet && <span className="lists-grip" title="Déplacer le lot" aria-hidden="true"><ListIcon name="drag_indicator" /></span>}
      <span className="lists-summary-meta">
        <span>{list.members.length} contrat{list.members.length > 1 ? "s" : ""} · {list.durationMonths} mois</span>
        <strong>{formatCurrency(listTotals(list).total)} HTG</strong>
      </span>
      {waiting > 0 && <span className="lists-pending-count">{waiting} NIF en attente</span>}
    </button>
    {!readOnly && <LotMagnetControl magnet={magnet} magnets={magnets} summaryId={summaryId} onAttach={onAttach} onDetach={onDetach} />}
  </div>;
}

function CreateListDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string, fiscalYear: string) => void }) {
  const operation = useListOperation();
  const { can } = useAuth();
  const isMobile = useIsMobileViewport();
  const [duration, setDuration] = useSessionState("newLot.duration", 12);
  const [visa, setVisa] = useSessionState("newLot.visa", "");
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
