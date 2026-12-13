import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, RotateCcw, X, type LucideIcon } from "lucide-react";

export type FilterItem = {
  label: string;
  icon: LucideIcon;
  value?: string;
  disabled?: boolean;
  clear: () => void;
  render: (close: () => void) => ReactNode;
};

type FilterGroup = {
  label: string;
  icon: LucideIcon;
  items: FilterItem[];
};

type Shortcut = FilterItem | FilterGroup;

function summary(item: Shortcut) {
  return "items" in item
    ? item.items.filter(child => !child.disabled && child.value).map(child => child.label + " · " + child.value).join(" / ")
    : item.value;
}

export function ContractFilterBar({ shortcuts }: { shortcuts: Shortcut[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();
  const shortcut = shortcuts.find(item => item.label === open);
  const group = shortcut && "items" in shortcut ? shortcut : undefined;
  const current = group?.items.find(item => item.label === detail) ?? shortcut;

  function close() {
    setOpen(null);
    setDetail(null);
    trigger.current?.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    const panel = menu.current;
    const field = trigger.current;
    const root = bar.current;
    if (!open || !panel || !field || !root) return;
    if (panel.showPopover) {
      panel.setAttribute("popover", "manual");
      panel.showPopover();
    }
    const viewport = window.visualViewport;
    const place = () => {
      const bounds = root.getBoundingClientRect();
      const rect = field.getBoundingClientRect();
      const top = (viewport?.offsetTop ?? 0) + 8;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const width = (viewport?.width ?? window.innerWidth) - 16;
      const center = rect.left + rect.width / 2;
      const size = Math.min(336, width);
      const x = Math.max(left, Math.min(center - size / 2, left + width - size));
      // Keep the whole shortcut row reachable even when the buttons wrap.
      const below = bottom - bounds.bottom - 10;
      const above = bounds.top - top - 10;
      const up = below < 320 && above > below;
      const space = Math.min(bottom - top, Math.max(205, up ? above : below));
      panel.style.width = size + "px";
      panel.style.maxHeight = Math.min(480, space) + "px";
      panel.style.left = x + "px";
      const y = up ? bounds.top - panel.offsetHeight - 10 : bounds.bottom + 10;
      panel.style.top = Math.max(top, Math.min(y, bottom - panel.offsetHeight)) + "px";
      panel.style.setProperty("--anchor", Math.max(18, Math.min(size - 18, center - x)) + "px");
      panel.classList.toggle("above", up);
      panel.classList.toggle("detached", up ? rect.top > bounds.top + 8 : rect.bottom < bounds.bottom - 2);
    };
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node && panel.contains(event.target))) place();
    };
    const dismiss = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node) || root.contains(target)) return;
      if (event.type === "focusin" && target.contains(root)) return;
      setOpen(null);
      setDetail(null);
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(panel);
    observer?.observe(root);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      observer?.disconnect();
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [open]);

  useLayoutEffect(() => {
    const panel = menu.current;
    if (!panel || panel.contains(document.activeElement)) return;
    const input = panel.querySelector<HTMLInputElement>("#contracts-comment-search");
    (input ?? panel.querySelector<HTMLElement>(".filter-group-option:not(:disabled), [aria-pressed=true], .filter-close"))
      ?.focus({ preventScroll: true });
  }, [open, detail]);

  return <div id="contract-advanced-filters" className="contracts-filter-grid" ref={bar}
    onKeyDown={event => {
      if (event.key === "Escape" && open && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    }}>
    <div className="contracts-filter-shortcuts">
      {shortcuts.map(item => {
        const text = summary(item);
        return <button type="button" key={item.label} disabled={"disabled" in item && item.disabled}
          className={"contract-shortcut" + (text ? " active" : "")}
          aria-haspopup="dialog" aria-expanded={open === item.label}
          aria-controls={open === item.label ? menuId : undefined} aria-description={text || undefined}
          title={text || undefined}
          onClick={event => {
            if (item === shortcut) return close();
            trigger.current = event.currentTarget;
            setDetail(null);
            setOpen(item.label);
          }}>
          <item.icon size={16} aria-hidden="true" />{item.label}
        </button>;
      })}
    </div>
    {current && <div ref={menu} id={menuId} role="dialog" aria-label={current.label} className="contract-filter-popover no-print">
      <div className="filter-menu-header">
        {detail ? <button type="button" aria-label="Retour" onClick={() => setDetail(null)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button> : <current.icon size={17} aria-hidden="true" />}
        <strong>{current.label}{current.label === "Salaire" ? " · HTG" : ""}</strong>
        <button type="button" aria-label="Effacer ce filtre" title="Effacer ce filtre" disabled={!summary(current)}
          onClick={() => {
            if ("items" in current) current.items.forEach(item => { if (!item.disabled && item.value) item.clear(); });
            else current.clear();
          }}><RotateCcw size={16} aria-hidden="true" /></button>
        <button type="button" className="filter-close" aria-label="Fermer" onClick={close}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div key={current.label} className="filter-menu-body">
        {"items" in current ? current.items.map(item =>
          <button key={item.label} type="button" className="filter-group-option" aria-label={item.label}
            aria-description={item.value} title={item.value} disabled={item.disabled} onClick={() => setDetail(item.label)}>
            <item.icon size={16} aria-hidden="true" />{item.label}<span>{item.value}</span><ChevronRight size={16} aria-hidden="true" />
          </button>) : current.render(close)}
      </div>
    </div>}
  </div>;
}
