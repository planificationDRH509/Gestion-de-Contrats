import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import "./resultMotion.css";

const preference = typeof window !== "undefined" && window.matchMedia
  ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
const subscribe = (notify: () => void) => {
  preference?.addEventListener?.("change", notify);
  return () => preference?.removeEventListener?.("change", notify);
};
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, () => preference?.matches ?? false, () => true);
}

export function AnimatedCount({ value, format = String }: { value: number; format?: (n: number) => string }) {
  const frame = useRef<HTMLSpanElement>(null);
  const current = useRef(value);
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    const node = frame.current!;
    const start = current.current;
    if (start === value || reduced || !window.requestAnimationFrame) {
      current.current = value;
      return;
    }
    const began = performance.now();
    let request = 0;
    const tick = (time: number) => {
      const progress = Math.min(1, Math.max(0, (time - began) / 250));
      current.current = Math.round(start + (value - start) * (1 - (1 - progress) ** 3));
      if (progress < 1) {
        node.dataset.frame = format(current.current);
        request = requestAnimationFrame(tick);
      } else {
        delete node.dataset.frame;
      }
    };
    tick(began);
    return () => { cancelAnimationFrame(request); delete node.dataset.frame; };
  }, [value, format, reduced]);
  return <span className="result-count"><span ref={frame} aria-hidden="true" /><span>{format(value)}</span></span>;
}

const easing = "cubic-bezier(.2,.75,.2,1)";
const rowBudget = 250;

// Above the contract page size, fade the visible batch without retaining or
// measuring the whole table. Result rows are laid out in reading order.
function fadeVisibleBatch(root: HTMLElement, play: (node: Element, frames: Keyframe[], duration: number) => void) {
  const rows = root.children;
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (rows[middle].getBoundingClientRect().bottom < 0) low = middle + 1;
    else high = middle;
  }
  for (let i = low; i < rows.length; i++) {
    if (rows[i].getBoundingClientRect().top > window.innerHeight) break;
    play(rows[i], [{ opacity: 0.65 }, { opacity: 1 }], 130);
  }
}

type Props = {
  children: ReactElement[];
  empty?: ReactNode;
  as?: "div" | "ul" | "tbody";
  className?: string;
};

// Each keyed result renders one row. Keep departing rows only for the short exit,
// so buttons, checkboxes and editable cells on surviving rows keep their identity.
export function ResultRows({ children, as: Tag = "div", className, empty }: Props) {
  const host = useRef<HTMLElement | null>(null);
  const reduced = useReducedMotion();
  const version = JSON.stringify(children.map(row => row.key));
  const [settled, setSettled] = useState(version);
  const previous = useRef(children);
  const positions = useRef<Map<Element, DOMRect> | null>(null);
  const animations = useRef(new Set<Animation>());
  const enabled = !reduced && typeof Element.prototype.animate === "function";
  const changing = enabled && settled !== version && Math.max(children.length, previous.current.length) <= rowBudget;
  const next = changing ? new Map(children.map(row => [row.key, row])) : null;
  const displayed = next ? previous.current.map(row => next.get(row.key) ?? row) : children;

  useLayoutEffect(() => {
    if (!changing) previous.current = children;
  });

  useLayoutEffect(() => {
    const root = host.current!;
    const running = animations.current;
    const stop = () => { for (const animation of running) animation.cancel(); running.clear(); };
    const play = (node: Element, frames: Keyframe[], duration: number) => {
      const animation = node.animate(frames, { duration, easing });
      running.add(animation);
      animation.onfinish = () => running.delete(animation);
    };
    if (!enabled || (!changing && settled !== version)) {
      stop();
      positions.current = null;
      if (settled !== version) {
        if (enabled) fadeVisibleBatch(root, play);
        setSettled(version);
      }
      return;
    }
    if (next) {
      const rows = Array.from(root.children) as HTMLElement[];
      const rects = rows.map(node => node.getBoundingClientRect());
      stop();
      const leaving: HTMLElement[] = [];
      let hasVisibleExit = false;
      const before = new Map<Element, DOMRect>();
      positions.current = before;
      rows.forEach((node, i) => {
        const rect = rects[i];
        const visible = rect.height > 0 && rect.bottom >= 0 && rect.top <= window.innerHeight;
        if (visible) before.set(node, rect);
        if (previous.current[i] && !next.has(previous.current[i].key)) {
          leaving.push(node);
          node.inert = true;
          node.dataset.resultLeaving = "";
          if (visible) {
            hasVisibleExit = true;
            play(node, [{ opacity: 1 }, { opacity: 0, translate: "0 -3px" }], 85);
          }
        }
      });
      const timer = hasVisibleExit ? window.setTimeout(() => setSettled(version), 85) : undefined;
      if (!hasVisibleExit) setSettled(version);
      return () => {
        window.clearTimeout(timer);
        for (const node of leaving) { node.inert = false; delete node.dataset.resultLeaving; }
      };
    }
    if (!positions.current) return;
    const before = positions.current;
    const rows = Array.from(root.children);
    const rects = rows.map(node => node.getBoundingClientRect());
    stop();
    rows.forEach((node, i) => {
      const rect = rects[i];
      if (!rect.height || rect.bottom < 0 || rect.top > window.innerHeight) return;
      const old = before.get(node);
      if (!old) {
        play(node, [{ opacity: 0, translate: "0 5px" }, { opacity: 1, translate: "0 0" }], 160);
      } else {
        const x = old.left - rect.left, y = old.top - rect.top;
        if (Math.abs(x) + Math.abs(y) > 1) {
          play(node, [{ translate: `${x}px ${y}px` }, { translate: "0 0" }], 210);
        }
      }
    });
    positions.current = null;
    // Row content can update while typing. Only a change in membership or order starts a transition.
  }, [version, settled, changing, enabled]);

  useLayoutEffect(() => () => { for (const animation of animations.current) animation.cancel(); }, []);
  return <Tag ref={(node: HTMLElement | null) => { host.current = node; }} className={className ?? (Tag === "div" ? "result-rows" : undefined)}>
    {displayed.length ? displayed : empty}
  </Tag>;
}

// A newly keyed query may start with an incomplete local cache. Keep the last
// settled result visible until the response for the current filters is ready.
export function useSearchSnapshot<T>(
  result: { data?: T; isFetching: boolean; isPlaceholderData?: boolean; isError?: boolean },
  query: string, scope: string, waiting = false
) {
  const last = useRef<{ data: T; query: string; scope: string }>();
  const busy = waiting || result.isFetching || result.isPlaceholderData;
  const prior = last.current?.scope === scope ? last.current : undefined;
  const pending = Boolean(busy && (waiting || result.isPlaceholderData || (prior && prior.query !== query)));
  useLayoutEffect(() => {
    if (last.current?.scope !== scope || !query || (result.isError && !waiting)) last.current = undefined;
    if (!busy && !result.isError && result.data !== undefined && query) last.current = { data: result.data, scope, query };
  }, [result.data, result.isError, busy, query, scope, waiting]);
  return { data: pending && prior ? prior.data : result.isPlaceholderData ? undefined : result.data, pending };
}
