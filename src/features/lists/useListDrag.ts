import { useEffect, useRef, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";

export function useListDrag(onMove: (source: string, target: string) => void) {
  const cancel = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);
  useEffect(() => () => cancel.current?.(), []);

  function start(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || cancel.current) return;
    suppressClick.current = false;
    // On touchscreens only the grip interrupts normal scrolling.
    if (event.pointerType !== "mouse" && !(event.target as Element).closest(".lists-grip")) return;

    const trigger: HTMLButtonElement = event.currentTarget;
    const card = trigger.closest<HTMLElement>("[data-lot-block]")!;
    const panel = card.closest<HTMLElement>(".lists-browser-items")!;
    const { pointerId, clientY: startY } = event;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let frame = 0;
    let target: HTMLElement | undefined;
    let draw: ((x: number, y: number) => void) | undefined;

    function stop() {
      listeners.abort();
      cancelAnimationFrame(frame);
      card.classList.remove("is-dragging");
      card.style.removeProperty("transform");
      if (target) delete target.dataset.drop;
      cancel.current = null;
    }

    function beginDrag() {
      const bounds = panel.getBoundingClientRect();
      const origin = card.getBoundingClientRect();
      const initialScroll = panel.scrollTop;
      const rows = Array.from(panel.querySelectorAll<HTMLElement>("[data-lot-block]:not([inert])"), node => {
        const rect = node.getBoundingClientRect();
        return { node, top: rect.top, bottom: rect.bottom };
      });
      const minOffset = bounds.top - initialScroll - origin.top;
      const maxOffset = minOffset + panel.scrollHeight - origin.height;
      suppressClick.current = true;
      card.classList.add("is-dragging");

      return function position(x: number, y: number) {
        cancelAnimationFrame(frame);
        if (!card.isConnected) return stop();
        const inside = x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
        if (inside) {
          const edge = 42;
          const distance = Math.max(0, y - bounds.bottom + edge) - Math.max(0, bounds.top + edge - y);
          const previous = panel.scrollTop;
          if (distance) panel.scrollTop += distance / 4;
          if (panel.scrollTop !== previous) frame = requestAnimationFrame(() => position(x, y));
        }

        const pointer = y + panel.scrollTop - initialScroll;
        const offset = Math.max(minOffset, Math.min(maxOffset, pointer - startY));
        card.style.transform = `translateY(${offset}px)`;
        // A grouped block can be much taller than its neighbors.
        const closest = inside ? rows.find((row, i) =>
          i === rows.length - 1 || pointer < (row.bottom + rows[i + 1].top) / 2
        )?.node : undefined;
        if (target === closest) return;
        if (target) delete target.dataset.drop;
        target = closest;
        if (target && target !== card) {
          const below = card.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING;
          target.dataset.drop = below ? "after" : "before";
        }
      };
    }

    cancel.current = stop;
    trigger.setPointerCapture(pointerId);
    trigger.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      if (!draw && Math.abs(e.clientY - startY) >= 5) draw = beginDrag();
      draw?.(e.clientX, e.clientY);
    }, options);
    trigger.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      draw?.(e.clientX, e.clientY);
      stop();
      if (target && target !== card) onMove(card.dataset.lotBlock!, target.dataset.lotBlock!);
    }, options);
    trigger.addEventListener("lostpointercapture", stop, options);
    window.addEventListener("keydown", e => { if (e.key === "Escape") stop(); }, options);
    window.addEventListener("blur", stop, options);
  }

  function preventDragClick(event: MouseEvent) {
    if (suppressClick.current && event.detail) {
      event.preventDefault();
      event.stopPropagation();
    }
    suppressClick.current = false;
  }

  return { onPointerDown: start, onClickCapture: preventDragClick };
}
