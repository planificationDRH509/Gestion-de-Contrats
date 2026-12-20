import { CommentList } from "../../app/ui/CommentEditor";
import { readComments } from "../../lib/comments";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArchiveRestore, ArrowDownWideNarrow, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronUp,
  Ellipsis, FolderOpen, FolderPlus, Info, Plus, Search, Star, X
} from "lucide-react";
import type { Dossier, DossierStatus } from "../../data/types";
import { dossierTrail, getDossierActivityDate, getDossierColor } from "../../lib/dossier";
import { useSessionState } from "../../lib/navigationState";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import { useAuth } from "../auth/auth";
import { DossierContracts } from "./DossierContracts";
import { DossierCreatorFilter, useDossierCreatorFilter } from "./DossierCreatorFilter";
import { DossierDialog } from "./DossierDialog";
import { DossierForm } from "./DossierForm";
import { DossierRoadmap, RoadmapButton, RoadmapViewer } from "./DossierRoadmap";
import type { RoadmapPage } from "./roadmapPages";
import { useDossierFavorites } from "./dossierFavorites";
import { useDeleteDossier, useDossierContractMetrics, useDossiersList, useRoadmapPages, useUpdateDossier, type DossierContractMetrics } from "./dossiersApi";
import "./explorer.css";

type Sort = "recent" | "deadline" | "priority" | "name" | "progress";
type Form = { edit: Dossier } | { parentId: string | null };
type Metrics = DossierContractMetrics[string];

function color(d: Dossier) {
  return { "--folder-color": getDossierColor(d) } as CSSProperties;
}

function dateLabel(value?: string | null) {
  if (!value) return "";
  const date = new Date(value.length > 10 ? value : value + "T12:00:00");
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr").trim();
}

function percent(metrics?: Metrics) {
  return metrics?.assignedCount ? Math.round(100 * metrics.doneCount / metrics.assignedCount) : 0;
}

function MiniFolder({ dossier }: { dossier: Dossier }) {
  return <span className="dx-folder" style={color(dossier)} aria-hidden="true"><span /></span>;
}

function Favorite({ dossier, pinned, toggle }: { dossier: Dossier; pinned: boolean; toggle: (id: string) => void }) {
  return <button type="button" className="dx-star" aria-pressed={pinned} onClick={() => toggle(dossier.id)}
    aria-label={(pinned ? "Retirer des favoris · " : "Ajouter aux favoris · ") + dossier.name}>
    <Star size={17} fill={pinned ? "currentColor" : "none"} />
  </button>;
}

function revealSelection(element: HTMLDivElement | null) {
  element?.scrollIntoView?.({ block: "nearest" });
}

function FolderEntry({ dossier, path, pinned, cover, active, metrics, onOpen, toggle, depth, search, roadmap }: {
  roadmap: ReactNode;
  dossier: Dossier; path: string; pinned: boolean; cover: boolean; active: boolean; metrics?: Metrics;
  onOpen: (d: Dossier) => void; toggle?: (id: string) => void; depth: number; search: boolean;
}) {
  const amount = percent(metrics);
  const meter = metrics && <span className="dx-track"><span style={{ width: amount + "%" }} /></span>;
  return <div className={cover ? "dx-case" : "dx-row"} data-active={active}
    ref={active ? revealSelection : undefined}
    style={{ ...color(dossier), marginInlineStart: depth ? Math.min(depth, 3) * 15 : undefined }}>
    {cover && <><span className="dx-back" /><span className="dx-paper" /></>}
    <button type="button" className="dx-open" onClick={() => onOpen(dossier)}
      aria-pressed={active} aria-label={"Ouvrir " + path}>
      {!cover && <MiniFolder dossier={dossier} />}
      <span className="dx-copy">
        <strong>{depth > 0 && <span aria-hidden="true">↳ </span>}{!depth && dossier.parentId ? path : dossier.name}</strong>
        <span className="dx-meta">
          {metrics ? <>
            <span>{cover ? metrics.doneCount + " / " + metrics.assignedCount + " terminés" :
              metrics.assignedCount + (metrics.assignedCount > 1 ? " contrats" : " contrat")}</span>
            {!cover && meter}<b>{amount} %</b>
          </> : <span>—</span>}
          {search && <span>{dossier.status === "classified" ? "Classé" : "En cours"}</span>}
        </span>
        {cover && meter}
      </span>
    </button>
    {roadmap}
    {toggle && <Favorite dossier={dossier} pinned={pinned} toggle={toggle} />}
  </div>;
}

