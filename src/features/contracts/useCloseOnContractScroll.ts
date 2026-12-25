import { useEffect, type RefObject } from "react";

export function useCloseOnContractScroll(anchor: RefObject<HTMLElement>, open: boolean, close: () => void, filterKey?: string) {
  useEffect(() => {
    if (!open) return;
    const main = anchor.current?.closest(".main");
    if (!main) return;

    // Read after layout so a filter's automatic return to the top keeps its menu open.
    const top = main.scrollTop;
    const onScroll = () => {
      if (main.scrollTop !== top) close();
    };
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, [anchor, open, close, filterKey]);
}
