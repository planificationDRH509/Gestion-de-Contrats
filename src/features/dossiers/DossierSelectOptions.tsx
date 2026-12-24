import { useMemo, type CSSProperties } from "react";
import type { Dossier } from "../../data/types";
import { dossierTrail, getDossierColor } from "../../lib/dossier";
import { useAuth } from "../auth/auth";
import { useDossierFavorites } from "./dossierFavorites";
import "../contracts/filingChoices.css";

export function dossierChoice(index: ReadonlyMap<string, Dossier>, dossier: Dossier) {
  const names = dossierTrail(index, dossier.id).map(item => item.name);
  return { dossier, path: names.join(" / "), parents: names.slice(0, -1).join(" / ") };
}

export function useDossierChoices(dossiers: Dossier[]) {
  const { user } = useAuth();
  const { favorites } = useDossierFavorites(user?.workspaceId ?? "");
  return useMemo(() => {
    const index = new Map(dossiers.map(dossier => [dossier.id, dossier]));
    const paths = dossiers.map(dossier => ({
      ...dossierChoice(index, dossier),
      favorite: favorites.has(dossier.id)
    })).sort((a, b) => a.path.localeCompare(b.path, "fr", { numeric: true, sensitivity: "base" }));
    return [
      { label: "Favoris", items: paths.filter(item => item.favorite && item.dossier.status !== "classified") },
      { label: "En cours", items: paths.filter(item => !item.favorite && item.dossier.status !== "classified") },
      { label: "Classés", items: paths.filter(item => item.dossier.status === "classified") }
    ].filter(group => group.items.length);
  }, [dossiers, favorites]);
}

export function DossierChoice({ dossier, parents }: { dossier: Dossier; parents: string }) {
  return <span className="filing-choice">
    <span className="dx-folder" style={{ "--folder-color": getDossierColor(dossier) } as CSSProperties} aria-hidden="true"><span /></span>
    <span className="filing-label">
      <strong>{dossier.name}</strong>
      {parents && <small>{parents}</small>}
    </span>
  </span>;
}

export function DossierOption({ dossier, path, parents }: ReturnType<typeof dossierChoice>) {
  return <option value={dossier.id} label={parents ? `${parents} /\n${dossier.name}` : undefined}
    style={{ "--choice-color": getDossierColor(dossier) } as CSSProperties}>
    {path}
  </option>;
}

export function DossierSelectOptions({ dossiers, emptyLabel = "Aucun dossier" }: {
  dossiers: Dossier[];
  emptyLabel?: string;
}) {
  const groups = useDossierChoices(dossiers);
  return <>
    <option value="">{emptyLabel}</option>
    {groups.map(group => <optgroup key={group.label} label={group.label}>
      {group.items.map(choice => <DossierOption key={choice.dossier.id} {...choice} />)}
    </optgroup>)}
  </>;
}