function FolderSummary({ dossier, metrics, pinned, toggle, openActions, canManage, addChild, onClose, roadmap }: {
  roadmap: ReactNode;
  dossier: Dossier; metrics?: Metrics; pinned: boolean; toggle?: (id: string) => void;
  openActions: () => void; canManage: boolean; addChild: () => void; onClose?: () => void;
}) {
  const classified = dossier.status === "classified";
  const amount = percent(metrics);
  const overdue = !classified && dossier.deadlineDate && new Date(dossier.deadlineDate + "T23:59:59") < new Date();
  const count = metrics?.assignedCount;
  const done = metrics?.doneCount;
  const left = metrics && metrics.assignedCount - metrics.doneCount;
  return <header className="dx-summary">
    <div className="dx-title">
      <MiniFolder dossier={dossier} />
      <div className="dx-copy">
        <h2>{dossier.name}</h2>
        <div className="dx-caption">{classified ? "Classé" : "En cours"}
          {dossier.deadlineDate && <span className={overdue ? "is-overdue" : ""}> · {dateLabel(dossier.deadlineDate)}{overdue && " · En retard"}</span>}
          {dossier.priority === "urgence" && " · Urgent"}
        </div>
      </div>
      <div className="dx-actions">
        {roadmap}
        {toggle && <Favorite dossier={dossier} pinned={pinned} toggle={toggle} />}
        {canManage && !classified && <button type="button" className="dossiers-icon-button" onClick={addChild}
          aria-label="Nouveau sous-dossier" title="Nouveau sous-dossier"><FolderPlus size={18} /></button>}
        <button type="button" className="dossiers-icon-button" onClick={openActions}
          aria-label={onClose ? "Actions du dossier" : "Détails du dossier"}>
          {onClose ? <Ellipsis size={20} /> : <Info size={20} />}
        </button>
        {onClose && <button type="button" className="dossiers-icon-button" onClick={onClose}
          aria-label="Fermer le dossier" title="Fermer le dossier"><X size={18} /></button>}
      </div>
    </div>
    <div className="dx-totals">
      <span className="dx-ring" role="progressbar" aria-label="Contrats terminés" aria-valuenow={metrics && amount}
        style={{ "--done": amount + "%" } as CSSProperties}><b>{metrics ? amount + " %" : "—"}</b></span>
      <span><b>{count ?? "—"}</b>Contrat{count !== 1 && "s"}</span>
      <span><b>{done ?? "—"}</b>Terminé{done !== 1 && "s"}</span>
      <span><b>{left ?? "—"}</b>Restant{left !== 1 && "s"}</span>
    </div>
  </header>;
}

