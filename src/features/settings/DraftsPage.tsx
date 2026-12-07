import { useMemo } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { CONTRACT_DRAFTS_2026 } from "../../lib/contractDrafts2026";
import { LEGACY_DRAFT } from "../../lib/drafts";
import { draftTemplateOptions, loadTemplateByType, saveTemplateByType } from "./contractTemplate";
import { useDrafts } from "./draftsApi";
import { DraftEditor } from "./DraftEditor";
import { useDraftsOnDesktop } from "./useDraftsOnDesktop";
import "./DraftsPage.css";

const builtIns = [LEGACY_DRAFT, ...CONTRACT_DRAFTS_2026];
const cataloguePath = "/app/parametres/drafts";

function DraftLink({ to, name, icon }: { to: string; name: string; icon: string }) {
  return (
    <Link className="settings-card" to={to}>
      <span className="settings-card-icon material-symbols-rounded" aria-hidden="true">{icon}</span>
      <strong>{name}</strong>
      <span className="settings-card-arrow material-symbols-rounded" aria-hidden="true">chevron_right</span>
    </Link>
  );
}

export function DraftsPage() {
  return useDraftsOnDesktop() ? <DraftCatalogue /> : <Navigate to="/app/parametres" replace />;
}

function DraftCatalogue() {
  const [params, setParams] = useSearchParams();
  const { registry, readOnly, save, saving, error, refetch, isFetching } = useDrafts();
  // A shipped draft can be previewed even when the database cannot reference its ID.
  const contracts = useMemo(() => {
    const byId = new Map(builtIns.map(draft => [draft.id, draft]));
    for (const draft of registry?.drafts ?? []) byId.set(draft.id, draft);
    return byId;
  }, [registry]);
  const custom = [...contracts.values()].filter(draft => !builtIns.some(builtIn => builtIn.id === draft.id));
  const documentType = params.get("document");
  const contractId = params.get("contrat");
  const isNew = params.has("nouveau");
  const localContract = useMemo(() => loadTemplateByType("contract"), [params]);
  const hasLocalContract = !builtIns.some(draft => draft.html === localContract.html && draft.css === localContract.css);
  const documents = draftTemplateOptions.filter(option => option.type !== "contract" || hasLocalContract);
  const local = documents.find(option => option.type === documentType);
  const source = isNew ? contracts.get(registry?.currentDraftId ?? LEGACY_DRAFT.id) : contracts.get(contractId ?? "");
  const detail = isNew || contractId !== null || documentType !== null;
  const localName = local?.type === "contract" ? "Contrat personnalisé (local)" : local?.label;
  const title = detail ? (isNew ? "Nouveau draft" : localName ?? source?.name ?? "Draft") : "DRAFTS";
  const canWrite = !!registry && !readOnly;

  return (
    <div className="page-container settings-detail-page drafts-page no-print">
      <header className="section-header page-header">
        <div>
          <span className="page-eyebrow">{detail ? "DRAFTS" : "Paramètres"}</span>
          <h1 className="section-title">{title}</h1>
        </div>
        <div className="draft-actions">
          {!detail && canWrite && <Link className="button button-primary" to="?nouveau=1">Nouveau draft</Link>}
          <Link className="button button-secondary" to={detail ? cataloguePath : "/app/parametres"}>
            <span className="material-symbols-rounded" aria-hidden="true">arrow_back</span>
            {detail ? "Tous les drafts" : "Retour"}
          </Link>
        </div>
      </header>

      {error && !local && (
        <div role="alert" className="draft-actions">
          Catalogue partagé indisponible.
          <button className="button button-secondary" disabled={isFetching} onClick={() => void refetch()}>Réessayer</button>
        </div>
      )}

      {!detail ? (
        <>
          <section>
            <div className="draft-group-heading">
              <h2>Contrats à partir de 2026-2027</h2>
              <Link to="/app/parametres/grille-salariale">Grille salariale</Link>
            </div>
            <div className="draft-cards">
              {CONTRACT_DRAFTS_2026.map(draft => <DraftLink key={draft.id} to={`?contrat=${draft.id}`} name={contracts.get(draft.id)!.name} icon="description" />)}
            </div>
          </section>
          <section>
            <h2>Contrats antérieurs à 2026-2027</h2>
            <div className="draft-cards">
              <DraftLink to={`?contrat=${LEGACY_DRAFT.id}`} name={contracts.get(LEGACY_DRAFT.id)!.name} icon="history" />
            </div>
          </section>
          {custom.length > 0 && <section>
            <h2>Drafts personnalisés</h2>
            <div className="draft-cards">
              {custom.map(draft => <DraftLink key={draft.id} to={`?contrat=${draft.id}`} name={draft.name} icon="description" />)}
            </div>
          </section>}
          <section>
            <h2>Documents locaux</h2>
            <div className="draft-cards">
              {documents.map(option => <DraftLink key={option.type} to={`?document=${option.type}`} name={option.type === "contract" ? "Contrat personnalisé (local)" : option.label} icon="article" />)}
            </div>
          </section>
          {!registry && isFetching && <p role="status">Chargement des drafts partagés…</p>}
        </>
      ) : source || local ? (
        <DraftEditor
          key={params.toString()}
          template={local ? loadTemplateByType(local.type) : source!}
          name={isNew ? "" : title}
          contractId={source?.id}
          localType={local?.type}
          isNew={isNew}
          writable={!!local || canWrite}
          saving={saving}
          current={!isNew && !!source && registry?.currentDraftId === source.id}
          onSelectDefault={!isNew && canWrite && registry.drafts.some(draft => draft.id === source?.id)
            ? () => save({ action: "select", draftId: source!.id, expectedDraftId: registry.currentDraftId }) : undefined}
          onSave={async draft => {
            if (local) saveTemplateByType(local.type, { html: draft.html, css: draft.css });
            else {
              await save({ action: "add", draft });
              setParams({ contrat: draft.id }, { replace: true });
            }
          }}
        />
      ) : <p role="status">{isFetching ? "Chargement du draft…" : "Draft introuvable."}</p>}
    </div>
  );
}
