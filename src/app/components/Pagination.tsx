import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { FloatingOverlay } from "../ui/FloatingOverlay";
import "./pagination.css";

export function ScrollToEdge() {
  const anchor = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState<"top" | "bottom" | null>(null);
  const [visible, setVisible] = useState(false);

  useLayoutEffect(() => {
    const main = anchor.current?.closest(".main");
    const content = anchor.current?.closest(".contracts-page");
    if (!main || !content) return;

    let previous = main.scrollTop;
    let current: typeof edge = null;
    let hideTimer: number;
    const update = () => {
      const limit = main.scrollHeight - main.clientHeight;
      const top = main.scrollTop;
      let next: typeof edge;
      if (limit <= 1) next = null;
      else if (top <= 1) next = "bottom";
      else if (top >= limit - 1) next = "top";
      else if (current && Math.abs(top - previous) < 8) return; // Ignore small trackpad reversals.
      else next = top > previous ? "bottom" : "top";
      previous = top;
      if (next !== current) {
        current = next;
        setEdge(next);
        if (!next) setVisible(false);
      }
    };
    const onScroll = () => {
      update();
      window.clearTimeout(hideTimer);
      if (!current) return;
      setVisible(true);
      hideTimer = window.setTimeout(() => setVisible(false), 3000);
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    resize?.observe(main);
    resize?.observe(content);
    main.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      resize?.disconnect();
      main.removeEventListener("scroll", onScroll);
      window.clearTimeout(hideTimer);
    };
  }, []);

  function jump() {
    const main = anchor.current?.closest(".main");
    main?.scrollTo({
      top: edge === "top" ? 0 : main.scrollHeight,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    });
  }

  const destination = edge === "top" ? "Retour en haut" : "Aller en bas";
  return (
    <div ref={anchor} className="contracts-scroll-edge no-print" data-visible={visible}>
      {edge && <button type="button" data-edge={edge} aria-label={destination} title={destination} onClick={jump}>
        <ArrowDown size={16} aria-hidden />
      </button>}
    </div>
  );
}

type PaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  pageSizeOptions?: readonly number[];
  onPageSizeChange?: (pageSize: number) => void;
};

export function PaginationShortcut(props: PaginationProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const keyboard = useRef(false);
  const id = useId();

  useLayoutEffect(() => {
    if (!anchor) return;
    const panel = document.getElementById(id)!;
    const focusTarget = keyboard.current ? panel.querySelector("select") : panel;
    focusTarget?.focus({ preventScroll: true });

    const onPointerDown = (event: PointerEvent) => {
      const path = event.composedPath();
      if (!path.includes(panel) && !path.includes(anchor)) setAnchor(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [anchor, id]);

  useLayoutEffect(() => {
    const main = anchor?.closest(".main");
    if (!main) return;
    // Pagination resets the list to the top before the scroll event arrives.
    const top = main.scrollTop;
    const onScroll = () => {
      if (main.scrollTop !== top) setAnchor(null);
    };
    main.addEventListener("scroll", onScroll);
    return () => main.removeEventListener("scroll", onScroll);
  }, [anchor, props.page, props.pageSize]);

  function close() {
    setAnchor(null);
    anchor?.focus({ preventScroll: true });
  }

  return <>
    <button type="button" className="pagination-trigger" aria-label={`Pagination rapide, ${props.total} contrats`}
      aria-haspopup="dialog" aria-expanded={!!anchor} aria-controls={anchor ? id : undefined}
      onClick={event => {
        keyboard.current = event.detail === 0;
        setAnchor(anchor ? null : event.currentTarget);
      }} />
    <ChevronDown className="pagination-chevron" size={12} strokeWidth={2.25} aria-hidden />
    {anchor && <FloatingOverlay anchor={anchor} id={id} className="pagination-popover no-print"
      role="dialog" tabIndex={-1} aria-label="Pagination rapide" onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}>
      <Pagination {...props} />
    </FloatingOverlay>}
  </>;
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  pageSizeOptions,
  onPageSizeChange
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const options = useMemo(() => Array.from({ length: totalPages }, (_, i) =>
    <option key={i + 1} value={i + 1}>{i + 1}</option>), [totalPages]);

  return (
    <nav className="pagination no-print" aria-label="Pagination des contrats">
      {totalPages > 1 && (
        <button type="button" aria-label="Précédent" title="Précédent" disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}><ChevronLeft size={17} aria-hidden /></button>
      )}
      <label className="pagination-current">
        <span role="status" title={`${total} contrat${total === 1 ? "" : "s"}`}>
          <span className="pagination-prefix">Page </span>{page} <span>/ {totalPages}</span>
        </span>
        {totalPages > 1 && (
          <select value={page} aria-label="Aller à la page" onChange={event => onPageChange(Number(event.target.value))}>
            {options}
          </select>
        )}
      </label>
      {totalPages > 1 && (
        <button type="button" aria-label="Suivant" title="Suivant" disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}><ChevronRight size={17} aria-hidden /></button>
      )}
      {pageSizeOptions?.length && onPageSizeChange ? (
        <label className="pagination-size-select">
          {pageSize} par page <ChevronDown size={13} aria-hidden />
          <select value={pageSize} onChange={event => onPageSizeChange(Number(event.target.value))} aria-label="Contrats par page">
            {pageSizeOptions.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      ) : null}
    </nav>
  );
}