export function DossiersPage() {
  const { user, can } = useAuth();
  const workspaceId = user?.workspaceId ?? "";
  const mobile = useIsMobileViewport();
  const canManage = !mobile && can("dossiers.manage");
  const list = useDossiersList(workspaceId);
  const tracking = useDossierContractMetrics(workspaceId);
  const { favorites, toggle } = useDossierFavorites(workspaceId);
  const creator = useDossierCreatorFilter(workspaceId, user?.id ?? "");
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useSessionState("dossiers.search", "");
  const [view, setView] = useSessionState<DossierStatus>("dossiers.status", "active");
  const [sort, setSort] = useSessionState<Sort>("dossiers.sort", "recent");
  const [folded, setFolded] = useSessionState("dossiers.folded", false);
  const [form, setForm] = useState<Form | null>(null);
  const [actionsId, setActionsId] = useState<string | null>(null);
  const [roadmapId, setRoadmapId] = useState<string | null>(null);
  const roadmaps = useRoadmapPages(mobile || !!actionsId);
  const pagesByFolder = useMemo(() => {
    const groups = new Map<string, RoadmapPage[]>();
    for (const page of roadmaps.pages ?? []) {
      if (!("dossier_id" in page)) continue;
      if (!groups.has(page.dossier_id)) groups.set(page.dossier_id, []);
      groups.get(page.dossier_id)!.push(page);
    }
    return groups;
  }, [roadmaps.pages]);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const update = useUpdateDossier();
  const remove = useDeleteDossier();
  const busy = remove.isPending || update.isPending;
  const dossiers = useMemo(() => (list.data ?? []).filter(d => !d.deletedAt && d.workspaceId === workspaceId), [list.data, workspaceId]);
  // Keep the full tree for paths, uniqueness checks and deletion guards.
  const scoped = useMemo(() => creator.creatorId === null ? dossiers :
    dossiers.filter(d => d.createdBy === creator.creatorId), [dossiers, creator.creatorId]);
  const index = useMemo(() => new Map(dossiers.map(d => [d.id, d])), [dossiers]);
  const trails = useMemo(() => new Map(dossiers.map(d => [d.id, dossierTrail(index, d.id)])), [dossiers, index]);
  const getPath = (d: Dossier) => trails.get(d.id)!.map(p => p.name).join(" / ");
  const search = normalize(query);
  const addressed = index.get(params.get("dossier") ?? "");
  const requested = addressed && creator.includes(addressed) ? addressed : undefined;
  const status = requested?.status ?? view;
  const metrics = !tracking.isError && !tracking.isLoading ? tracking.data : undefined;
  const getCounts = (d: Dossier) => metrics ? metrics[d.id] ?? { assignedCount: 0, doneCount: 0 } : undefined;
  const activeCount = scoped.filter(d => d.status !== "classified").length;
  const ordered = useMemo(() => {
    const filtered = scoped.filter(d => search ? normalize([
      ...trails.get(d.id)!.map(p => p.name), d.focalPoint, d.roadmapSheetNumber, ...readComments(d.comment).map(entry => entry.text)
    ].join(" ")).includes(search) : d.status === status);
    return filtered.sort((a,b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "fr", { numeric: true });
      if (sort === "deadline") return (a.deadlineDate || "9999").localeCompare(b.deadlineDate || "9999");
      if (sort === "priority" && a.priority !== b.priority) return a.priority === "urgence" ? -1 : 1;
      if (sort === "progress") return percent(metrics?.[b.id]) - percent(metrics?.[a.id]);
      return (getDossierActivityDate(b)?.getTime() ?? 0) - (getDossierActivityDate(a)?.getTime() ?? 0);
    });
  }, [scoped, sort, metrics, search, status, trails]);
  const pinned = search ? [] : ordered.filter(d => favorites.has(d.id));
  const showCards = pinned.length > 0 && !folded;
  const rows = showCards ? ordered.filter(d => !favorites.has(d.id)) : [...ordered];
  // Keep branches together. A child with a hidden parent remains directly reachable.
  const ranks = new Map(rows.map((d, i) => [d.id, i]));
  const branch = (d: Dossier) => {
    const chain = trails.get(d.id)!;
    let start = chain.length - 1;
    while (start > 0 && ranks.has(chain[start - 1].id)) start--;
    return chain.slice(start);
  };
  const branches = new Map(rows.map(d => [d.id, search ? [d] : branch(d)]));
  rows.sort((a,b) => {
    const left = branches.get(a.id)!;
    const right = branches.get(b.id)!;
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const delta = ranks.get(left[i].id)! - ranks.get(right[i].id)!;
      if (delta) return delta;
    }
    return left.length - right.length;
  });
  const visible = showCards ? [...pinned, ...rows] : rows;
  const current = requested && visible.includes(requested) ? requested : undefined;
  const children = current ? scoped.filter(d => d.parentId === current.id) : [];
  const selected = actionsId ? index.get(actionsId) : undefined;
  const roadmap = mobile && roadmapId ? index.get(roadmapId) : undefined;
  const showList = !mobile || !current;
  const ordinal = current ? visible.indexOf(current) : -1;

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function open(d: Dossier, replace = false) {
    if (!creator.includes(d)) return;
    if (!ordered.includes(d)) setQuery("");
    setView(d.status);
    setParams({ dossier: d.id }, { replace });
  }
  function closeFolder() {
    setParams({}, { replace: true });
  }
  function changeView(next: DossierStatus) {
    setView(next); closeFolder(); setQuery("");
  }
  function pin(id: string) {
    try { toggle(id); } catch { setNotice("Impossible d’enregistrer les favoris."); }
  }
  function closeActions() { setActionsId(null); setConfirm(false); setError(""); }
  async function changeStatus(d: Dossier) {
    if (busy || !canManage) return;
    try {
      const updated = await update.mutateAsync({ id: d.id, workspaceId, status: d.status === "classified" ? "active" : "classified" });
      closeActions(); setQuery(""); open(updated, true);
      setNotice(updated.status === "classified" ? "Dossier classé." : "Dossier rouvert.");
    } catch {
      if (actionsId) setError("Impossible de changer le classement du dossier.");
      else setNotice("Impossible de rouvrir le dossier.");
    }
  }
  async function deleteDossier(d: Dossier) {
    if (busy || !canManage || !confirm || dossiers.some(child => child.parentId === d.id)) return;
    try {
      await remove.mutateAsync({ id: d.id, workspaceId });
      closeActions(); closeFolder();
      setNotice("Dossier supprimé. Les contrats sont conservés.");
    } catch { setError("Impossible de supprimer le dossier."); }
  }
  function roadmapButton(d: Dossier) {
    if (!mobile) return null;
    const pages = pagesByFolder.get(d.id) ?? [];
    if (!can("dossiers.manage") && !pages.length) return null;
    return <RoadmapButton name={getPath(d)} pages={pages} canAdd={can("dossiers.manage")} onClick={() => setRoadmapId(d.id)} />;
  }
  const entry = (d: Dossier, cover: boolean) => <FolderEntry key={d.id} dossier={d} path={getPath(d)} roadmap={roadmapButton(d)}
    active={d === current} depth={cover || !current ? 0 : branches.get(d.id)!.length - 1} search={Boolean(search)}
    pinned={favorites.has(d.id)} cover={cover} toggle={mobile ? undefined : pin} onOpen={open} metrics={getCounts(d)} />;

  return <div className="page-container dx-page">
    {showList && <header className="dx-heading"><h1>Dossiers</h1>
      {canManage && <button type="button" className="btn btn-primary" onClick={() => setForm({ parentId: null })}><Plus size={17} />Nouveau dossier</button>}
    </header>}
    {showList && <div className="dx-tools">
      <div className="dx-tabs" role="group" aria-label="Classement">
        {(["active","classified"] as const).map(value => <button type="button" key={value}
          aria-pressed={!search && value === status} onClick={() => changeView(value)}>
          {value === "active" ? "En cours" : "Classés"}<span>{value === "active" ? activeCount : scoped.length - activeCount}</span>
        </button>)}
      </div>
      <DossierCreatorFilter dossiers={dossiers} choice={creator.choice} onChange={next => {
        creator.select(next);
        setView(status);
        if (params.has("dossier") && (!requested || !creator.includes(requested, next))) {
          closeFolder();
        }
      }} />
      <div className="dx-filters">
        <label className="dossiers-search"><Search size={17} />
          <input type="search" aria-label="Rechercher un dossier" placeholder="Rechercher un dossier…" value={query}
            onChange={event => { setQuery(event.target.value); if (params.has("dossier")) closeFolder(); }} />
          {query && <button type="button" className="dossiers-icon-button" aria-label="Effacer la recherche" onClick={() => setQuery("")}><X size={16} /></button>}
        </label>
        <label className="dx-sort"><ArrowDownWideNarrow size={18} />
          <select aria-label="Trier les dossiers" value={sort} onChange={e => setSort(e.target.value as Sort)}>
            <option value="recent">Récemment modifiés</option><option value="name">Nom de A à Z</option>
            <option value="deadline">Échéance proche</option><option value="priority">Priorité urgente</option><option value="progress">Progression</option>
          </select>
        </label>
      </div>
    </div>}
    {notice && <div className="dossiers-notice" role="status">{notice}</div>}
    {list.isError && <div className="dossiers-error" role="alert">Chargement impossible. <button onClick={() => void list.refetch()}>Réessayer</button></div>}
    {tracking.isError && <div className="dossiers-error" role="alert">Suivi indisponible. <button onClick={() => void tracking.refetch()}>Réessayer</button></div>}
    {list.isLoading ? <div className="dossiers-loading" role="status">Chargement des dossiers…</div> :
      !visible.length ? <div className="dossiers-empty"><FolderOpen /><h2>{search ? "Aucun résultat" : status === "classified" ? "Aucun dossier classé" : "Aucun dossier en cours"}</h2></div> :
      <div className={current ? "dx-split" : "dx-overview"}>
        {showList && <section className="dx-book" aria-label="Liste des dossiers">
          {pinned.length > 0 && <button type="button" className="dx-fold" aria-expanded={showCards} onClick={() => setFolded(!folded)}>
            <Star size={16} fill="currentColor" />Favoris<span>{pinned.length}</span>{folded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>}
          {showCards && <div className="dx-favorites">{pinned.map(d => entry(d, true))}</div>}
          {!!rows.length && <><h3>{search ? rows.length + (rows.length > 1 ? " résultats" : " résultat") :
            showCards ? "Autres dossiers" : status === "classified" ? "Dossiers classés" : "Dossiers en cours"}</h3>
            <div className="dx-rows">{rows.map(d => entry(d, false))}</div></>}
        </section>}
        {current && <section className="dx-detail" aria-label="Dossier ouvert" style={color(current)}>
          {mobile && <nav className="dx-mobile" aria-label="Navigation entre dossiers">
            <button type="button" onClick={closeFolder}><ArrowLeft size={17} /> Dossiers</button>
            {visible.length > 1 && <>
              <button type="button" aria-label="Dossier précédent" onClick={() => open(visible[(ordinal + visible.length - 1) % visible.length], true)}><ChevronLeft size={18} /></button>
              {ordinal + 1} / {visible.length}
              <button type="button" aria-label="Dossier suivant" onClick={() => open(visible[(ordinal + 1) % visible.length], true)}><ChevronRight size={18} /></button>
            </>}
          </nav>}
          {current.parentId && <nav className="dx-path" aria-label="Dossiers parents">
            {trails.get(current.id)!.slice(0, -1).map(parent =>
              !creator.includes(parent)
                ? <span key={parent.id}>{parent.name}<ChevronRight size={15} /></span>
                : <button key={parent.id} type="button" onClick={() => open(parent)}>{parent.name}<ChevronRight size={15} /></button>)}
          </nav>}
          <FolderSummary dossier={current} roadmap={roadmapButton(current)} metrics={getCounts(current)} pinned={favorites.has(current.id)} toggle={mobile ? undefined : pin}
            onClose={mobile ? undefined : closeFolder}
            openActions={() => setActionsId(current.id)} canManage={canManage} addChild={() => setForm({ parentId: current.id })} />
          {!!children.length && <section className="dx-children"><h3>Sous-dossiers</h3>
            {children.map(d => <button key={d.id} type="button" onClick={() => open(d)}>
              <MiniFolder dossier={d} />{d.name}{d.status === "classified" && " · Classé"}<ChevronRight size={14} /></button>)}
          </section>}
          <DossierContracts dossier={current} canManage={canManage} reopenAction={
            canManage && current.status === "classified" &&
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void changeStatus(current)}>
              <ArchiveRestore size={16} aria-hidden />Rouvrir
            </button>
          } />
        </section>}
      </div>}
    {roadmap && <DossierRoadmap key={roadmap.id} dossier={roadmap} pages={pagesByFolder.get(roadmap.id) ?? []}
      onClose={() => setRoadmapId(null)} onSaved={ids => {
        setRoadmapId(null);
        setNotice("Feuille de route enregistrée sur cet appareil.");
        roadmaps.saved(roadmap.id, ids);
      }} />}
    {selected && <DossierDialog title={selected.name} onClose={closeActions} busy={busy} drawer>
      <div className="dossiers-detail-body">
        {canManage && selected.status !== "classified" && <button className="btn btn-outline dossiers-view-contracts" onClick={() => { closeActions(); setForm({ parentId: selected.id }); }}><FolderPlus size={16} />Nouveau sous-dossier</button>}
        <dl className="dossiers-detail-meta">
          <div><dt>Échéance</dt><dd>{dateLabel(selected.deadlineDate) || "Sans échéance"}</dd></div>
          {!!selected.contractTargetCount && <div><dt>Objectif de contrats</dt><dd>{selected.contractTargetCount}</dd></div>}
          {selected.isEphemeral && <div><dt>Éphémère</dt><dd>Oui</dd></div>}
          {selected.focalPoint && <div><dt>Point focal</dt><dd>{selected.focalPoint}</dd></div>}
          {selected.roadmapSheetNumber && <div><dt>Feuille de route</dt><dd>{selected.roadmapSheetNumber}</dd></div>}
          {!!selected.defaultDurationMonths && <div><dt>Durée par défaut</dt><dd>{selected.defaultDurationMonths} mois</dd></div>}
          <div><dt>Modifié le</dt><dd>{dateLabel(selected.updatedAt || selected.createdAt)}</dd></div>
        </dl>
        {!mobile && pagesByFolder.has(selected.id) && <RoadmapViewer pages={pagesByFolder.get(selected.id)!} />}
        {selected.comment && <section className="dossiers-notes"><h3>Commentaires</h3><CommentList entries={readComments(selected.comment)} /></section>}
        {error && <p role="alert" className="dossiers-error">{error}</p>}
      </div>
      {canManage && <footer className="dossiers-detail-actions">
        {confirm ? <div className="dossiers-delete-confirm" role="group" aria-label="Confirmer la suppression">
          <strong>Supprimer ce dossier ?</strong><p>Les contrats seront conservés sans dossier.</p>
          <div><button className="btn btn-outline" disabled={busy} onClick={() => setConfirm(false)}>Annuler</button>
            <button className="btn dossiers-danger-button" disabled={busy || dossiers.some(d => d.parentId === selected.id)} onClick={() => void deleteDossier(selected)}>Supprimer</button></div>
        </div> : <>
          <button className="btn btn-outline" disabled={busy} onClick={() => { closeActions(); setForm({ edit: selected }); }}>Modifier</button>
          <button className="btn btn-outline" disabled={busy} onClick={() => void changeStatus(selected)}>{selected.status === "classified" ? "Rouvrir" : "Classer"}</button>
          {!dossiers.some(d => d.parentId === selected.id) && <button className="dossiers-icon-button dossiers-delete-button" aria-label="Supprimer le dossier" disabled={busy} onClick={() => setConfirm(true)}>
            <span className="material-symbols-rounded" aria-hidden="true">delete</span>
          </button>}
        </>}
      </footer>}
    </DossierDialog>}
    {canManage && form && <DossierForm workspaceId={workspaceId} dossiers={dossiers} dossier={"edit" in form ? form.edit : undefined}
      parentId={"parentId" in form ? form.parentId : undefined} onClose={() => setForm(null)}
      onSaved={saved => {
        setForm(null);
        if (!creator.includes(saved)) {
          creator.select({ mode: saved.createdBy === user?.id ? "mine" : "all" });
        }
        setQuery("");
        setView(saved.status);
        setParams({ dossier: saved.id }, { replace: Boolean(current) });
        setNotice("edit" in form ? "Dossier mis à jour." : "Dossier créé.");
      }} />}
  </div>;
}
