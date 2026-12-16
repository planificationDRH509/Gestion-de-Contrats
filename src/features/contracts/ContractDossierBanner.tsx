import { FolderOpen } from "lucide-react";
import { memo, type CSSProperties } from "react";
import type { Dossier } from "../../data/types";
import { dossierTrail, getDossierColor } from "../../lib/dossier";
import "./contractDossierBanner.css";

export const ContractDossierBanner = memo(function ContractDossierBanner({ dossier, dossiers }: {
  dossier: Dossier;
  dossiers: Dossier[];
}) {
  const path = dossierTrail(new Map(dossiers.map(item => [item.id, item])), dossier.id);
  const parents = path.slice(0, -1).map(item => item.name).join(" / ");
  return <div className="contract-dossier-banner" role="status" aria-label="Dossier de création"
    style={{ "--folder-color": getDossierColor(dossier) } as CSSProperties}>
    <FolderOpen size={22} aria-hidden />
    <div>
      {parents && <span>{parents} / </span>}
      <strong>{dossier.name}</strong>
    </div>
  </div>;
});
