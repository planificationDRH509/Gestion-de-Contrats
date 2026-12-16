import { useLayoutEffect } from "react";
import { useOutletContext } from "react-router-dom";

export function useSpreadsheetSidebar(active: boolean) {
  const setSheetMode = useOutletContext<((active: boolean) => void) | null>();

  useLayoutEffect(() => {
    if (!active || !setSheetMode) return;
    // The sidebar becomes bottom navigation at 960px.
    const desktop = window.matchMedia("(min-width: 961px)");
    const updateSidebar = () => setSheetMode(desktop.matches);
    if (desktop.matches) updateSidebar();
    desktop.addEventListener("change", updateSidebar);
    return () => {
      desktop.removeEventListener("change", updateSidebar);
      if (desktop.matches) setSheetMode(false);
    };
  }, [active, setSheetMode]);
}
