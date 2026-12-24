import { ChevronLeft, ChevronRight, FilePlus2, Folder, FolderInput, ListFilter, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getDataProvider } from "../../data/dataProvider";
import type { Contract, ContractStatus, Dossier } from "../../data/types";
import { getContractFiscalYear } from "../../lib/contractFiscalYear";
import { dossierTrail, isContractDone } from "../../lib/dossier";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { useAuth } from "../auth/auth";
import { useAssignContractsToDossier, useContractsList } from "../contracts/contractsApi";
import { MobileContract } from "../contracts/MobileContract";
import { CardLabel } from "../spelling/CardLabel";
import { useCardSpelling } from "../spelling/localSpelling";
import { DossierDialog } from "./DossierDialog";
import { DossierPicker } from "./DossierPicker";
import { useDossiersList } from "./dossiersApi";
import "./dossierContracts.css";

const PAGE_SIZE = 6;
const labels: Record<ContractStatus, string> = {
  draft: "Brouillon", final: "Finalisé", saisie: "En saisie", liste: "En lot", correction: "À corriger",
  imprime: "Imprimé", signe: "Signé", transfere: "Transféré", classe: "Classé"
};

type Progress = "all" | "done" | "remaining";
type PanelProps = { dossier: Dossier; canManage: boolean; reopenAction?: ReactNode };

function newContractUrl(dossier: Dossier) {
  return `/app/contrats/nouveau?dossierId=${encodeURIComponent(dossier.id)}`;
}

function useContractPage(workspaceId: string, dossierId?: string) {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [progress, setProgress] = useState<Progress>("all");
  useEffect(() => {
    if (!query.trim()) { setSearch(""); return; }
    const timer = window.setTimeout(() => setSearch(query.trim()), 140);
    return () => window.clearTimeout(timer);
  }, [query]);

  // The repository's status filter is a single status. Apply the same grouping as
  // the dossier counter before paginating, and only within the selected dossier.
  const grouped = Boolean(dossierId) && progress !== "all";
  const result = useContractsList({
    workspaceId, dossierId, query: search || undefined, sort: "createdAt_desc",
    pageSize: PAGE_SIZE, page: grouped ? 1 : page, all: grouped
  });
  const waiting = query.trim() !== search || result.isLoading || result.isPlaceholderData;
  const filtered = useMemo(() => grouped
    ? result.data?.items.filter(c => isContractDone(c.status) === (progress === "done"))
    : undefined, [grouped, progress, result.data]);
  const total = filtered?.length ?? result.data?.total ?? 0;
  const start = (page - 1) * PAGE_SIZE;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => {
    if (!waiting && !result.isError && page > lastPage) setPage(lastPage);
  }, [waiting, result.isError, page, lastPage]);
  return {
    page, lastPage, start, total, query, progress, waiting, error: result.isError,
    items: filtered ? filtered.slice(start, start + PAGE_SIZE) : result.data?.items ?? [],
    setPage,
    search: (value: string) => { setQuery(value); setPage(1); },
    filter: (value: Progress) => { setProgress(value); setPage(1); }
  };
}

function ContractResults({ results, adding, row }: {
  results: ReturnType<typeof useContractPage>;
  adding?: boolean;
  row: (contract: Contract) => ReactNode;
}) {
  const { page, lastPage, start, total, query, progress, items, waiting, error } = results;
  return <>
    <div className="dc-filters">
      <label className="dc-search">
        <Search aria-hidden size={16} />
        <input type="search" data-autofocus={adding || undefined} value={query} onChange={e => results.search(e.target.value)}
          placeholder="Rechercher un contrat…" aria-label="Rechercher un contrat" autoComplete="off" />
      </label>
      {!adding && <select value={progress} onChange={e => results.filter(e.target.value as Progress)} aria-label="Filtrer les contrats">
        <option value="all">Tous</option><option value="done">Terminés</option><option value="remaining">Restants</option>
      </select>}
    </div>
    {error ? <p role="alert" className="dossiers-error">Impossible de charger les contrats.</p>
      : waiting ? <p role="status" className="dc-empty">Chargement…</p>
      : !total ? <p role="status" className="dc-empty">{query.trim() || progress !== "all" ? "Aucun résultat" : "Aucun contrat"}</p>
      : <>
        <ul className="dc-rows">{items.map(contract => <li key={contract.id}>{row(contract)}</li>)}</ul>
        {lastPage > 1 && <div className="dc-pages">
          <span role="status">{start + 1} – {start + items.length} sur {total}</span>
          <button type="button" className="dossiers-icon-button" disabled={page <= 1}
            aria-label="Page précédente" onClick={() => results.setPage(page - 1)}><ChevronLeft aria-hidden size={17} /></button>
          <button type="button" className="dossiers-icon-button" disabled={page >= lastPage}
            aria-label="Page suivante" onClick={() => results.setPage(page + 1)}><ChevronRight aria-hidden size={17} /></button>
        </div>}
      </>}
  </>;
}

