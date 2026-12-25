import { useRef, useState } from "react";
import { ChevronRight, FolderMinus, FolderPlus, Search, Star } from "lucide-react";
import { getDataProvider } from "../../data/dataProvider";
import { useAuth } from "../auth/auth";
import { useAssignContractsToDossier, useContractsByIds } from "../contracts/contractsApi";
import { useDossiersList } from "./dossiersApi";
import { DossierDialog } from "./DossierDialog";
import { DossierForm } from "./DossierForm";
import { DossierChoice, useDossierChoices } from "./DossierSelectOptions";
import "./dossierPicker.css";

interface DossierPickerProps {
  workspaceId: string;
  contractIds: string[];
  sourceDossierId?: string;
  initialMode?: "pick" | "create";
  onClose: () => void;
  onAssigned: (dossierId: string | null) => void;
}

const normalized = (text: string) => text.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function DossierPicker({ workspaceId, contractIds, sourceDossierId, initialMode, onClose, onAssigned }: DossierPickerProps) {
  const { can } = useAuth();
  const list = useDossiersList(workspaceId);
  const dossiers = list.data ?? [];
  const contracts = useContractsByIds(contractIds, workspaceId);
  const assign = useAssignContractsToDossier();
  const groups = useDossierChoices(dossiers);
  const [query, setQuery] = useState("");
  const [create, setCreate] = useState(initialMode === "create");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const allowed = can("dossiers.manage") && contractIds.length > 0;
  const sources = new Map<string, number>();
  for (const contract of contracts.data ?? []) {
    if (contract.dossierId) sources.set(contract.dossierId, (sources.get(contract.dossierId) ?? 0) + 1);
  }
  const loading = list.isLoading || contracts.isLoading;
  const ready = allowed && !contracts.isError && contracts.data?.length === contractIds.length;
  const search = normalized(query);
  const all = groups.flatMap(group => group.items);
  const paths = new Map(all.map(({ dossier, path }) => [dossier.id, path]));
  const choices = all.filter(({ dossier, path }) =>
    dossier.id !== sourceDossierId && sources.get(dossier.id) !== contractIds.length && normalized(path).includes(search)
  );

  async function move(destination: string | null, from?: string) {
    if (!allowed || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      // Recheck the full selection, including contracts on other pages, before changing an assignment.
      const before = new Map(contracts.data?.map(row => [row.id, row.dossierId ?? null]));
      const [{ data, isError }, target] = await Promise.all([
        contracts.refetch(),
        destination ? getDataProvider().dossiers.getById(destination) : null
      ]);
      if (destination && (!target || target.deletedAt || target.workspaceId !== workspaceId || target.id !== destination)) {
        setError("Ce dossier n’est plus disponible.");
        return;
      }
      if (isError || !data || new Set(data.map(row => row.id)).size !== contractIds.length || data.some(row =>
        row.workspaceId !== workspaceId || row.deletedAt || before.get(row.id) !== (row.dossierId ?? null) ||
        (sourceDossierId && row.dossierId !== sourceDossierId)
      )) {
        setError("La sélection a changé. Vérifiez les contrats sélectionnés.");
        return;
      }
      const ids = data.filter(row => (!from || row.dossierId === from) && (row.dossierId ?? null) !== destination).map(row => row.id);
      if (ids.length) {
        const updated = await assign.mutateAsync({ workspaceId, contractIds: ids, dossierId: destination });
        if (updated !== ids.length) {
          setError(`${updated} sur ${ids.length} contrats modifiés. Vérifiez la sélection.`);
          return;
        }
      }
      onAssigned(destination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de modifier le dossier.");
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  if (!allowed) return null;
  if (create && ready && !loading) return <DossierForm workspaceId={workspaceId} dossiers={dossiers}
    onClose={initialMode === "create" ? onClose : () => setCreate(false)}
    onSaved={saved => { setCreate(false); void move(saved.id); }} />;

  return <DossierDialog title={`Déplacer ${contractIds.length} contrat${contractIds.length > 1 ? "s" : ""}`} onClose={onClose} busy={busy}>
    <div className="dossier-picker" aria-busy={busy || loading}>
      <label className="dossier-picker-search">
        <Search size={17} aria-hidden="true" />
        <input type="search" data-autofocus aria-label="Rechercher un dossier" placeholder="Rechercher un dossier…"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      {error && <div role="alert" className="dossiers-error">{error}</div>}
      {list.isError && <div className="dossiers-error" role="alert">Impossible d’actualiser les dossiers. <button type="button" onClick={() => void list.refetch()}>Réessayer</button></div>}
      {loading ? <div role="status">Chargement…</div> : !ready ?
        <div role="alert" className="dossiers-error">Sélection indisponible. <button type="button" onClick={() => void contracts.refetch()}>Réessayer</button></div> :
        <>
          <div className="dossier-picker-results">
            {choices.map(({ dossier, path, parents, favorite }) =>
              <button className="dossier-picker-row" type="button" key={dossier.id} disabled={busy}
                aria-label={[path, dossier.status === "classified" && "Classé", favorite && "Favori"].filter(Boolean).join(" ")}
                onClick={() => void move(dossier.id)}>
                <DossierChoice dossier={dossier} parents={parents} />
                {dossier.status === "classified" && <small>Classé</small>}
                {favorite && <Star size={15} style={{ color: "var(--warning)" }} fill="currentColor" aria-label="Favori" />}
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
            {!choices.length && <div role="status" className="dossier-picker-empty">{search ? "Aucun résultat" : "Aucun autre dossier"}</div>}
          </div>
          <div className="dossier-picker-actions">
            <button className="dossier-picker-row" type="button" disabled={busy} onClick={() => { setError(""); setCreate(true); }}>
              <FolderPlus size={18} aria-hidden="true" /> Créer un dossier
            </button>
            {Array.from(sources.keys(), id => {
              const path = paths.get(id) || "Dossier introuvable";
              return <button className="dossier-picker-row" type="button" key={id} disabled={busy || contracts.isFetching}
                aria-label={`Retirer du dossier ${path}`} onClick={() => void move(null, id)}>
                <FolderMinus size={18} aria-hidden="true" /><span>Retirer du dossier <strong>{path}</strong></span>
              </button>;
            })}
            {!sourceDossierId && sources.size > 1 && (
              <button className="dossier-picker-row" type="button" disabled={busy || contracts.isFetching} onClick={() => void move(null)}>
                <FolderMinus size={18} aria-hidden="true" /> Retirer de tous les dossiers
              </button>
            )}
          </div>
        </>}
    </div>
  </DossierDialog>;
}
