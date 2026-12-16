import { Check, ChevronDown, Magnet, Pencil, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useReducedMotion } from "../../app/ui/resultMotion";
import type { LotMagnet } from "./useListOrder";

export function magnetStyle(magnet: LotMagnet) {
  return { "--magnet-color": magnet.color } as CSSProperties;
}

function findEntry(browser: HTMLElement | null, id: string) {
  return Array.from(browser?.querySelectorAll<HTMLElement>("[data-lot-id]") ?? [])
    .find(node => node.dataset.lotId === id)?.parentElement;
}

// Moving between blocks changes React parents. Track the lot itself across that remount.
export function useMagnetMotion(browser: RefObject<HTMLElement>) {
  const reduced = useReducedMotion();
  const [revision, setRevision] = useState(0);
  const source = useRef<{ id: string; rect: DOMRect; focused: boolean }>();
  function prepare(id: string) {
    const entry = findEntry(browser.current, id);
    if (!entry) return;
    source.current = { id, rect: entry.getBoundingClientRect(), focused: entry.contains(document.activeElement) };
    setRevision(value => value + 1);
  }
  useLayoutEffect(() => {
    const start = source.current;
    if (!start) return;
    source.current = undefined;
    const entry = findEntry(browser.current, start.id);
    if (!entry) return;
    if (start.focused) entry.querySelector<HTMLElement>(".lot-magnet-controls :is(button,select)")?.focus({ preventScroll: true });
    if (reduced) return;
    const end = entry.getBoundingClientRect();
    const x = start.rect.left - end.left;
    const y = start.rect.top - end.top;
    entry.animate?.([
      { transform: `translate(${x}px, ${y}px)`, opacity: 0.75 },
      { transform: "translate(0, 0)", opacity: 1 }
    ], { duration: 280, easing: "cubic-bezier(.2,.8,.32,1.08)" });
  }, [browser, reduced, revision]);
  return { revision, prepare };
}

export function MagnetName({ magnet, onRename, compact = false }: {
  magnet: LotMagnet;
  onRename?: (id: string, name: string) => void;
  compact?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (!onRename) return <span className="lot-magnet-ref"><Magnet size={14} aria-hidden />{magnet.label}</span>;
  if (draft !== null) return <form className="lot-magnet-editor" onSubmit={event => {
    event.preventDefault();
    onRename(magnet.id, draft);
    setDraft(null);
  }} onKeyDown={event => {
    if (event.key === "Escape") { event.stopPropagation(); setDraft(null); }
  }}>
    <input aria-label="Nom de l’aimant" placeholder="Nom de l’aimant" maxLength={38} autoFocus
      value={draft} onFocus={event => event.target.select()} onChange={event => setDraft(event.target.value)} />
    <button type="submit" aria-label="Valider le nom"><Check size={16} /></button>
    <button type="button" aria-label="Annuler" onClick={() => setDraft(null)}><X size={16} /></button>
  </form>;
  return <button type="button" className={compact ? "lot-magnet-ref" : "lot-magnet-tab"}
    aria-label={`Renommer l’aimant ${magnet.label}`} onClick={() => setDraft(magnet.name)}>
    <Magnet size={compact ? 14 : 16} aria-hidden />
    <span>{magnet.label}</span>
    {!compact && <Pencil size={12} aria-hidden />}
  </button>;
}

export function LotMagnetControl({ magnet, magnets, summaryId, onAttach, onDetach }: {
  magnet?: LotMagnet;
  magnets: LotMagnet[];
  summaryId: string;
  onAttach: (id?: string) => void;
  onDetach: () => void;
}) {
  const target = magnets[0];
  const action = magnet ? "Détacher le lot" : target ? `Ajouter à ${target.name || "l’aimant"}` : "Aimanter le lot";
  return <div className="lot-magnet-controls">
    {(magnet || magnets.length < 2) && <button type="button" aria-pressed={Boolean(magnet)}
      aria-label={action} aria-describedby={summaryId} title={action} onClick={magnet ? onDetach : () => onAttach(target?.id)}>
      <Magnet size={16} aria-hidden />
    </button>}
    {!magnet && target && <label className="lot-magnet-choice" title="Choisir ou créer un aimant">
      {magnets.length > 1 && <Magnet size={16} aria-hidden />}
      <ChevronDown size={13} aria-hidden />
      <select aria-label="Choisir un aimant" aria-describedby={summaryId} value="" onChange={event =>
        onAttach(event.target.value === "new" ? undefined : event.target.value)}>
        <option value="" disabled>Choisir un aimant</option>
        {magnets.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        <option value="new">+ Nouvel aimant</option>
      </select>
    </label>}
  </div>;
}
