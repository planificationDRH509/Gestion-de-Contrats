import type { CSSProperties } from "react";
import { paletteColorForId } from "../../lib/dossier";
import { ListIcon } from "./ListDialog";

export function lotStyle(id: string) {
  return { "--lot-color": paletteColorForId(id) } as CSSProperties;
}

export function LotCover({ sealed, decorative = false }: { sealed: boolean; decorative?: boolean }) {
  const status = sealed ? "Scellé" : "En préparation";
  return <span className="lot-cover" {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": status, title: status })}>
    <ListIcon name={sealed ? "lock" : "edit_note"} />
  </span>;
}
