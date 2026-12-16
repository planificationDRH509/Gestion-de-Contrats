import { useIsMobileViewport } from "../../lib/useIsMobileViewport";

export function useDraftsOnDesktop() {
  return !useIsMobileViewport();
}
