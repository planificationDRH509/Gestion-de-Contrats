import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Files, UserRound, Users } from "lucide-react";
import { MultiSelectOptions, type MultiSelectOptionsProps } from "../../app/components/MultiSelectDropdown";
import { getFiscalYearOptions } from "../../lib/contractDateFilters";
import { useCloseOnContractScroll } from "./useCloseOnContractScroll";

const OPTIONS = [
  { showAll: false, label: "Mes contrats", icon: UserRound },
  { showAll: true, label: "Tous les contrats", icon: Files }
];

function shortFiscalYear(year: string) {
  return year.split("-").map(part => part.slice(-2)).join("–");
}

export function ContractsScopeButton({ active, showAll, onSelect, fiscalYear, onYearChange, users }: {
  active: boolean;
  showAll: boolean;
  onSelect: (showAll: boolean) => void;
  fiscalYear: string;
  onYearChange: (year: string) => void;
  users: MultiSelectOptionsProps;
}) {
  const [panel, setPanel] = useState<"scope" | "users" | null>(null);
  const open = panel !== null;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useCloseOnContractScroll(triggerRef, open, () => setPanel(null));
  const menuId = useId();
  const count = users.selectedValues.length;
  const label = count > 1 ? `${count} personnes`
    : count === 1 ? users.getOptionLabel?.(users.selectedValues[0]) ?? "1 personne"
    : showAll ? "Tous les contrats" : "Mes contrats";

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!panel || !trigger || !menu) return;
    const viewport = window.visualViewport;
    const place = () => {
      const rect = trigger.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setPanel(null);
        return;
      }
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
      const anchor = Math.max(top, Math.min(rect.bottom + 4, bottom - 260));
      menu.style.left = Math.max(left, Math.min(rect.left, left + (viewport?.width ?? window.innerWidth) - menu.offsetWidth - 16)) + "px";
      menu.style.top = anchor + "px";
      menu.style.maxHeight = Math.max(0, bottom - anchor) + "px";
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(trigger)) place();
    };
    place();
    if (panel === "scope" && !menu.contains(document.activeElement)) {
      menu.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    }
    window.addEventListener("resize", place);
    document.addEventListener("scroll", onScroll, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", onScroll, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [panel]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) setPanel(null);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  function close() {
    setPanel(null);
    triggerRef.current?.focus({ preventScroll: true });
  }

  return <>
    <button
      ref={triggerRef}
      type="button"
      className={`view-pill-unified ${active ? "active" : ""}`}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      onMouseDown={event => { if (open && event.button === 0) event.preventDefault(); }}
      onClick={() => open ? close() : setPanel("scope")}
      onKeyDown={event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setPanel("scope");
        }
      }}
    >
      <span className="material-symbols-rounded" aria-hidden="true" style={{ fontSize: "18px" }}>
        {count > 1 ? "group" : count === 1 ? "person" : "description"}
      </span>
      <span className="contracts-scope-label">{label}</span>
      <ChevronDown size={15} aria-hidden="true" />
    </button>
    {open && createPortal(
      <div ref={menuRef} className="contract-filter-popover detached contracts-scope-menu"
        onKeyDown={event => {
          if (event.key === "Escape") {
            event.preventDefault();
            close();
          }
        }}>
        <div className="contracts-scope-choices">
          <div id={menuId} role="menu" aria-label="Vue des contrats"
            onKeyDown={event => {
              if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
              const index = items.indexOf(document.activeElement as HTMLButtonElement);
              const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
                : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
              items[next]?.focus();
            }}>
            {OPTIONS.map(({ showAll: value, label, icon: Icon }) => <button
              key={label}
              type="button"
              role="menuitemradio"
              aria-checked={showAll === value}
              className="context-menu-item"
              onClick={() => { onSelect(value); close(); }}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
              {showAll === value && <Check size={16} aria-hidden="true" />}
            </button>)}
          </div>
          <button type="button" className={`contracts-scope-people${count ? " active" : ""}`}
            aria-label="Sélectionner des personnes" aria-haspopup="dialog"
            aria-expanded={panel === "users"} aria-controls={panel === "users" ? `${menuId}-users` : undefined}
            onClick={() => setPanel(panel === "users" ? "scope" : "users")}>
            <Users size={16} aria-hidden="true" />
          </button>
        </div>
        {panel === "users" && <div id={`${menuId}-users`} role="dialog" aria-label={users.label} className="contracts-scope-users">
          <MultiSelectOptions {...users} />
        </div>}
        {active && <label className="contracts-fiscal-filter">
          <span aria-hidden="true">{shortFiscalYear(fiscalYear)}</span>
          <select aria-label="Exercice fiscal" value={fiscalYear}
            onChange={event => { onYearChange(event.target.value); close(); }}>
            {getFiscalYearOptions().map(year => (
              <option key={year} value={year} aria-label={year}>{shortFiscalYear(year)}</option>
            ))}
          </select>
        </label>}
      </div>, document.body
    )}
  </>;
}
