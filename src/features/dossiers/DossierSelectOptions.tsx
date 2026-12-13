import { useMemo } from "react";
import type { Dossier } from "../../data/types";
import { dossierTrail } from "../../lib/dossier";
import { useAuth } from "../auth/auth";
import { useDossierFavorites } from "./dossierFavorites";

export function useDossierChoices(dossiers: Dossier[]) {
  const { user } = useAuth();
  const { favorites } = useDossierFavorites(user?.workspaceId ?? "");
  return useMemo(() => {
    const index = new Map(dossiers.map(dossier => [dossier.id, dossier]));
    const paths = dossiers.map(dossier => ({
      dossier,
      path: dossierTrail(index, dossier.id).map(item => item.name).join(" / "),
      favorite: favorites.has(dossier.id)
    })).sort((a, b) => a.path.localeCompare(b.path, "fr", { numeric: true, sensitivity: "base" }));
    return [
      { label: "Favoris", items: paths.filter(item => item.favorite && item.dossier.status !== "classified") },
      { label: "En cours", items: paths.filter(item => !item.favorite && item.dossier.status !== "classified") },
      { label: "Classés", items: paths.filter(item => item.dossier.status === "classified") }
    ].filter(group => group.items.length);
  }, [dossiers, favorites]);
}

export function DossierSelectOptions({ dossiers, emptyLabel = "Aucun dossier" }: {
  dossiers: Dossier[];
  emptyLabel?: string;
}) {
  const groups = useDossierChoices(dossiers);
  return <>
    <option value="">{emptyLabel}</option>
    {groups.map(group => <optgroup key={group.label} label={group.label}>
      {group.items.map(({ dossier, path }) => <option key={dossier.id} value={dossier.id}>{path}</option>)}
    </optgroup>)}
  </>;
}
