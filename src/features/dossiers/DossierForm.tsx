import { CommentEditor, useCommentEditor } from "../../app/ui/CommentEditor";
import { FormEvent, useMemo, useState } from "react";
import { Dossier } from "../../data/types";
import { dossierColors, getDossierColor, normalizeDossierName } from "../../lib/dossier";
import { useCreateDossier, useUpdateDossier } from "./dossiersApi";
import { DossierDialog } from "./DossierDialog";
import { dossierChoice, DossierOption } from "./DossierSelectOptions";

export function DossierForm({ workspaceId, dossier, dossiers, parentId, onClose, onSaved }: {
  workspaceId: string;
  dossier?: Dossier;
  dossiers?: Dossier[];
  parentId?: string | null;
  onClose: () => void;
  onSaved: (dossier: Dossier) => void;
}) {
  const create = useCreateDossier();
  const update = useUpdateDossier();
  const busy = create.isPending || update.isPending;
  const [name, setName] = useState(dossier?.name ?? "");
  const [parent, setParent] = useState(dossier?.parentId ?? parentId ?? "");
  const [color, setColor] = useState<string>(() => dossier ? getDossierColor(dossier) : dossierColors[(dossiers?.length ?? 0) % dossierColors.length][0]);
  const parents = useMemo(() => {
    const items = (dossiers ?? []).filter(d => d.workspaceId === workspaceId && !d.deletedAt);
    const index = new Map(items.map(d => [d.id, d]));
    return items.filter(d => d.status !== "classified")
      .map(d => dossierChoice(index, d))
      .sort((a, b) => a.path.localeCompare(b.path, "fr", { numeric: true }));
  }, [dossiers, workspaceId]);
  const [deadline, setDeadline] = useState(dossier?.deadlineDate ?? "");
  const [priority, setPriority] = useState(dossier?.priority ?? "normal");
  const [target, setTarget] = useState(String(dossier?.contractTargetCount || ""));
  const [duration, setDuration] = useState(String(dossier?.defaultDurationMonths || ""));
  const [focalPoint, setFocalPoint] = useState(dossier?.focalPoint ?? "");
  const [roadmap, setRoadmap] = useState(dossier?.roadmapSheetNumber ?? "");
  const current = dossiers?.find(item => item.id === dossier?.id) ?? dossier;
  const comments = useCommentEditor(current?.comment);
  const [ephemeral, setEphemeral] = useState(dossier?.isEphemeral ?? false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !workspaceId) return;
    if (!name.trim()) { setError("Le nom du dossier est obligatoire."); return; }
    const normalizedName = normalizeDossierName(name);
    if (dossiers?.some(d => d.workspaceId === workspaceId && !d.deletedAt && d.id !== dossier?.id &&
      normalizeDossierName(d.name).toLocaleLowerCase("fr") === normalizedName.toLocaleLowerCase("fr"))) {
      setError("Un dossier avec ce nom existe déjà.");
      return;
    }
    if (!dossier && parent && !parents.some(p => p.dossier.id === parent)) {
      setError("Le dossier parent n’est plus disponible.");
      return;
    }
    setError("");
    const input = {
      workspaceId, name: normalizedName, deadlineDate: deadline || null, priority,
      ...(!dossier || color !== getDossierColor(dossier) ? { color } : {}),
      contractTargetCount: Number(target) || 0, defaultDurationMonths: duration ? Number(duration) : null,
      focalPoint: focalPoint.trim() || null, roadmapSheetNumber: roadmap.trim() || null,
      ...(!dossier || comments.changed ? { comment: comments.serialize() } : {}), isEphemeral: ephemeral
    };
    try {
      const saved = dossier ? await update.mutateAsync({ ...input, id: dossier.id })
        : await create.mutateAsync({ ...input, parentId: parent || null });
      onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer le dossier.");
    }
  }

  return <DossierDialog title={dossier ? "Modifier le dossier" : parentId ? "Nouveau sous-dossier" : "Nouveau dossier"} onClose={onClose} busy={busy}>
    <form onSubmit={submit}>
      <fieldset className="dossiers-form-body" disabled={busy}>
        <label className="dossiers-field dossiers-field-full">Nom du dossier
          <input className="input" data-autofocus required value={name} onChange={e => setName(e.target.value)} />
        </label>
        <div role="radiogroup" aria-label="Couleur du dossier" className="dossiers-colors dossiers-field-full">
          {dossierColors.map(([value, label]) => <label key={value} style={{ color: value }}>
            <input type="radio" name="dossier-color" aria-label={label} checked={color === value} onChange={() => setColor(value)} />
          </label>)}
        </div>
        {!dossier && parents.length > 0 && parentId === undefined && <label className="dossiers-field dossiers-field-full">Dossier parent
          <select className="select filing-select" value={parent} onChange={e => setParent(e.target.value)}>
            <option value="">À la racine</option>
            {parents.map(p => <DossierOption key={p.dossier.id} {...p} />)}
          </select>
        </label>}
        {!dossier && parentId && <div className="dossiers-parent-path dossiers-field-full">
          <span className="material-symbols-rounded" aria-hidden="true">folder</span>{parents.find(p => p.dossier.id === parentId)?.path}
        </div>}
        <details className="dossiers-form-options dossiers-field-full" open={Boolean(dossier)}>
          <summary>Options avancées <span className="material-symbols-rounded" aria-hidden="true">expand_more</span></summary>
          <div className="dossiers-form-grid">
            <label className="dossiers-field">Échéance
              <input className="input" type="date" value={deadline} onChange={e => setDeadline(e.target.value)} />
            </label>
            <label className="dossiers-field">Priorité
              <select className="select" value={priority} onChange={e => setPriority(e.target.value as Dossier["priority"])}>
                <option value="normal">Normale</option><option value="urgence">Urgente</option>
              </select>
            </label>
            <label className="dossiers-field">Objectif de contrats
              <input className="input" type="number" min="0" step="1" value={target} onChange={e => setTarget(e.target.value)} />
            </label>
            <label className="dossiers-field">Durée par défaut (mois)
              <input className="input" type="number" min="1" max="12" step="1" value={duration} onChange={e => setDuration(e.target.value)} />
            </label>
            <label className="dossiers-field">Point focal
              <input className="input" value={focalPoint} onChange={e => setFocalPoint(e.target.value)} />
            </label>
            <label className="dossiers-field">Feuille de route
              <input className="input" value={roadmap} onChange={e => setRoadmap(e.target.value)} />
            </label>
            <div className="dossiers-field dossiers-field-full">
              <span>Commentaire</span>
              <CommentEditor editor={comments} />
            </div>
            <label className="dossiers-checkbox dossiers-field-full">
              <input type="checkbox" checked={ephemeral} onChange={e => setEphemeral(e.target.checked)} /> Dossier éphémère
            </label>
          </div>
        </details>
        {error && <p className="dossiers-error dossiers-field-full" role="alert">{error}</p>}
      </fieldset>
      <footer className="dossiers-dialog-footer">
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>Annuler</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !workspaceId}>
          {busy ? "Enregistrement…" : dossier ? "Enregistrer" : parent ? "Créer le sous-dossier" : "Créer le dossier"}
        </button>
      </footer>
    </form>
  </DossierDialog>;
}
