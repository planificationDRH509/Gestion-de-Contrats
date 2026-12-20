import { useEffect, useRef, useState } from "react";
import { Camera, ChevronLeft, ChevronRight, Images, LoaderCircle, Trash2 } from "lucide-react";
import type { Dossier } from "../../data/types";
import "./explorer.css";
import { createId } from "../../lib/uuid";
import { useAuth, type AuthUser } from "../auth/auth";
import { DossierDialog } from "./DossierDialog";
import { prepareRoadmapPage, readRoadmapImage, saveRoadmapPages, type DraftPage, type RoadmapPage } from "./roadmapPages";

export function RoadmapButton({ name, pages, canAdd, onClick }: {
  name: string; pages: RoadmapPage[]; canAdd: boolean; onClick: () => void;
}) {
  const pending = pages.some(page => page.pending);
  return <button type="button" className="dossiers-icon-button dx-roadmap" onClick={onClick}
    aria-label={"Feuille de route · " + name} aria-haspopup="dialog"
    aria-description={pages.length ? pages.length + (pages.length > 1 ? " pages" : " page") + (pending ? " · Synchronisation en attente" : "") : undefined}>
    {canAdd ? <Camera size={21} aria-hidden /> : <Images size={21} aria-hidden />}
    {pages.length > 0 && <span data-pending={pending} aria-hidden>{pages.length}</span>}
  </button>;
}

function PageImage({ user, page, number }: { user: AuthUser; page: RoadmapPage | DraftPage; number: number }) {
  const [image, setImage] = useState<string | null>("image" in page ? page.image : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if ("image" in page) return;
    let active = true;
    void readRoadmapImage(user, page).then(data => { if (active) setImage(data); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [user, page]);
  if (failed) return <p role="alert" className="dossiers-error">Image indisponible.</p>;
  if (!image) return <LoaderCircle size={22} role="status" aria-label="Chargement de la page" />;
  return <img src={"data:image/jpeg;base64," + image} alt={"Feuille de route · page " + number} onError={() => setFailed(true)} />;
}

export function RoadmapViewer({ pages, remove, start = 0 }: {
  pages: RoadmapPage[] | DraftPage[]; remove?: (id: string) => void; start?: number;
}) {
  const { user } = useAuth();
  const [index, setIndex] = useState(start);
  const current = Math.min(index, pages.length - 1);
  const page = pages[current];
  if (!user || !page) return null;
  return <div className="dx-roadmap-viewer">
    <PageImage key={page.id} user={user} page={page} number={current + 1} />
    {(pages.length > 1 || remove) && <nav aria-label="Pages de la feuille de route">
      <button type="button" className="dossiers-icon-button" aria-label="Page précédente" disabled={!current}
        onClick={() => setIndex(current - 1)}><ChevronLeft size={18} /></button>
      <span aria-live="polite">{current + 1} / {pages.length}</span>
      <button type="button" className="dossiers-icon-button" aria-label="Page suivante" disabled={current === pages.length - 1}
        onClick={() => setIndex(current + 1)}><ChevronRight size={18} /></button>
      {remove && <button className="dossiers-icon-button" type="button" aria-label="Retirer cette image" onClick={() => remove(page.id)}>
        <Trash2 size={18} />
      </button>}
    </nav>}
  </div>;
}

type RoadmapProps = ({ dossier: Dossier } | {
  contractIds: string[]; workspaceId: string; name: string; onSelect?: () => void;
}) & { pages: RoadmapPage[]; onClose: () => void; onSaved: (ids: string[]) => void;
};

export function DossierRoadmap(props: RoadmapProps) {
  const { pages, onClose, onSaved } = props;
  const contracts = "contractIds" in props;
  const { name, workspaceId } = contracts ? props : props.dossier;
  const { user, can } = useAuth();
  const canAdd = can(contracts ? "contracts.edit" : "dossiers.manage");
  const photo = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<DraftPage[]>([]);
  const [start, setStart] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (busy || !files.length) return;
    setBusy(true);
    setError("");
    const added: DraftPage[] = [];
    const batch = Date.now() + "-" + createId();
    for (const file of files) {
      try {
        const image = await prepareRoadmapPage(file);
        added.push({ id: batch + "-" + String(added.length).padStart(6, "0"), image });
      }
      catch { setError("Image illisible ou trop volumineuse."); }
    }
    setStart(drafts.length);
    setDrafts(previous => [...previous, ...added]);
    setBusy(false);
  }

  async function save() {
    if (!user || busy || !drafts.length || user.workspaceId !== workspaceId) return;
    setBusy(true);
    setError("");
    try {
      await saveRoadmapPages(user, contracts ? props.contractIds : props.dossier.id, drafts);
      onSaved(drafts.map(page => page.id));
    } catch {
      setError("Enregistrement impossible. Réessayez.");
      setBusy(false);
    }
  }

  return <DossierDialog title="Feuille de route" busy={busy} onClose={onClose}>
    <div className="dx-roadmap-body">
      <strong>{name}</strong>
      {canAdd && contracts && props.onSelect && !drafts.length && <button type="button" className="btn btn-outline"
        disabled={busy} onClick={props.onSelect}>Sélectionner plusieurs contrats</button>}
      {canAdd && <div className="dx-roadmap-sources">
        <input ref={photo} type="file" accept="image/*" capture="environment" hidden onChange={e => void add(e.currentTarget)} />
        <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={e => void add(e.currentTarget)} />
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => photo.current?.click()}><Camera size={18} />Photo</button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={() => gallery.current?.click()}><Images size={18} />Galerie</button>
      </div>}
      {error && <p role="alert" className="dossiers-error">{error}</p>}
      {busy && <LoaderCircle size={22} role="status" aria-label="Traitement en cours" />}
      {drafts.length > 0
        ? <RoadmapViewer key={drafts[drafts.length - 1].id} pages={drafts} start={start}
            remove={busy ? undefined : id => setDrafts(items => items.filter(item => item.id !== id))} />
        : <RoadmapViewer pages={pages} />}
    </div>
    {canAdd && drafts.length > 0 && <footer className="dossiers-dialog-footer">
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>Enregistrer ({drafts.length})</button>
    </footer>}
  </DossierDialog>;
}