function AddContracts({ dossier, onClose, onAdded }: {
  dossier: Dossier;
  onClose: () => void;
  onAdded: (count: number) => void;
}) {
  const { can } = useAuth();
  const { workspaceId } = dossier;
  const { data: folders } = useDossiersList(workspaceId);
  const index = useMemo(() => new Map(folders?.map(folder => [folder.id, folder])), [folders]);
  const results = useContractPage(workspaceId);
  const assign = useAssignContractsToDossier();
  const [selected, setSelected] = useState(new Map<string, string | null>());
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const moving = Array.from(selected.values()).some(Boolean);

  function toggle(contract: Contract) {
    setError("");
    setSelected(previous => {
      const next = new Map(previous);
      if (next.has(contract.id)) next.delete(contract.id);
      else next.set(contract.id, contract.dossierId ?? null);
      return next;
    });
  }

  async function save() {
    if (pending.current || !selected.size || !can("dossiers.manage")) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const contractIds = [...selected.keys()];
      const provider = getDataProvider();
      const [target, contracts] = await Promise.all([
        provider.dossiers.getById(dossier.id),
        provider.contracts.getByIds(contractIds, workspaceId)
      ]);
      if (!target || target.id !== dossier.id || target.workspaceId !== workspaceId || target.deletedAt || target.status === "classified") {
        setError("Ce dossier n’est plus disponible.");
        return;
      }
      if (new Set(contracts.map(c => c.id)).size !== selected.size || contracts.some(c =>
        c.workspaceId !== workspaceId || c.deletedAt || selected.get(c.id) !== (c.dossierId ?? null))) {
        setSelected(new Map());
        setError("La sélection a changé. Sélectionnez à nouveau les contrats.");
        return;
      }
      const count = await assign.mutateAsync({ workspaceId, contractIds, dossierId: dossier.id });
      if (count !== selected.size) {
        setSelected(new Map());
        setError(`${count} sur ${contractIds.length} contrats ajoutés. Vérifiez la sélection.`);
        return;
      }
      onAdded(count);
    } catch {
      setError("Impossible d’ajouter les contrats à ce dossier.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <DossierDialog title={`Ajouter à « ${dossier.name} »`} onClose={onClose} busy={busy}>
    <div className="dc-add">
      {can("contracts.create") && !busy && <Link className="dc-new" to={newContractUrl(dossier)}>
        <Plus aria-hidden size={16} />Nouveau contrat
      </Link>}
      <ContractResults results={results} adding row={contract => {
        const assigned = contract.dossierId === dossier.id;
        const path = contract.dossierId && dossierTrail(index, contract.dossierId).map(folder => folder.name).join(" / ");
        return <label className="dc-candidate">
          <input type="checkbox" disabled={assigned || busy} checked={assigned || selected.has(contract.id)}
            onChange={() => toggle(contract)} aria-label={`Sélectionner ${contract.firstName} ${contract.lastName}`} />
          <span className="dc-copy">
            <strong>{contract.firstName} {contract.lastName}</strong>
            <small>{[contract.position, contract.nif || contract.ninu, getContractFiscalYear(contract)].filter(Boolean).join(" · ")}</small>
            <small className={contract.dossierId ? "dc-source" : ""}><Folder aria-hidden size={13} />
              {assigned ? "Déjà dans ce dossier" : contract.dossierId ? path || "Dossier introuvable" : "Sans dossier"}
            </small>
          </span>
        </label>;
      }} />
    </div>
    <footer className="dossiers-dialog-footer dc-add-actions">
      {error && <p className="dossiers-error" role="alert">{error}</p>}
      <button type="button" disabled={busy} className="btn btn-outline" onClick={onClose}>Annuler</button>
      <button type="button" disabled={busy || !selected.size} className="btn btn-primary" onClick={() => void save()}>
        {busy ? "Enregistrement…" : moving ? "Déplacer" : "Ajouter"}{selected.size > 0 && !busy && ` (${selected.size})`}
      </button>
    </footer>
  </DossierDialog>;
}

export function DossierContracts(props: PanelProps) {
  const { dossier } = props;
  return <ContractPanel key={`${dossier.workspaceId}:${dossier.id}:${dossier.status}`} {...props} />;
}

function ContractPanel({ dossier, canManage, reopenAction }: PanelProps) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const mobile = useIsMobileViewport();
  const results = useContractPage(dossier.workspaceId, dossier.id);
  const spelling = useCardSpelling(dossier.workspaceId);
  const panel = useRef<HTMLElement>(null);
  const previousPage = useRef(results.page);
  useEffect(() => {
    if (results.waiting) return;
    if (mobile && previousPage.current !== results.page) panel.current?.scrollIntoView({ block: "start" });
    previousPage.current = results.page;
  }, [mobile, results.page, results.waiting]);
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<"add" | "move" | null>(null);
  const [notice, setNotice] = useState("");
  const canSelect = !mobile && canManage && can("dossiers.manage") && dossier.status !== "classified";
  const picking = canSelect && selected.length > 0;

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function changed(message: string) {
    setSelected([]);
    setDialog(null);
    setNotice(message);
  }

  return <section ref={panel} className="dc-panel" aria-label="Contrats du dossier">
    <div className="dc-header">
      {picking ? <>
        <button type="button" className="dossiers-icon-button" aria-label="Annuler la sélection" onClick={() => setSelected([])}>
          <X size={17} aria-hidden />
        </button>
        <strong role="status">{selected.length} sélectionné{selected.length > 1 ? "s" : ""}</strong>
        <button type="button" className="btn btn-primary" onClick={() => setDialog("move")}>
          <FolderInput size={16} aria-hidden />Déplacer
        </button>
      </> : <>
        <h3>Contrats</h3>
        <div className="dc-contract-actions">
          <button type="button" className="btn btn-outline dc-view" onClick={() => navigate("/app/contrats", { state: { dossierView: dossier.id } })}>
            <ListFilter size={17} aria-hidden />Voir dans Contrats
          </button>
          {reopenAction}
          {canSelect && <button type="button" aria-label="Ajouter des contrats" className="btn btn-outline" onClick={() => setDialog("add")}>
            <Plus size={17} aria-hidden /><span>Ajouter<span className="dc-full"> des contrats</span></span>
          </button>}
        </div>
        {canSelect && can("contracts.create") && <Link className="btn btn-primary dc-create" to={newContractUrl(dossier)}>
          <FilePlus2 size={17} aria-hidden />Nouveau contrat
        </Link>}
      </>}
    </div>
    {notice && <div className="dc-notice" role="status">{notice}<button type="button" className="dossiers-icon-button"
      aria-label="Fermer la notification" onClick={() => setNotice("")}><X size={16} aria-hidden /></button></div>}
    <ContractResults results={results} row={contract => {
      if (mobile) return <MobileContract contract={contract} spelling={spelling} />;
      const name = `${contract.firstName} ${contract.lastName}`;
      const status = contract.status;
      const info = <>
        <span className="dc-avatar" aria-hidden>{contract.firstName?.[0]}{contract.lastName?.[0]}</span>
        <span className="dc-copy"><strong>{name}</strong><small><CardLabel value={contract.position}
          correction={spelling("position", contract.position)} /></small></span>
        <span className="dc-status" data-done={isContractDone(status)} data-status={status}>{labels[status] ?? status}</span>
      </>;
      return <>
        {canSelect && <label className="dc-select">
          <input type="checkbox" aria-label={`Sélectionner ${name}`} checked={selected.includes(contract.id)}
            onChange={() => setSelected(prev => prev.includes(contract.id) ? prev.filter(id => id !== contract.id) : [...prev, contract.id])} />
        </label>}
        <Link className="dc-info" aria-label={`Ouvrir le contrat de ${name}`}
          to={`/app/contrats/${encodeURIComponent(contract.id)}`}>{info}</Link>
      </>;
    }} />
    {canSelect && dialog === "add" && <AddContracts dossier={dossier} onClose={() => setDialog(null)} onAdded={count => {
      results.search("");
      results.filter("all");
      changed(count > 1 ? `${count} contrats ajoutés.` : "Contrat ajouté.");
    }} />}
    {picking && dialog === "move" && <DossierPicker workspaceId={dossier.workspaceId} sourceDossierId={dossier.id}
      contractIds={selected} onClose={() => setDialog(null)} onAssigned={id => changed(
        id ? "Déplacement effectué." : "Retrait effectué."
      )} />}
  </section>;
}
